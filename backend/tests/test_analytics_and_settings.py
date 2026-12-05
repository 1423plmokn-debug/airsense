"""Phase 4 backend tests: analytics summary, session comparison, session filtering, and settings validation."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.db.database import DatabaseManager
from app.main import create_app


def test_analytics_summary_empty_and_populated_with_correlation(tmp_path: Path) -> None:
    cfg = Settings(sqlite_db_path=str(tmp_path / "analytics.db"))
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        # 1. Empty DB returns honest nulls & insufficient_data
        empty_resp = client.get("/api/analytics/summary?range=all")
        assert empty_resp.status_code == 200
        empty = empty_resp.json()
        assert empty["readings_count"] == 0
        assert empty["valid_dht_count"] == 0
        assert empty["alerts_count"] == 0
        assert empty["temperature"] == {"min": None, "max": None, "avg": None, "std": None}
        assert empty["correlation"]["mq_vs_temp"]["r"] is None
        assert empty["correlation"]["mq_vs_temp"]["strength"] == "insufficient_data"
        assert empty["correlation"]["mq_vs_hum"]["r"] is None
        assert empty["trend_points"] == []

        # 2. Populated session with strong positive MQ vs Temp and negative MQ vs Hum correlation
        db: DatabaseManager = app.state.db
        session = db.start_session(notes="Correlation test", baseline_value=200.0)
        sid = session["id"]

        base_dt = datetime(2026, 12, 5, 10, 0, 0, tzinfo=timezone.utc)
        samples = [
            (20.0, 60.0, 200, 200.0, 1.00),
            (22.0, 56.0, 220, 220.0, 1.10),
            (24.0, 52.0, 240, 240.0, 1.20),
            (26.0, 48.0, 260, 260.0, 1.30),
            (28.0, 44.0, 280, 280.0, 1.40),
            (30.0, 40.0, 300, 300.0, 1.50),
        ]
        for idx, (temp, hum, mq_raw, mq_filt, ratio) in enumerate(samples, start=1):
            db.insert_reading(
                {
                    "timestamp": (base_dt + timedelta(seconds=idx * 2)).isoformat(),
                    "seq": idx,
                    "uptime_ms": idx * 2000,
                    "temp_raw": temp,
                    "hum_raw": hum,
                    "dht_ok": True,
                    "mq_raw": mq_raw,
                    "mq_filtered": mq_filt,
                    "baseline_ratio": ratio,
                    "indicator_status": "elevated" if ratio >= 1.2 else "normal",
                    "is_warming_up": False,
                },
                session_id=sid,
            )

        db.insert_alert(
            {
                "timestamp": (base_dt + timedelta(seconds=12)).isoformat(),
                "alert_type": "elevated_shift",
                "severity": "warning",
                "message": "Test alert",
                "mq_value": 280.0,
                "baseline_ratio": 1.4,
                "temp_context": 28.0,
                "hum_context": 44.0,
            },
            session_id=sid,
        )

        res = client.get(f"/api/analytics/summary?session_id={sid}")
        assert res.status_code == 200
        data = res.json()
        assert data["readings_count"] == 6
        assert data["valid_dht_count"] == 6
        assert data["alerts_count"] == 1
        assert data["temperature"]["min"] == 20.0
        assert data["temperature"]["max"] == 30.0
        assert data["temperature"]["avg"] == 25.0
        assert data["mq_filtered"]["avg"] == 250.0
        assert data["baseline_ratio"]["min"] == 1.0
        assert data["baseline_ratio"]["max"] == 1.5
        assert data["correlation"]["mq_vs_temp"]["r"] == pytest.approx(1.0, abs=1e-4)
        assert data["correlation"]["mq_vs_temp"]["strength"] == "strong"
        assert data["correlation"]["mq_vs_hum"]["r"] == pytest.approx(-1.0, abs=1e-4)
        assert data["correlation"]["mq_vs_hum"]["strength"] == "strong"
        assert len(data["trend_points"]) == 6

        # 3. Missing session returns 404
        missing_res = client.get("/api/analytics/summary?session_id=9999")
        assert missing_res.status_code == 404


def test_session_filtering_detailed_stats_and_compare(tmp_path: Path) -> None:
    cfg = Settings(sqlite_db_path=str(tmp_path / "compare.db"))
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        db: DatabaseManager = app.state.db
        s1 = db.start_session(notes="Morning run", baseline_value=210.0)
        t0 = datetime(2026, 12, 4, 9, 0, 0, tzinfo=timezone.utc)
        for i in range(3):
            db.insert_reading(
                {
                    "timestamp": (t0 + timedelta(seconds=i * 2)).isoformat(),
                    "seq": i + 1,
                    "uptime_ms": (i + 1) * 2000,
                    "temp_raw": 22.0 + i,
                    "hum_raw": 50.0,
                    "dht_ok": True,
                    "mq_raw": 210 + i * 5,
                    "mq_filtered": 210.0 + i * 5,
                    "baseline_ratio": 1.0,
                    "indicator_status": "normal",
                    "is_warming_up": False,
                },
                session_id=s1["id"],
            )
        db.stop_session(s1["id"])

        # Backdate s1 started_at to 2026-12-04 to test date filtering cleanly
        with db._write_tx() as conn:
            conn.execute(
                "UPDATE sessions SET started_at = ? WHERE id = ?;",
                ("2026-12-04T09:00:00+00:00", s1["id"]),
            )

        s2 = db.start_session(notes="Afternoon run", baseline_value=220.0)
        t1 = datetime(2026, 12, 5, 14, 0, 0, tzinfo=timezone.utc)
        for i in range(3):
            db.insert_reading(
                {
                    "timestamp": (t1 + timedelta(seconds=i * 3)).isoformat(),
                    "seq": i + 1,
                    "uptime_ms": (i + 1) * 3000,
                    "temp_raw": 25.0 + i,
                    "hum_raw": 44.0,
                    "dht_ok": True,
                    "mq_raw": 240 + i * 10,
                    "mq_filtered": 240.0 + i * 10,
                    "baseline_ratio": 1.1,
                    "indicator_status": "normal",
                    "is_warming_up": False,
                },
                session_id=s2["id"],
            )
        with db._write_tx() as conn:
            conn.execute(
                "UPDATE sessions SET started_at = ? WHERE id = ?;",
                ("2026-12-05T14:00:00+00:00", s2["id"]),
            )

        # Status & Date Filters
        active_list = client.get("/api/sessions?status=active").json()["sessions"]
        assert len(active_list) == 1
        assert active_list[0]["id"] == s2["id"]

        date_filtered = client.get(
            "/api/sessions?start_date=2026-12-04&end_date=2026-12-04"
        ).json()["sessions"]
        assert len(date_filtered) == 1
        assert date_filtered[0]["id"] == s1["id"]

        # Detailed session stats (alerts_count + min/max/avg)
        detail = client.get(f"/api/sessions/{s1['id']}").json()["session"]
        assert detail["alerts_count"] == 0
        assert detail["min_temp"] == 22.0
        assert detail["max_temp"] == 24.0
        assert detail["min_mq_raw"] == 210
        assert detail["max_mq_raw"] == 220

        # Compare sessions
        cmp_resp = client.get(
            f"/api/analytics/compare?session_a={s1['id']}&session_b={s2['id']}"
        )
        assert cmp_resp.status_code == 200
        cmp_data = cmp_resp.json()
        assert cmp_data["session_a"]["summary"]["id"] == s1["id"]
        assert cmp_data["session_b"]["summary"]["id"] == s2["id"]
        assert [p["elapsed_seconds"] for p in cmp_data["session_a"]["series"]] == [0.0, 2.0, 4.0]
        assert [p["elapsed_seconds"] for p in cmp_data["session_b"]["series"]] == [0.0, 3.0, 6.0]


def test_settings_validation_persistence_and_key_safety(tmp_path: Path) -> None:
    secret = "AIzaSy-PHASE4-SECRET-NEVER-EXPOSE"
    cfg = Settings(
        sqlite_db_path=str(tmp_path / "settings_v4.db"),
        gemini_api_key=secret,
    )
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        # Invalid bounds must fail with 422
        assert (
            client.put("/api/settings", json={"warmup_seconds": 1801}).status_code == 422
        )
        assert (
            client.put("/api/settings", json={"baseline_duration_seconds": 5}).status_code
            == 422
        )
        assert (
            client.put("/api/settings", json={"moving_avg_window": 35}).status_code == 422
        )
        assert (
            client.put("/api/settings", json={"elevated_ratio_threshold": 1.01}).status_code
            == 422
        )
        assert (
            client.put("/api/settings", json={"ai_daily_limit": 0}).status_code == 422
        )
        assert (
            client.put("/api/settings", json={"workspace_name": "   "}).status_code == 422
        )
        assert (
            client.put("/api/settings", json={"workspace_name": "X" * 51}).status_code
            == 422
        )

        # Valid update persists and syncs live SensorProcessor
        upd = client.put(
            "/api/settings",
            json={
                "warmup_seconds": 150,
                "baseline_duration_seconds": 45,
                "moving_avg_window": 7,
                "elevated_ratio_threshold": 1.25,
                "high_shift_ratio_threshold": 1.6,
                "anomaly_consecutive_count": 4,
                "ai_daily_limit": 80,
                "workspace_name": "Cleanroom Alpha",
            },
        )
        assert upd.status_code == 200
        body = upd.json()
        assert body["settings"]["warmup_seconds"] == 150
        assert body["settings"]["workspace_name"] == "Cleanroom Alpha"
        assert body["gemini_key_configured"] is True
        assert secret not in upd.text

        assert app.state.processor.warmup_seconds == 150
        assert app.state.processor.moving_avg_window == 7
        assert app.state.processor.elevated_ratio_threshold == pytest.approx(1.25)

        get_resp = client.get("/api/settings")
        assert get_resp.status_code == 200
        assert secret not in get_resp.text
        assert get_resp.json()["gemini_key_configured"] is True
