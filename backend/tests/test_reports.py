"""Phase 6 tests for offline-first PDF & CSV report exports, NO_DATA guard, and history."""

from __future__ import annotations

import csv
import io
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.db.database import DatabaseManager
from app.main import create_app


def _seed_report_session(db: DatabaseManager) -> int:
    session = db.start_session(notes="Report test run", baseline_value=215.0)
    sid = session["id"]
    base_dt = datetime.now(timezone.utc) - timedelta(minutes=10)
    for i in range(1, 7):
        db.insert_reading(
            {
                "timestamp": (base_dt + timedelta(seconds=i * 2)).isoformat(),
                "seq": i,
                "uptime_ms": 200000 + i * 2000,
                "temp_raw": 24.0 + i * 0.1,
                "hum_raw": 50.0 - i * 0.4,
                "dht_ok": True,
                "mq_raw": 215 + i * 4,
                "mq_filtered": 215.0 + i * 4,
                "baseline_ratio": round((215.0 + i * 4) / 215.0, 3),
                "indicator_status": "normal",
                "is_warming_up": False,
            },
            session_id=sid,
        )
    db.insert_alert(
        {
            "timestamp": (base_dt + timedelta(seconds=12)).isoformat(),
            "alert_type": "elevated_shift",
            "severity": "warning",
            "message": "Relative gas shift observed",
            "mq_value": 239.0,
            "baseline_ratio": 1.112,
            "temp_context": 24.6,
            "hum_context": 47.6,
        },
        session_id=sid,
    )
    return sid


def test_reports_no_data_guard_and_empty_preview(tmp_path: Path) -> None:
    cfg = Settings(sqlite_db_path=str(tmp_path / "reports_empty.db"))
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        prev = client.get("/api/reports/preview?range=24h")
        assert prev.status_code == 200
        assert prev.json()["readings_count"] == 0
        assert prev.json()["saved_ai_analysis"] is None
        assert "MQ-135" in prev.json()["disclaimer"]

        csv_resp = client.get("/api/reports/export/csv?range=24h")
        assert csv_resp.status_code == 400
        assert csv_resp.json()["error_code"] == "NO_DATA"

        pdf_resp = client.get("/api/reports/export/pdf?range=24h")
        assert pdf_resp.status_code == 400
        assert pdf_resp.json()["error_code"] == "NO_DATA"

        assert client.get("/api/reports/history").json() == {"reports": []}


def test_reports_csv_and_pdf_export_and_history_logging(tmp_path: Path) -> None:
    cfg = Settings(sqlite_db_path=str(tmp_path / "reports_full.db"))
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        sid = _seed_report_session(app.state.db)

        # Preview returns real stats & alerts
        prev = client.get(f"/api/reports/preview?session_id={sid}")
        assert prev.status_code == 200
        prev_data = prev.json()
        assert prev_data["readings_count"] == 6
        assert len(prev_data["alerts"]) == 1
        assert prev_data["saved_ai_analysis"] is None

        # CSV Export (UTF-8-SIG + exact columns + 6 data rows)
        csv_resp = client.get(f"/api/reports/export/csv?session_id={sid}")
        assert csv_resp.status_code == 200
        assert "attachment;" in csv_resp.headers["content-disposition"]
        assert csv_resp.content.startswith(b"\xef\xbb\xbf")  # UTF-8 BOM

        decoded = csv_resp.content.decode("utf-8-sig")
        rows = list(csv.reader(io.StringIO(decoded)))
        assert rows[0] == [
            "timestamp",
            "session_id",
            "seq",
            "temp_raw",
            "hum_raw",
            "dht_ok",
            "mq_raw",
            "mq_filtered",
            "baseline_ratio",
            "indicator_status",
            "is_warming_up",
        ]
        assert len(rows) == 7  # 1 header + 6 readings

        # PDF Export (valid %PDF- header + non-empty bytes)
        pdf_resp = client.get(f"/api/reports/export/pdf?session_id={sid}")
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers["content-type"] == "application/pdf"
        assert "attachment;" in pdf_resp.headers["content-disposition"]
        assert pdf_resp.content.startswith(b"%PDF-")
        assert len(pdf_resp.content) > 5000

        # Both exports logged into reports history newest first
        hist = client.get("/api/reports/history")
        assert hist.status_code == 200
        reports = hist.json()["reports"]
        assert len(reports) == 2
        assert reports[0]["format"] == "pdf"
        assert reports[1]["format"] == "csv"
        assert reports[0]["readings_count"] == 6
        assert reports[0]["session_id"] == sid
