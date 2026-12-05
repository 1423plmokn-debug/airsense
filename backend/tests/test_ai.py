"""Phase 5 tests for AirSense AI Gemini engine, error taxonomy, quota, and persistence."""

from __future__ import annotations

import json
import socket
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from fastapi.testclient import TestClient
from google.genai import errors as genai_errors

from app.ai_service import AIService
from app.config import Settings
from app.db.database import DatabaseManager
from app.main import create_app


def _seed_readings(db: DatabaseManager, count: int = 6) -> int:
    session = db.start_session(notes="AI test session", baseline_value=210.0)
    sid = session["id"]
    base_dt = datetime.now(timezone.utc) - timedelta(minutes=5)
    for i in range(1, count + 1):
        db.insert_reading(
            {
                "timestamp": (base_dt + timedelta(seconds=i * 2)).isoformat(),
                "seq": i,
                "uptime_ms": 200000 + i * 2000,
                "temp_raw": 24.0 + i * 0.2,
                "hum_raw": 48.0 - i * 0.5,
                "dht_ok": True,
                "mq_raw": 210 + i * 5,
                "mq_filtered": 210.0 + i * 5,
                "baseline_ratio": round((210.0 + i * 5) / 210.0, 3),
                "indicator_status": "normal",
                "is_warming_up": False,
            },
            session_id=sid,
        )
    return sid


