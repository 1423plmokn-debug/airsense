"""Windows-ready PySerial manager with DTR reset handling, backoff reconnect, and async bridge."""

from __future__ import annotations

import asyncio
import logging
import threading
import time
from typing import Any, Callable

import serial
import serial.tools.list_ports

from app.db.database import DatabaseManager
from app.processing import CalibrationError, ProcessedOutput, SensorProcessor, parse_ndjson_line
from app.ws_manager import WebSocketManager

logger = logging.getLogger(__name__)


class SerialConnectionError(RuntimeError):
    """Raised when opening or configuring a Windows COM port fails."""


def _is_ch340_port(description: str, hwid: str) -> bool:
    desc_l = (description or "").lower()
    hwid_l = (hwid or "").lower()
    return (
        "ch340" in desc_l
        or "ch341" in desc_l
        or "1a86:7523" in hwid_l
        or "1a86:5523" in hwid_l
    )


class SerialManager:
    """Manages a dedicated background PySerial thread for Arduino Nano NDJSON input."""

    def __init__(
        self,
        db: DatabaseManager,
        processor: SensorProcessor,
        ws_manager: WebSocketManager,
        default_baudrate: int = 115200,
        dtr_reset_wait: float = 2.5,
        reconnect_backoffs: tuple[float, ...] = (2.0, 5.0, 10.0),
        serial_factory: Callable[..., Any] = serial.Serial,
        ports_provider: Callable[[], list[Any]] = serial.tools.list_ports.comports,
    ) -> None:
        self.db = db
        self.processor = processor
        self.ws_manager = ws_manager
        self.default_baudrate = int(default_baudrate)
        self.dtr_reset_wait = float(dtr_reset_wait)
        self.reconnect_backoffs = reconnect_backoffs
        self._serial_factory = serial_factory
        self._ports_provider = ports_provider

        self._state_lock = threading.RLock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._serial: Any | None = None
        self._loop: asyncio.AbstractEventLoop | None = None

        self._connected: bool = False
        self._status: str = "disconnected"
        self._port: str | None = None
        self._baudrate: int = self.default_baudrate
        self._firmware_version: str | None = None
        self._device_name: str | None = None
        self._uptime_ms: int | None = None
        self._error_count: int = 0
        self._last_error: str | None = None

    def set_event_loop(self, loop: asyncio.AbstractEventLoop | None) -> None:
        """Bind the FastAPI asyncio event loop for thread-safe DB/WS dispatch."""
        with self._state_lock:
            self._loop = loop

    def list_ports(self) -> list[dict[str, Any]]:
        """Scan host COM ports and identify CH340 USB-to-Serial adapters."""
        ports = []
        for info in self._ports_provider():
            device = str(getattr(info, "device", "") or "")
            description = str(getattr(info, "description", "") or "")
            hwid = str(getattr(info, "hwid", "") or "")
            ports.append(
                {
                    "device": device,
                    "description": description,
                    "hwid": hwid,
                    "is_ch340": _is_ch340_port(description, hwid),
                }
            )
        ports.sort(key=lambda item: item["device"])
        return ports

    def _open_and_init_port(self, port: str, baudrate: int) -> Any:
        """Open serial port, wait 2.5s for Nano DTR reset, and flush partial bytes."""
        ser = self._serial_factory(port=port, baudrate=baudrate, timeout=1.0)
        try:
            if self.dtr_reset_wait > 0:
                if self._stop_event.wait(self.dtr_reset_wait):
                    raise InterruptedError("Serial connect cancelled during DTR reset wait.")
            if hasattr(ser, "reset_input_buffer"):
                ser.reset_input_buffer()
        except Exception:
            try:
                ser.close()
            except Exception:
                pass
            raise
        return ser

    def connect(self, port: str, baudrate: int | None = None) -> dict[str, Any]:
        """Connect to the specified COM port and start the background NDJSON reader."""
        target_port = (port or "").strip()
        if not target_port:
            raise SerialConnectionError("Serial port must be specified.")
        target_baud = int(baudrate or self.default_baudrate)

        self.disconnect()

        with self._state_lock:
            self._stop_event.clear()
            self._status = "connecting"
            self._port = target_port
            self._baudrate = target_baud
            self._firmware_version = None
            self._device_name = None
            self._uptime_ms = None
            self._last_error = None
            self.processor.reset_for_connection()

        try:
            ser = self._open_and_init_port(target_port, target_baud)
        except Exception as exc:
            with self._state_lock:
                self._connected = False
                self._status = "disconnected"
                self._port = None
                self._last_error = str(exc)
            self._schedule_status_broadcast()
            raise SerialConnectionError(
                f"Failed to open serial port {target_port}: {exc}"
            ) from exc

        with self._state_lock:
            self._serial = ser
            self._connected = True
            self._status = "connected"
            self._last_error = None
            self._thread = threading.Thread(
                target=self._reader_loop,
                args=(target_port, target_baud),
                name="airsense-serial-reader",
                daemon=True,
            )
            self._thread.start()

        self._schedule_status_broadcast()
        return self.get_status()

    def disconnect(self) -> dict[str, Any]:
        """Stop the reader thread, close the COM port, and emit disconnected status."""
        self._stop_event.set()
        with self._state_lock:
            ser = self._serial
            self._serial = None
            thread = self._thread
            self._thread = None

        if ser is not None:
            try:
                ser.close()
            except Exception:
                pass

        if thread is not None and thread is not threading.current_thread():
            thread.join(timeout=3.0)

        with self._state_lock:
            self._connected = False
            self._status = "disconnected"
            self._port = None
            self._uptime_ms = None
            self.processor.reset_for_connection()

        self._schedule_status_broadcast()
        return self.get_status()

    def start_baseline_calibration(self) -> dict[str, Any]:
        """Start MQ-135 baseline calibration when connected and warmed up."""
        with self._state_lock:
            if not self._connected:
                raise CalibrationError(
                    "Cannot calibrate baseline while Arduino device is disconnected."
                )
        event = self.processor.start_calibration()
        self._schedule_ws_event("calibration_progress", event)
        return event

    def get_status(self) -> dict[str, Any]:
        """Return honest hardware, sensor health, warm-up, and baseline status."""
        active_session = self.db.get_active_session()
        with self._state_lock:
            connected = self._connected
            status = self._status
            port = self._port
            baudrate = self._baudrate
            uptime_ms = self._uptime_ms if connected else None
            fw_version = self._firmware_version if connected else None
            device_name = self._device_name if connected else None
            error_count = self._error_count
            last_error = self._last_error

        proc_snap = self.processor.get_status_snapshot()
        last_reading = proc_snap["last_reading"] if connected else None
        warmup = proc_snap["warmup"]
        if not connected:
            warmup = {
                "is_warming_up": False,
                "warmup_seconds": warmup["warmup_seconds"],
                "remaining_seconds": 0,
            }

        if connected and last_reading is not None:
            sensor_health = {
                "dht11_ok": bool(last_reading["dht_ok"]),
                "mq135_ok": True,
            }
        else:
            sensor_health = {
                "dht11_ok": None,
                "mq135_ok": None,
            }

        return {
            "connected": connected,
            "status": status,
            "port": port,
            "baudrate": baudrate,
            "uptime_ms": uptime_ms,
            "firmware_version": fw_version,
            "device_name": device_name,
            "sensor_health": sensor_health,
            "warmup": warmup,
            "baseline": proc_snap["baseline"],
            "last_reading": last_reading,
            "error_count": error_count,
            "last_error": last_error,
            "active_session_id": active_session["id"] if active_session else None,
        }

    # ------------------------------------------------------------------
    # Background Reader & Reconnect Loop
    # ------------------------------------------------------------------

    def _reader_loop(self, port: str, baudrate: int) -> None:
        while not self._stop_event.is_set():
            with self._state_lock:
                ser = self._serial

            if ser is None:
                if not self._attempt_reconnect(port, baudrate):
                    break
                continue

            try:
                raw_bytes = ser.readline()
            except (serial.SerialException, OSError) as exc:
                if self._stop_event.is_set():
                    break
                self._handle_link_drop(str(exc))
                if not self._attempt_reconnect(port, baudrate):
                    break
                continue
            except Exception as exc:
                if self._stop_event.is_set():
                    break
                self._handle_link_drop(str(exc))
                if not self._attempt_reconnect(port, baudrate):
                    break
                continue

            if not raw_bytes:
                # Normal 1.0s readline timeout between 2.0s Arduino frames
                continue

            if isinstance(raw_bytes, bytes):
                line = raw_bytes.decode("utf-8", errors="replace")
            else:
                line = str(raw_bytes)

            self._handle_line(line)

    def _handle_link_drop(self, error_message: str) -> None:
        with self._state_lock:
            ser = self._serial
            self._serial = None
            self._connected = False
            self._status = "reconnecting"
            self._error_count += 1
            self._last_error = error_message
        if ser is not None:
            try:
                ser.close()
            except Exception:
                pass
        self._schedule_status_broadcast()

    def _attempt_reconnect(self, port: str, baudrate: int) -> bool:
        attempt = 0
        while not self._stop_event.is_set():
            delay = self.reconnect_backoffs[
                min(attempt, len(self.reconnect_backoffs) - 1)
            ]
            attempt += 1
            if self._stop_event.wait(delay):
                return False

            try:
                self.processor.reset_for_connection()
                ser = self._open_and_init_port(port, baudrate)
            except InterruptedError:
                return False
            except Exception as exc:
                with self._state_lock:
                    self._connected = False
                    self._status = "reconnecting"
                    self._error_count += 1
                    self._last_error = f"Reconnect failed on {port}: {exc}"
                self._schedule_status_broadcast()
                continue

            with self._state_lock:
                if self._stop_event.is_set():
                    try:
                        ser.close()
                    except Exception:
                        pass
                    return False
                self._serial = ser
                self._connected = True
                self._status = "connected"
                self._last_error = None
            self._schedule_status_broadcast()
            return True

        return False

    def _handle_line(self, line: str) -> None:
        try:
            parsed = parse_ndjson_line(line)
        except ValueError as exc:
            with self._state_lock:
                self._error_count += 1
                self._last_error = str(exc)
            return

        if parsed is None:
            return

        if parsed.kind == "boot":
            with self._state_lock:
                self._firmware_version = str(parsed.payload.get("fw") or "") or None
                self._device_name = str(parsed.payload.get("device") or "") or None
                self._uptime_ms = 0
            self._schedule_status_broadcast()
            return

        if parsed.kind == "telemetry":
            try:
                processed = self.processor.process_frame(parsed.payload)
            except Exception as exc:
                with self._state_lock:
                    self._error_count += 1
                    self._last_error = f"Processing error: {exc}"
                return

            with self._state_lock:
                self._uptime_ms = int(processed.reading["uptime_ms"])

            self._dispatch_processed_output(processed)

    def _dispatch_processed_output(self, processed: ProcessedOutput) -> None:
        with self._state_lock:
            loop = self._loop

        if loop is not None and loop.is_running():
            future = asyncio.run_coroutine_threadsafe(
                self._persist_and_broadcast(processed), loop
            )
            try:
                future.result(timeout=5.0)
            except Exception as exc:
                logger.warning("Async telemetry bridge failed: %s", exc)
        else:
            # Synchronous persistence fallback when run outside an active event loop
            self._persist_sync(processed)

    def _persist_sync(
        self, processed: ProcessedOutput
    ) -> tuple[dict[str, Any], dict[str, Any] | None]:
        active_session = self.db.get_active_session()
        session_id = active_session["id"] if active_session else None

        if (
            processed.calibration_event is not None
            and processed.calibration_event.get("status") == "calibrated"
            and session_id is not None
            and processed.calibration_event.get("baseline_value") is not None
        ):
            self.db.set_session_baseline(
                session_id, float(processed.calibration_event["baseline_value"])
            )

        saved_reading = self.db.insert_reading(processed.reading, session_id=session_id)
        saved_alert: dict[str, Any] | None = None
        if processed.alert is not None:
            saved_alert = self.db.insert_alert(processed.alert, session_id=session_id)
        return saved_reading, saved_alert

    async def _persist_and_broadcast(self, processed: ProcessedOutput) -> None:
        saved_reading, saved_alert = self._persist_sync(processed)
        await self.ws_manager.broadcast_event("reading", saved_reading)
        if processed.calibration_event is not None:
            await self.ws_manager.broadcast_event(
                "calibration_progress", processed.calibration_event
            )
        if saved_alert is not None:
            await self.ws_manager.broadcast_event("alert", saved_alert)

    def _schedule_ws_event(self, event_type: str, data: dict[str, Any]) -> None:
        with self._state_lock:
            loop = self._loop
        if loop is not None and loop.is_running():
            asyncio.run_coroutine_threadsafe(
                self.ws_manager.broadcast_event(event_type, data), loop
            )

    def _schedule_status_broadcast(self) -> None:
        with self._state_lock:
            loop = self._loop
        if loop is not None and loop.is_running():
            status_payload = self.get_status()
            asyncio.run_coroutine_threadsafe(
                self.ws_manager.broadcast_event("device_status", status_payload), loop
            )
