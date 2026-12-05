"""Independent Data Processing Layer for AirSense AI.

Separates raw sensor readings (`mq_raw`, `temp_raw`, `hum_raw`) from processed
signal metrics (`mq_filtered`, `baseline_ratio`) and relative indicators
(`warming_up`, `uncalibrated`, `normal`, `elevated`, `high_shift`).
"""

from __future__ import annotations

import json
import math
import threading
import time
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import numpy as np

# Physical sensor validity ranges
TEMP_MIN_C = -10.0
TEMP_MAX_C = 60.0
HUM_MIN_PCT = 0.0
HUM_MAX_PCT = 100.0
MQ_RAW_MIN = 0
MQ_RAW_MAX = 1023


class CalibrationError(RuntimeError):
    """Raised when baseline calibration cannot be started."""


@dataclass(slots=True)
class ParsedSerialFrame:
    """Typed result from parsing a single NDJSON line."""

    kind: str  # "boot" | "telemetry"
    payload: dict[str, Any]


@dataclass(slots=True)
class ProcessedOutput:
    """Structured processing output for persistence and WebSocket broadcast."""

    reading: dict[str, Any]
    alert: dict[str, Any] | None
    calibration_event: dict[str, Any] | None
    warmup_remaining_seconds: int


def _is_int_not_bool(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_finite_number(value: Any) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(float(value))
    )


def parse_ndjson_line(raw_line: str) -> ParsedSerialFrame | None:
    """Parse and validate one NDJSON line emitted by the Arduino Nano firmware.

    Returns None for blank lines, ParsedSerialFrame for valid boot/telemetry
    frames, or raises ValueError on malformed JSON or invalid hardware fields.
    """
    stripped = raw_line.strip()
    if not stripped:
        return None

    try:
        data = json.loads(stripped)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Malformed JSON line: {exc}") from exc

    if not isinstance(data, dict):
        raise ValueError("NDJSON line must decode to a JSON object.")

    if "event" in data:
        event_name = str(data.get("event", "")).strip()
        if not event_name:
            raise ValueError("Empty event name in serial frame.")
        return ParsedSerialFrame(kind=event_name, payload=data)

    for required in ("seq", "uptime_ms", "mq_raw", "dht_ok"):
        if required not in data:
            raise ValueError(f"Missing required telemetry key: {required}")

    seq = data["seq"]
    uptime_ms = data["uptime_ms"]
    mq_raw = data["mq_raw"]
    dht_ok_raw = data["dht_ok"]

    if not _is_int_not_bool(seq) or seq < 0:
        raise ValueError(f"Invalid seq value: {seq!r}")
    if not _is_int_not_bool(uptime_ms) or uptime_ms < 0:
        raise ValueError(f"Invalid uptime_ms value: {uptime_ms!r}")
    if not _is_int_not_bool(mq_raw) or not (MQ_RAW_MIN <= mq_raw <= MQ_RAW_MAX):
        raise ValueError(f"mq_raw out of physical bounds 0..1023: {mq_raw!r}")
    if not isinstance(dht_ok_raw, bool):
        raise ValueError(f"Invalid dht_ok flag: {dht_ok_raw!r}")

    temp_val = data.get("temp")
    hum_val = data.get("hum")

    dht_ok = dht_ok_raw
    temp_clean: float | None = None
    hum_clean: float | None = None

    if dht_ok:
        if (
            _is_finite_number(temp_val)
            and _is_finite_number(hum_val)
            and TEMP_MIN_C <= float(temp_val) <= TEMP_MAX_C
            and HUM_MIN_PCT <= float(hum_val) <= HUM_MAX_PCT
        ):
            temp_clean = round(float(temp_val), 1)
            hum_clean = round(float(hum_val), 1)
        else:
            # Degrade DHT cleanly without discarding valid mq_raw
            dht_ok = False
            temp_clean = None
            hum_clean = None

    normalized = {
        "seq": int(seq),
        "uptime_ms": int(uptime_ms),
        "temp": temp_clean,
        "hum": hum_clean,
        "dht_ok": dht_ok,
        "mq_raw": int(mq_raw),
    }
    return ParsedSerialFrame(kind="telemetry", payload=normalized)


