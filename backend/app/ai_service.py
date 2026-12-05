"""Google Gemini AI service for AirSense AI with strict scientific & error-transparency guardrails."""

from __future__ import annotations

import json
import re
import socket
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Literal

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, Field

from app.config import Settings
from app.db.database import DatabaseManager
from app.stats_utils import (
    compute_metric_stats as _metric_stats,
    compute_pearson_correlation as _pearson_correlation,
)

_RANGE_DELTAS: dict[str, timedelta] = {
    "1h": timedelta(hours=1),
    "6h": timedelta(hours=6),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
}

_ANALYSIS_SYSTEM_INSTRUCTION = """You are an environmental telemetry analyst for AirSense AI.
STRICT SCIENTIFIC GUARDRAILS:
1. Never fabricate, estimate, or mention ppm, CO2, PM2.5, specific chemical gas identities, or definitive medical/health diagnoses.
2. The MQ-135 is an uncalibrated tin-dioxide (SnO2) relative gas response sensor (0-1023 ADC counts). Interpret ONLY raw ADC values, moving-average filtered values, relative baseline_ratio, warm-up status, temperature/humidity context, Pearson correlations, and recorded alerts.
3. Base every statement strictly on the numeric SQLite summary JSON provided. If a field is null or warm-up readings are present, state that explicitly.
4. Always describe measurement confidence limits clearly in `confidence_and_limits` (for example: uncalibrated state if baseline_ratio is null, warm-up stabilization periods, or DHT11 read gaps).
5. Respond in the exact requested language (English or Arabic) as valid JSON matching the schema."""

_CHAT_SYSTEM_INSTRUCTION = """You are the AirSense AI telemetry assistant helping users inspect their real local SQLite sensor data.
STRICT SCIENTIFIC GUARDRAILS:
1. Never fabricate, estimate, or output ppm, CO2, PM2.5, specific gas identities, or medical/safety claims.
2. The MQ-135 is an uncalibrated relative gas response sensor (0-1023 ADC). Reason strictly from the provided SQLite context JSON (readings_count, warmup_readings_count, baseline_value, temperature, humidity, mq_raw, mq_filtered, baseline_ratio, Pearson correlations, and recent_alerts).
3. If the user asks about a metric that is null or not measured by DHT11/MQ-135, state honestly that the hardware does not measure it or the value is unavailable.
4. Respond concisely and clearly in the exact requested language (English or Arabic) without using any emojis."""


class EnvironmentalAnalysisSchema(BaseModel):
    """Structured JSON schema expected from Gemini environmental analysis."""

    summary: str = Field(min_length=1)
    trend_interpretation: str = Field(min_length=1)
    anomaly_explanation: str = Field(min_length=1)
    temp_humidity_context: str = Field(min_length=1)
    confidence_and_limits: str = Field(min_length=1)
    recommended_checks: list[str] = Field(default_factory=list)


class AIServiceError(RuntimeError):
    """Typed AI service error carrying an explicit machine-readable error_code."""

    def __init__(self, error_code: str, error_detail: str) -> None:
        super().__init__(error_detail)
        self.error_code = error_code
        self.error_detail = error_detail


def _strip_code_fences(raw: str) -> str:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    return text.strip()


def _default_client_factory(api_key: str, timeout_ms: int) -> Any:
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=timeout_ms),
    )