class _StubModels:
    def __init__(self, handler: Any) -> None:
        self._handler = handler
        self.calls: list[dict[str, Any]] = []

    def generate_content(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        return self._handler(kwargs)


class _StubClient:
    def __init__(self, handler: Any) -> None:
        self.models = _StubModels(handler)


def test_ai_no_data_and_missing_key_never_invoke_gemini(tmp_path: Path) -> None:
    secret = "AIzaSy-TEST-KEY-NO-DATA-12345"
    cfg = Settings(sqlite_db_path=str(tmp_path / "ai_nodata.db"), gemini_api_key=secret)
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        invocations = 0

        def fail_if_called(_api_key: str, _timeout: int) -> Any:
            nonlocal invocations
            invocations += 1
            return _StubClient(lambda _kw: SimpleNamespace(text="{}"))

        app.state.ai_service = AIService(
            db=app.state.db,
            settings=cfg,
            client_factory=fail_if_called,
        )

        # Empty SQLite -> NO_DATA immediately, Gemini client never created/called
        ana_resp = client.post("/api/ai/analyze", json={"range": "24h", "language": "en"})
        assert ana_resp.status_code == 200
        assert ana_resp.json()["ok"] is False
        assert ana_resp.json()["error_code"] == "NO_DATA"
        assert invocations == 0

        chat_resp = client.post(
            "/api/ai/chat",
            json={"message": "What was the air quality?", "range": "24h", "language": "en"},
        )
        assert chat_resp.status_code == 200
        assert chat_resp.json()["ok"] is False
        assert chat_resp.json()["error_code"] == "NO_DATA"
        assert invocations == 0

        # Empty offline archive endpoints still work cleanly
        assert client.get("/api/ai/analyses").json() == {"analyses": []}
        assert client.get("/api/ai/analyses/latest").json() == {"analysis": None}
        assert client.get("/api/ai/chat/history").json() == {"messages": []}

        # Missing key -> KEY_NOT_CONFIGURED
        no_key_cfg = Settings(sqlite_db_path=str(tmp_path / "ai_nokey.db"), gemini_api_key="")
        no_key_svc = AIService(db=app.state.db, settings=no_key_cfg, client_factory=fail_if_called)
        app.state.ai_service = no_key_svc
        tc_resp = client.post("/api/ai/test-connection")
        assert tc_resp.status_code == 200
        assert tc_resp.json()["ok"] is False
        assert tc_resp.json()["error_code"] == "KEY_NOT_CONFIGURED"
        assert secret not in tc_resp.text


def test_ai_explicit_error_mapping_and_secret_sanitization(tmp_path: Path) -> None:
    secret = "AIzaSy-TEST-KEY-ERR-99999"
    cfg = Settings(sqlite_db_path=str(tmp_path / "ai_errors.db"), gemini_api_key=secret)
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        _seed_readings(app.state.db)

        def make_error_service(exc: Exception) -> AIService:
            def factory(_k: str, _t: int) -> Any:
                def raise_exc(_kw: Any) -> Any:
                    raise exc

                return _StubClient(raise_exc)

            return AIService(db=app.state.db, settings=cfg, client_factory=factory)

        # 1. OFFLINE
        app.state.ai_service = make_error_service(socket.gaierror("DNS resolution failed"))
        r_off = client.post("/api/ai/analyze", json={"range": "24h", "language": "en"})
        assert r_off.json()["ok"] is False
        assert r_off.json()["error_code"] == "OFFLINE"

        # 2. TIMEOUT
        app.state.ai_service = make_error_service(TimeoutError("Read timed out after 20s"))
        r_to = client.post("/api/ai/test-connection")
        assert r_to.json()["ok"] is False
        assert r_to.json()["error_code"] == "TIMEOUT"

        # 3. INVALID_API_KEY (must also redact secret if echoed in upstream message)
        auth_exc = genai_errors.ClientError(
            403,
            {"error": {"message": f"API_KEY_INVALID for key {secret}"}},
            None,
        )
        app.state.ai_service = make_error_service(auth_exc)
        r_auth = client.post("/api/ai/analyze", json={"range": "24h", "language": "en"})
        assert r_auth.json()["ok"] is False
        assert r_auth.json()["error_code"] == "INVALID_API_KEY"
        assert secret not in r_auth.text

        # 4. QUOTA_EXCEEDED
        quota_exc = genai_errors.ClientError(
            429,
            {"error": {"message": "RESOURCE_EXHAUSTED: quota exceeded"}},
            None,
        )
        app.state.ai_service = make_error_service(quota_exc)
        r_quota = client.post(
            "/api/ai/chat",
            json={"message": "Explain latest trend", "range": "24h", "language": "en"},
        )
        assert r_quota.json()["ok"] is False
        assert r_quota.json()["error_code"] == "QUOTA_EXCEEDED"

        # Confirm zero fake analyses or fake chat replies were saved on failures
        assert client.get("/api/ai/analyses").json()["analyses"] == []
        assert client.get("/api/ai/chat/history").json()["messages"] == []


def test_ai_success_persistence_quota_limit_and_secret_safety(tmp_path: Path) -> None:
    secret = "AIzaSy-TEST-KEY-SUCCESS-77777"
    cfg = Settings(sqlite_db_path=str(tmp_path / "ai_success.db"), gemini_api_key=secret)
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        sid = _seed_readings(app.state.db, count=6)
        client.put("/api/settings", json={"ai_daily_limit": 2})

        stub_calls: list[dict[str, Any]] = []

        def stub_handler(kwargs: dict[str, Any]) -> Any:
            stub_calls.append(kwargs)
            cfg_obj = kwargs.get("config")
            if getattr(cfg_obj, "response_mime_type", None) == "application/json":
                payload = {
                    "summary": "Relative MQ-135 response remained near baseline across 6 readings.",
                    "trend_interpretation": "Filtered ADC increased slightly from 215 to 240.",
                    "anomaly_explanation": "No alert thresholds were crossed in this window.",
                    "temp_humidity_context": "Temperature rose modestly while humidity eased.",
                    "confidence_and_limits": "MQ-135 is uncalibrated for specific gases; ratios reflect relative shifts only.",
                    "recommended_checks": ["Confirm baseline stability after warm-up."],
                }
                return SimpleNamespace(text=json.dumps(payload))
            if kwargs.get("contents") == "Reply with OK.":
                return SimpleNamespace(text="OK")
            return SimpleNamespace(
                text="Based on the 6 SQLite readings, mq_filtered averaged 227.5 with no recorded alerts."
            )

        app.state.ai_service = AIService(
            db=app.state.db,
            settings=cfg,
            client_factory=lambda _k, _t: _StubClient(stub_handler),
        )

        # Test live connection endpoint
        tc = client.post("/api/ai/test-connection")
        assert tc.status_code == 200
        assert tc.json() == {"ok": True, "model": "gemini-3.5-flash-lite"}

        # Call 1: Structured environmental analysis
        ana = client.post(
            "/api/ai/analyze",
            json={"session_id": sid, "language": "en"},
        )
        assert ana.status_code == 200
        ana_body = ana.json()
        assert ana_body["ok"] is True
        assert ana_body["analysis"]["session_id"] == sid
        assert ana_body["analysis"]["provider"] == "google_gemini"
        assert ana_body["analysis"]["input_summary"]["readings_count"] == 6
        assert secret not in ana.text

        # Latest and archive endpoints return saved analysis offline
        latest = client.get("/api/ai/analyses/latest")
        assert latest.status_code == 200
        assert latest.json()["analysis"]["id"] == ana_body["analysis"]["id"]
        assert len(client.get("/api/ai/analyses").json()["analyses"]) == 1

        # Call 2: Grounded AI chat
        chat = client.post(
            "/api/ai/chat",
            json={"message": "What happened in this session?", "session_id": sid, "language": "en"},
        )
        assert chat.status_code == 200
        chat_body = chat.json()
        assert chat_body["ok"] is True
        assert chat_body["user_message"]["role"] == "user"
        assert chat_body["assistant_message"]["role"] == "assistant"
        assert chat_body["assistant_message"]["context_window"]["readings_count"] == 6
        assert secret not in chat.text

        hist = client.get("/api/ai/chat/history")
        assert len(hist.json()["messages"]) == 2

        # Status reflects 2/2 used
        st = client.get("/api/ai/status")
        assert st.status_code == 200
        assert st.json() == {
            "key_configured": True,
            "model": "gemini-3.5-flash-lite",
            "daily_used": 2,
            "daily_limit": 2,
            "saved_analyses_count": 1,
        }
        assert secret not in st.text

        # Call 3: Exceeds daily_limit=2 -> DAILY_LIMIT_REACHED without calling Gemini
        calls_before = len(stub_calls)
        over_limit = client.post("/api/ai/analyze", json={"session_id": sid, "language": "en"})
        assert over_limit.status_code == 200
        assert over_limit.json()["ok"] is False
        assert over_limit.json()["error_code"] == "DAILY_LIMIT_REACHED"
        assert len(stub_calls) == calls_before

        # Clear chat history
        del_resp = client.delete("/api/ai/chat/history")
        assert del_resp.status_code == 200
        assert del_resp.json()["deleted_count"] == 2
        assert client.get("/api/ai/chat/history").json()["messages"] == []