class SensorProcessor:
    """Stateful real-time processor for DHT11 + MQ-135 relative telemetry."""

    def __init__(
        self,
        warmup_seconds: int = 180,
        baseline_duration_seconds: int = 60,
        moving_avg_window: int = 5,
        elevated_ratio_threshold: float = 1.20,
        high_shift_ratio_threshold: float = 1.45,
        anomaly_consecutive_count: int = 3,
        alert_cooldown_seconds: float = 60.0,
        zscore_threshold: float = 2.5,
    ) -> None:
        self._lock = threading.RLock()

        self.warmup_seconds = max(0, int(warmup_seconds))
        self.baseline_duration_seconds = max(1, int(baseline_duration_seconds))
        self.moving_avg_window = max(1, int(moving_avg_window))
        self.elevated_ratio_threshold = float(elevated_ratio_threshold)
        self.high_shift_ratio_threshold = float(high_shift_ratio_threshold)
        self.anomaly_consecutive_count = max(1, int(anomaly_consecutive_count))
        self.alert_cooldown_seconds = float(alert_cooldown_seconds)
        self.zscore_threshold = float(zscore_threshold)

        self._mq_window: deque[int] = deque(maxlen=self.moving_avg_window)
        self._z_reference_window: deque[float] = deque(maxlen=30)
        self._held_z_samples: int = 0

        self._start_monotonic: float | None = time.monotonic()
        self._last_uptime_ms: int = 0
        self._is_warming_up: bool = self.warmup_seconds > 0
        self._warmup_remaining_seconds: int = self.warmup_seconds

        self._baseline_value: float | None = None
        self._calibrating: bool = False
        self._calibration_samples: list[int] = []
        self._calibration_start_monotonic: float | None = None
        self._calibration_start_uptime_ms: int = 0
        self._calibration_progress_pct: float = 0.0

        self._consecutive_anomalies: int = 0
        self._last_alert_monotonic: dict[str, float] = {}
        self._last_reading: dict[str, Any] | None = None

    def update_config(self, settings: dict[str, Any]) -> None:
        """Apply updated processing thresholds/windows live."""
        with self._lock:
            if "warmup_seconds" in settings:
                self.warmup_seconds = max(0, int(settings["warmup_seconds"]))
            if "baseline_duration_seconds" in settings:
                self.baseline_duration_seconds = max(
                    1, int(settings["baseline_duration_seconds"])
                )
            if "moving_avg_window" in settings:
                new_win = max(1, int(settings["moving_avg_window"]))
                if new_win != self.moving_avg_window:
                    self.moving_avg_window = new_win
                    self._mq_window = deque(
                        list(self._mq_window)[-new_win:], maxlen=new_win
                    )
            if "elevated_ratio_threshold" in settings:
                self.elevated_ratio_threshold = float(
                    settings["elevated_ratio_threshold"]
                )
            if "high_shift_ratio_threshold" in settings:
                self.high_shift_ratio_threshold = float(
                    settings["high_shift_ratio_threshold"]
                )
            if "anomaly_consecutive_count" in settings:
                self.anomaly_consecutive_count = max(
                    1, int(settings["anomaly_consecutive_count"])
                )

    def reset_for_connection(self, now_monotonic: float | None = None) -> None:
        """Reset transient signal state for a new device connection."""
        with self._lock:
            now_m = time.monotonic() if now_monotonic is None else now_monotonic
            self._start_monotonic = now_m
            self._last_uptime_ms = 0
            self._is_warming_up = self.warmup_seconds > 0
            self._warmup_remaining_seconds = self.warmup_seconds

            self._mq_window.clear()
            self._z_reference_window.clear()
            self._held_z_samples = 0

            self._baseline_value = None
            self._calibrating = False
            self._calibration_samples.clear()
            self._calibration_start_monotonic = None
            self._calibration_start_uptime_ms = 0
            self._calibration_progress_pct = 0.0

            self._consecutive_anomalies = 0
            self._last_alert_monotonic.clear()
            self._last_reading = None

    def start_calibration(self, now_monotonic: float | None = None) -> dict[str, Any]:
        """Begin baseline calibration if sensor warm-up has completed."""
        with self._lock:
            now_m = time.monotonic() if now_monotonic is None else now_monotonic
            elapsed_sec = self._compute_elapsed_seconds(self._last_uptime_ms, now_m)
            if elapsed_sec < self.warmup_seconds:
                remaining = max(1, int(math.ceil(self.warmup_seconds - elapsed_sec)))
                raise CalibrationError(
                    f"Sensor is still warming up ({remaining}s remaining). "
                    "Wait for warm-up to complete before calibrating baseline."
                )

            self._baseline_value = None
            self._calibrating = True
            self._calibration_samples = []
            self._calibration_start_monotonic = now_m
            self._calibration_start_uptime_ms = self._last_uptime_ms
            self._calibration_progress_pct = 0.0
            self._consecutive_anomalies = 0

            return {
                "status": "calibrating",
                "progress_pct": 0.0,
                "baseline_value": None,
                "samples_collected": 0,
                "duration_seconds": self.baseline_duration_seconds,
            }

    def get_status_snapshot(self, now_monotonic: float | None = None) -> dict[str, Any]:
        """Return current warm-up, baseline calibration, and last reading state."""
        with self._lock:
            now_m = time.monotonic() if now_monotonic is None else now_monotonic
            elapsed_sec = self._compute_elapsed_seconds(self._last_uptime_ms, now_m)
            is_warming = elapsed_sec < self.warmup_seconds
            remaining = max(0, int(math.ceil(self.warmup_seconds - elapsed_sec)))
            return {
                "warmup": {
                    "is_warming_up": is_warming,
                    "warmup_seconds": self.warmup_seconds,
                    "remaining_seconds": remaining,
                },
                "baseline": {
                    "calibrated": self._baseline_value is not None,
                    "calibrating": self._calibrating,
                    "baseline_value": self._baseline_value,
                    "progress_pct": (
                        100.0
                        if self._baseline_value is not None
                        else self._calibration_progress_pct
                    ),
                    "duration_seconds": self.baseline_duration_seconds,
                },
                "last_reading": self._last_reading,
            }

    @property
    def baseline_value(self) -> float | None:
        with self._lock:
            return self._baseline_value

    def _compute_elapsed_seconds(self, uptime_ms: int, now_m: float) -> float:
        if self._start_monotonic is None:
            self._start_monotonic = now_m
        return max(uptime_ms / 1000.0, max(0.0, now_m - self._start_monotonic))

    def process_frame(
        self,
        frame: dict[str, Any],
        timestamp: str | None = None,
        now_monotonic: float | None = None,
    ) -> ProcessedOutput:
        """Process one validated telemetry frame into filtered metrics and optional alert."""
        with self._lock:
            now_m = time.monotonic() if now_monotonic is None else now_monotonic
            if self._start_monotonic is None:
                self._start_monotonic = now_m

            seq = int(frame["seq"])
            uptime_ms = int(frame["uptime_ms"])
            mq_raw = int(frame["mq_raw"])
            if not (MQ_RAW_MIN <= mq_raw <= MQ_RAW_MAX):
                raise ValueError(f"mq_raw out of physical bounds 0..1023: {mq_raw}")

            dht_ok = bool(frame.get("dht_ok", False))
            raw_temp = frame.get("temp")
            raw_hum = frame.get("hum")

            temp_clean: float | None = None
            hum_clean: float | None = None
            if (
                dht_ok
                and _is_finite_number(raw_temp)
                and _is_finite_number(raw_hum)
                and TEMP_MIN_C <= float(raw_temp) <= TEMP_MAX_C
                and HUM_MIN_PCT <= float(raw_hum) <= HUM_MAX_PCT
            ):
                temp_clean = round(float(raw_temp), 1)
                hum_clean = round(float(raw_hum), 1)
            else:
                dht_ok = False

            self._last_uptime_ms = uptime_ms
            elapsed_sec = self._compute_elapsed_seconds(uptime_ms, now_m)
            effective_clock = max(now_m, self._start_monotonic + (uptime_ms / 1000.0))

            is_warming_up = elapsed_sec < self.warmup_seconds
            warmup_remaining = max(0, int(math.ceil(self.warmup_seconds - elapsed_sec)))
            self._is_warming_up = is_warming_up
            self._warmup_remaining_seconds = warmup_remaining

            # Moving average filter over last N valid mq_raw samples
            self._mq_window.append(mq_raw)
            mq_filtered = round(float(np.mean(self._mq_window)), 2)

            # Baseline calibration state machine
            calibration_event: dict[str, Any] | None = None
            if self._calibrating:
                self._calibration_samples.append(mq_raw)
                cal_elapsed_m = max(
                    0.0, now_m - (self._calibration_start_monotonic or now_m)
                )
                cal_elapsed_u = max(
                    0.0, (uptime_ms - self._calibration_start_uptime_ms) / 1000.0
                )
                cal_elapsed = max(cal_elapsed_m, cal_elapsed_u)
                progress = min(
                    100.0, round((cal_elapsed / self.baseline_duration_seconds) * 100.0, 1)
                )

                if cal_elapsed >= self.baseline_duration_seconds:
                    self._baseline_value = round(
                        float(np.mean(self._calibration_samples)), 2
                    )
                    self._calibrating = False
                    self._calibration_progress_pct = 100.0
                    calibration_event = {
                        "status": "calibrated",
                        "progress_pct": 100.0,
                        "baseline_value": self._baseline_value,
                        "samples_collected": len(self._calibration_samples),
                        "duration_seconds": self.baseline_duration_seconds,
                    }
                else:
                    self._calibration_progress_pct = progress
                    calibration_event = {
                        "status": "calibrating",
                        "progress_pct": progress,
                        "baseline_value": None,
                        "samples_collected": len(self._calibration_samples),
                        "duration_seconds": self.baseline_duration_seconds,
                    }

            baseline_ratio: float | None = None
            if self._baseline_value is not None and self._baseline_value > 0:
                baseline_ratio = round(mq_filtered / self._baseline_value, 3)

            if is_warming_up:
                indicator_status = "warming_up"
            elif baseline_ratio is None:
                indicator_status = "uncalibrated"
            elif baseline_ratio >= self.high_shift_ratio_threshold:
                indicator_status = "high_shift"
            elif baseline_ratio >= self.elevated_ratio_threshold:
                indicator_status = "elevated"
            else:
                indicator_status = "normal"

            ts = timestamp or datetime.now(timezone.utc).isoformat()

            # Rolling Z-score against prior normal samples (minimum std floor avoids flatline false spikes)
            z_score: float | None = None
            if not is_warming_up:
                if len(self._z_reference_window) >= 10:
                    ref_arr = np.array(self._z_reference_window, dtype=float)
                    ref_mean = float(np.mean(ref_arr))
                    ref_std = max(float(np.std(ref_arr)), 2.0)
                    z_score = (mq_filtered - ref_mean) / ref_std

                if z_score is None or z_score <= self.zscore_threshold:
                    self._z_reference_window.append(mq_filtered)
                    self._held_z_samples = 0
                else:
                    self._held_z_samples += 1
                    if self._held_z_samples >= 15:
                        self._z_reference_window.append(mq_filtered)

            # Sustained anomaly detection (never alerts during warm-up)
            alert: dict[str, Any] | None = None
            if is_warming_up:
                self._consecutive_anomalies = 0
            else:
                ratio_anomaly = (
                    baseline_ratio is not None
                    and baseline_ratio >= self.elevated_ratio_threshold
                )
                z_anomaly = z_score is not None and z_score > self.zscore_threshold

                if ratio_anomaly or z_anomaly:
                    self._consecutive_anomalies += 1
                    if self._consecutive_anomalies >= self.anomaly_consecutive_count:
                        if (
                            baseline_ratio is not None
                            and baseline_ratio >= self.high_shift_ratio_threshold
                        ):
                            alert_type = "high_shift"
                            severity = "critical"
                            message = (
                                f"Sustained high relative gas shift detected "
                                f"(baseline ratio {baseline_ratio:.2f}x, "
                                f"filtered ADC {mq_filtered:.1f})."
                            )
                        elif ratio_anomaly:
                            alert_type = "elevated_shift"
                            severity = "warning"
                            message = (
                                f"Sustained elevated relative gas response detected "
                                f"(baseline ratio {baseline_ratio:.2f}x, "
                                f"filtered ADC {mq_filtered:.1f})."
                            )
                        else:
                            alert_type = "zscore_anomaly"
                            severity = "warning"
                            message = (
                                f"Sustained rapid relative gas spike detected "
                                f"(Z-score {z_score:.2f}, filtered ADC {mq_filtered:.1f})."
                            )

                        last_fired = self._last_alert_monotonic.get(alert_type)
                        if (
                            last_fired is None
                            or (effective_clock - last_fired) >= self.alert_cooldown_seconds
                        ):
                            self._last_alert_monotonic[alert_type] = effective_clock
                            alert = {
                                "timestamp": ts,
                                "alert_type": alert_type,
                                "severity": severity,
                                "message": message,
                                "mq_value": mq_filtered,
                                "baseline_ratio": baseline_ratio,
                                "temp_context": temp_clean,
                                "hum_context": hum_clean,
                            }
                else:
                    self._consecutive_anomalies = 0

            reading = {
                "timestamp": ts,
                "seq": seq,
                "uptime_ms": uptime_ms,
                "temp_raw": temp_clean,
                "hum_raw": hum_clean,
                "dht_ok": dht_ok,
                "mq_raw": mq_raw,
                "mq_filtered": mq_filtered,
                "baseline_ratio": baseline_ratio,
                "indicator_status": indicator_status,
                "is_warming_up": is_warming_up,
            }
            self._last_reading = reading

            return ProcessedOutput(
                reading=reading,
                alert=alert,
                calibration_event=calibration_event,
                warmup_remaining_seconds=warmup_remaining,
            )