class AIService:
    """Orchestrates real-data SQLite context building and official google-genai calls."""

    def __init__(
        self,
        db: DatabaseManager,
        settings: Settings,
        client_factory: Callable[[str, int], Any] | None = None,
        timeout_ms: int = 20000,
    ) -> None:
        self.db = db
        self.settings = settings
        self._client_factory = client_factory or _default_client_factory
        self.timeout_ms = int(timeout_ms)

    def _sanitize_error_text(self, text: str) -> str:
        secret = (self.settings.gemini_api_key or "").strip()
        if secret and secret in text:
            text = text.replace(secret, "[REDACTED]")
        return text.strip() or "Unknown upstream Gemini error."

    def _map_exception(self, exc: Exception) -> dict[str, Any]:
        if isinstance(exc, AIServiceError):
            return {
                "ok": False,
                "error_code": exc.error_code,
                "error_detail": self._sanitize_error_text(exc.error_detail),
            }

        raw_msg = self._sanitize_error_text(str(exc))
        msg_lower = raw_msg.lower()
        exc_name = type(exc).__name__.lower()

        # Timeout checks
        if (
            isinstance(exc, TimeoutError)
            or "timeout" in exc_name
            or "timed out" in msg_lower
            or "deadline exceeded" in msg_lower
        ):
            return {
                "ok": False,
                "error_code": "TIMEOUT",
                "error_detail": f"Gemini API request timed out: {raw_msg}",
            }

        # Offline / DNS / socket connectivity checks
        if (
            isinstance(exc, (ConnectionError, socket.gaierror))
            or "connecterror" in exc_name
            or "network" in exc_name
            or "getaddrinfo" in msg_lower
            or "name resolution" in msg_lower
            or "connection refused" in msg_lower
            or "failed to establish a new connection" in msg_lower
            or "nodename nor servname" in msg_lower
        ):
            return {
                "ok": False,
                "error_code": "OFFLINE",
                "error_detail": f"Unable to reach Google Gemini API (network offline or unreachable): {raw_msg}",
            }

        # google-genai APIError status code mapping
        status_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
        if isinstance(exc, genai_errors.APIError) or status_code is not None:
            try:
                code_int = int(status_code) if status_code is not None else 0
            except (TypeError, ValueError):
                code_int = 0

            if (
                code_int in (401, 403)
                or "api_key_invalid" in msg_lower
                or "api key not valid" in msg_lower
                or "unauthenticated" in msg_lower
                or "permission_denied" in msg_lower
            ):
                return {
                    "ok": False,
                    "error_code": "INVALID_API_KEY",
                    "error_detail": f"Gemini API key was rejected ({code_int or 'auth'}): {raw_msg}",
                }

            if (
                code_int == 429
                or "resource_exhausted" in msg_lower
                or "quota" in msg_lower
                or "rate limit" in msg_lower
            ):
                return {
                    "ok": False,
                    "error_code": "QUOTA_EXCEEDED",
                    "error_detail": f"Gemini API quota or rate limit exceeded: {raw_msg}",
                }

            if code_int in (408, 504):
                return {
                    "ok": False,
                    "error_code": "TIMEOUT",
                    "error_detail": f"Gemini API upstream timeout ({code_int}): {raw_msg}",
                }

            return {
                "ok": False,
                "error_code": "API_ERROR",
                "error_detail": f"Gemini API error ({code_int or 'upstream'}): {raw_msg}",
            }

        if (
            "api_key_invalid" in msg_lower
            or "api key not valid" in msg_lower
            or "invalid api key" in msg_lower
        ):
            return {
                "ok": False,
                "error_code": "INVALID_API_KEY",
                "error_detail": raw_msg,
            }

        if "quota" in msg_lower or "429" in msg_lower or "resource_exhausted" in msg_lower:
            return {
                "ok": False,
                "error_code": "QUOTA_EXCEEDED",
                "error_detail": raw_msg,
            }

        return {
            "ok": False,
            "error_code": "API_ERROR",
            "error_detail": raw_msg,
        }

    def _ensure_key_configured(self) -> None:
        if not self.settings.gemini_key_configured:
            raise AIServiceError(
                "KEY_NOT_CONFIGURED",
                "GEMINI_API_KEY is not configured in the root .env file.",
            )

    def _create_client(self) -> Any:
        self._ensure_key_configured()
        return self._client_factory(self.settings.gemini_api_key, self.timeout_ms)

    def _enforce_daily_limit(self) -> None:
        app_settings = self.db.get_app_settings()
        daily_limit = int(app_settings.get("ai_daily_limit", self.settings.ai_daily_limit))
        used_today = self.db.count_today_ai_calls()
        if used_today >= daily_limit:
            raise AIServiceError(
                "DAILY_LIMIT_REACHED",
                f"Local daily AI request limit reached ({used_today}/{daily_limit}).",
            )

    def build_context_summary(
        self,
        session_id: int | None = None,
        time_range: Literal["1h", "6h", "24h", "7d", "all"] = "24h",
    ) -> tuple[dict[str, Any], str]:
        """Build a compact numeric JSON summary from real SQLite telemetry."""
        since_iso: str | None = None
        baseline_value: float | None = None

        if session_id is not None:
            session = self.db.get_session(session_id)
            if session is None:
                raise AIServiceError(
                    "NO_DATA",
                    f"Session #{session_id} was not found in SQLite.",
                )
            baseline_value = session.get("baseline_value")
            readings = self.db.get_readings_for_analytics(session_id=session_id)
            alerts = self.db.get_recent_alerts_for_scope(session_id=session_id, limit=10)
            window_label = f"session:{session_id}"
        else:
            if time_range != "all":
                since_iso = (
                    datetime.now(timezone.utc) - _RANGE_DELTAS[time_range]
                ).isoformat()
            readings = self.db.get_readings_for_analytics(since_iso=since_iso)
            alerts = self.db.get_recent_alerts_for_scope(since_iso=since_iso, limit=10)
            window_label = f"range:{time_range}"
            sessions = self.db.list_sessions(limit=5)
            for s in sessions:
                if s.get("baseline_value") is not None:
                    baseline_value = s["baseline_value"]
                    break

        if not readings:
            raise AIServiceError(
                "NO_DATA",
                f"No recorded sensor readings exist in SQLite for {window_label}.",
            )

        temps: list[float] = []
        hums: list[float] = []
        mq_raws: list[float] = []
        mq_filtered_vals: list[float] = []
        ratios: list[float] = []
        pair_temp_x: list[float] = []
        pair_temp_y: list[float] = []
        pair_hum_x: list[float] = []
        pair_hum_y: list[float] = []
        warmup_count = 0

        for r in readings:
            mq_raws.append(float(r["mq_raw"]))
            mq_filtered_vals.append(float(r["mq_filtered"]))
            if r["is_warming_up"]:
                warmup_count += 1
            if r["dht_ok"] and r["temp_raw"] is not None and r["hum_raw"] is not None:
                t_val = float(r["temp_raw"])
                h_val = float(r["hum_raw"])
                temps.append(t_val)
                hums.append(h_val)
                pair_temp_x.append(t_val)
                pair_temp_y.append(float(r["mq_filtered"]))
                pair_hum_x.append(h_val)
                pair_hum_y.append(float(r["mq_filtered"]))
            if r["baseline_ratio"] is not None:
                ratios.append(float(r["baseline_ratio"]))

        compact_alerts = [
            {
                "timestamp": a["timestamp"],
                "alert_type": a["alert_type"],
                "severity": a["severity"],
                "message": a["message"],
                "mq_value": a["mq_value"],
                "baseline_ratio": a["baseline_ratio"],
                "temp_context": a["temp_context"],
                "hum_context": a["hum_context"],
            }
            for a in alerts
        ]

        summary = {
            "scope": window_label,
            "session_id": session_id,
            "readings_count": len(readings),
            "valid_dht_count": len(temps),
            "warmup_readings_count": warmup_count,
            "time_start": readings[0]["timestamp"],
            "time_end": readings[-1]["timestamp"],
            "baseline_value": baseline_value,
            "temperature": _metric_stats(temps, include_std=False),
            "humidity": _metric_stats(hums, include_std=False),
            "mq_raw": _metric_stats(mq_raws, include_std=False),
            "mq_filtered": _metric_stats(mq_filtered_vals, include_std=False),
            "baseline_ratio": _metric_stats(ratios, include_std=False),
            "correlations": {
                "mq_vs_temp": _pearson_correlation(pair_temp_x, pair_temp_y),
                "mq_vs_hum": _pearson_correlation(pair_hum_x, pair_hum_y),
            },
            "recent_alerts": compact_alerts,
        }
        return summary, window_label

    def get_status(self) -> dict[str, Any]:
        """Return AI readiness, daily quota usage, and saved count without leaking keys."""
        app_settings = self.db.get_app_settings()
        return {
            "key_configured": self.settings.gemini_key_configured,
            "model": self.settings.gemini_model,
            "daily_used": self.db.count_today_ai_calls(),
            "daily_limit": int(
                app_settings.get("ai_daily_limit", self.settings.ai_daily_limit)
            ),
            "saved_analyses_count": self.db.count_ai_analyses(),
        }

    def test_connection(self) -> dict[str, Any]:
        """Send a minimal live verification prompt to Gemini and return explicit status."""
        try:
            client = self._create_client()
            client.models.generate_content(
                model=self.settings.gemini_model,
                contents="Reply with OK.",
                config=types.GenerateContentConfig(
                    max_output_tokens=16,
                    temperature=0.0,
                ),
            )
            return {"ok": True, "model": self.settings.gemini_model}
        except Exception as exc:
            return self._map_exception(exc)

    def analyze_environment(
        self,
        *,
        session_id: int | None = None,
        time_range: Literal["1h", "6h", "24h", "7d", "all"] = "24h",
        language: Literal["en", "ar"] = "en",
    ) -> dict[str, Any]:
        """Run a grounded Gemini structured analysis on real SQLite telemetry."""
        try:
            self._ensure_key_configured()
            self._enforce_daily_limit()
            summary, window_label = self.build_context_summary(
                session_id=session_id,
                time_range=time_range,
            )
            client = self._create_client()

            target_lang = "Arabic" if language == "ar" else "English"
            prompt = (
                f"Analyze the following AirSense AI SQLite telemetry summary and respond "
                f"strictly in {target_lang}.\n"
                f"SQLite Summary JSON:\n{json.dumps(summary, ensure_ascii=False)}"
            )

            response = client.models.generate_content(
                model=self.settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=_ANALYSIS_SYSTEM_INSTRUCTION,
                    temperature=0.2,
                    response_mime_type="application/json",
                    response_schema=EnvironmentalAnalysisSchema,
                ),
            )

            raw_text = getattr(response, "text", None)
            if not raw_text:
                raise AIServiceError(
                    "API_ERROR",
                    "Gemini returned an empty response body.",
                )

            cleaned = _strip_code_fences(raw_text)
            parsed = EnvironmentalAnalysisSchema.model_validate_json(cleaned)
            saved = self.db.insert_ai_analysis(
                session_id=session_id,
                analysis_type="environmental_summary",
                window_label=window_label,
                input_summary=summary,
                output=parsed.model_dump(),
                provider="google_gemini",
                model=self.settings.gemini_model,
            )
            return {"ok": True, "analysis": saved}
        except Exception as exc:
            return self._map_exception(exc)

    def chat_with_data(
        self,
        *,
        message: str,
        session_id: int | None = None,
        time_range: Literal["1h", "6h", "24h", "7d", "all"] = "24h",
        language: Literal["en", "ar"] = "en",
    ) -> dict[str, Any]:
        """Answer a user question grounded strictly on real SQLite context."""
        cleaned_msg = (message or "").strip()
        if not cleaned_msg:
            return {
                "ok": False,
                "error_code": "API_ERROR",
                "error_detail": "Message must be non-empty.",
            }

        try:
            self._ensure_key_configured()
            self._enforce_daily_limit()
            summary, _window_label = self.build_context_summary(
                session_id=session_id,
                time_range=time_range,
            )
            client = self._create_client()

            recent_turns = self.db.list_chat_messages(limit=10, offset=0)
            history_lines = [
                f"{m['role'].upper()}: {m['content']}" for m in recent_turns
            ]
            history_block = "\n".join(history_lines) if history_lines else "(none)"

            target_lang = "Arabic" if language == "ar" else "English"
            prompt = (
                f"Respond strictly in {target_lang}.\n\n"
                f"Current SQLite Telemetry Context JSON:\n"
                f"{json.dumps(summary, ensure_ascii=False)}\n\n"
                f"Recent Conversation Turns:\n{history_block}\n\n"
                f"Current User Question:\n{cleaned_msg}"
            )

            response = client.models.generate_content(
                model=self.settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=_CHAT_SYSTEM_INSTRUCTION,
                    temperature=0.2,
                ),
            )

            reply_text = (getattr(response, "text", None) or "").strip()
            if not reply_text:
                raise AIServiceError(
                    "API_ERROR",
                    "Gemini returned an empty assistant reply.",
                )

            user_row = self.db.insert_chat_message(
                session_id=session_id,
                role="user",
                content=cleaned_msg,
                context_window=summary,
            )
            assistant_row = self.db.insert_chat_message(
                session_id=session_id,
                role="assistant",
                content=reply_text,
                context_window=summary,
            )
            return {
                "ok": True,
                "user_message": user_row,
                "assistant_message": assistant_row,
            }
        except Exception as exc:
            return self._map_exception(exc)
