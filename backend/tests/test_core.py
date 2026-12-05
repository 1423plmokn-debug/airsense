"""Comprehensive Phase 2 tests for AirSense AI backend (no physical Arduino required)."""

from __future__ import annotations

import json
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
import serial
from fastapi.testclient import TestClient

from app.config import Settings
from app.db.database import DatabaseManager
from app.main import create_app
from app.processing import CalibrationError, SensorProcessor, parse_ndjson_line
from app.serial_manager import SerialManager
from app.ws_manager import WebSocketManager


# ---------------------------------------------------------------------------
# 1. SQLite WAL Mode, 6 Tables, Indexes, and Default Seeding
# ---------------------------------------------------------------------------


def test_database_wal_tables_and_seed(tmp_path: Path) -> None:
    db_path = tmp_path / "nested_data" / "airsense_test.db"
    db = DatabaseManager(db_path)
    try:
        assert db_path.parent.exists()
        assert db.get_wal_mode() == "wal"

        tables = set(db.list_tables())
        assert {
            "sessions",
            "readings",
            "alerts",
            "ai_analyses",
            "chat_messages",
            "app_settings",
        }.issubset(tables)

        conn = db._get_connection()
        idx_rows = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='index';"
        ).fetchall()
        indexes = {r["name"] for r in idx_rows}
        assert "idx_readings_session_timestamp" in indexes
        assert "idx_alerts_session_timestamp" in indexes

        settings = db.get_app_settings()
        assert settings["warmup_seconds"] == 180
        assert settings["baseline_duration_seconds"] == 60
        assert settings["moving_avg_window"] == 5
        assert settings["elevated_ratio_threshold"] == pytest.approx(1.20)
        assert settings["high_shift_ratio_threshold"] == pytest.approx(1.45)
        assert settings["anomaly_consecutive_count"] == 3
        assert settings["ai_daily_limit"] == 50
        assert settings["workspace_name"] == "AirSense Station"

        # Seed defaults only if absent: custom value must survive re-initialization
        db.update_app_settings({"workspace_name": "Lab Bench 1", "warmup_seconds": 90})
        db.initialize()
        reloaded = db.get_app_settings()
        assert reloaded["workspace_name"] == "Lab Bench 1"
        assert reloaded["warmup_seconds"] == 90
    finally:
        db.close()


# ---------------------------------------------------------------------------
# 2. NDJSON Parsing
# ---------------------------------------------------------------------------


def test_ndjson_parsing() -> None:
    boot = parse_ndjson_line(
        '{"event":"boot","device":"airsense_nano","fw":"1.0.0","baud":115200}'
    )
    assert boot is not None
    assert boot.kind == "boot"
    assert boot.payload["device"] == "airsense_nano"
    assert boot.payload["fw"] == "1.0.0"

    valid = parse_ndjson_line(
        '{"seq":1,"uptime_ms":2000,"temp":26.0,"hum":48.0,"dht_ok":true,"mq_raw":312}'
    )
    assert valid is not None
    assert valid.kind == "telemetry"
    assert valid.payload["dht_ok"] is True
    assert valid.payload["temp"] == 26.0
    assert valid.payload["hum"] == 48.0
    assert valid.payload["mq_raw"] == 312

    dht_fail = parse_ndjson_line(
        '{"seq":2,"uptime_ms":4000,"temp":null,"hum":null,"dht_ok":false,"mq_raw":315}'
    )
    assert dht_fail is not None
    assert dht_fail.kind == "telemetry"
    assert dht_fail.payload["dht_ok"] is False
    assert dht_fail.payload["temp"] is None
    assert dht_fail.payload["hum"] is None
    assert dht_fail.payload["mq_raw"] == 315

    # Out-of-bounds DHT should fall back cleanly to dht_ok=False without dropping mq_raw
    dht_oob = parse_ndjson_line(
        '{"seq":3,"uptime_ms":6000,"temp":125.0,"hum":50.0,"dht_ok":true,"mq_raw":320}'
    )
    assert dht_oob is not None
    assert dht_oob.payload["dht_ok"] is False
    assert dht_oob.payload["temp"] is None
    assert dht_oob.payload["hum"] is None
    assert dht_oob.payload["mq_raw"] == 320

    assert parse_ndjson_line("   ") is None

    with pytest.raises(ValueError):
        parse_ndjson_line('{"seq":4,"broken_json')

    with pytest.raises(ValueError):
        parse_ndjson_line(
            '{"seq":5,"uptime_ms":8000,"temp":25.0,"hum":50.0,"dht_ok":true,"mq_raw":1500}'
        )


# ---------------------------------------------------------------------------
# 3. Warm-Up Guard, Moving Average, Calibration, & Sustained Anomaly Detection
# ---------------------------------------------------------------------------


def test_warmup_guard_prevents_premature_alerts_and_calibration() -> None:
    proc = SensorProcessor(warmup_seconds=180, moving_avg_window=3)

    for idx, mq in enumerate((800, 850, 900, 950), start=1):
        out = proc.process_frame(
            {
                "seq": idx,
                "uptime_ms": idx * 2000,
                "temp": 25.0,
                "hum": 45.0,
                "dht_ok": True,
                "mq_raw": mq,
            }
        )
        assert out.reading["is_warming_up"] is True
        assert out.reading["indicator_status"] == "warming_up"
        assert out.alert is None

    with pytest.raises(CalibrationError):
        proc.start_calibration()

    # Cross warm-up boundary at 180s
    post = proc.process_frame(
        {
            "seq": 5,
            "uptime_ms": 182000,
            "temp": None,
            "hum": None,
            "dht_ok": False,
            "mq_raw": 250,
        }
    )
    assert post.reading["is_warming_up"] is False
    assert post.warmup_remaining_seconds == 0
    assert post.reading["indicator_status"] == "uncalibrated"
    assert post.reading["temp_raw"] is None
    assert post.reading["hum_raw"] is None


def test_moving_avg_calibration_and_sustained_alerts() -> None:
    proc = SensorProcessor(
        warmup_seconds=10,
        baseline_duration_seconds=6,
        moving_avg_window=3,
        elevated_ratio_threshold=1.20,
        high_shift_ratio_threshold=1.45,
        anomaly_consecutive_count=3,
        alert_cooldown_seconds=60.0,
    )

    # Move past 10s warm-up
    proc.process_frame(
        {"seq": 1, "uptime_ms": 12000, "temp": 24.0, "hum": 50.0, "dht_ok": True, "mq_raw": 200}
    )

    cal_start = proc.start_calibration()
    assert cal_start["status"] == "calibrating"
    assert cal_start["progress_pct"] == 0.0

    c1 = proc.process_frame(
        {"seq": 2, "uptime_ms": 14000, "temp": 24.0, "hum": 50.0, "dht_ok": True, "mq_raw": 200}
    )
    assert c1.calibration_event is not None
    assert c1.calibration_event["status"] == "calibrating"
    assert c1.calibration_event["progress_pct"] == pytest.approx(33.3, abs=0.2)

    c2 = proc.process_frame(
        {"seq": 3, "uptime_ms": 16000, "temp": 24.0, "hum": 50.0, "dht_ok": True, "mq_raw": 210}
    )
    assert c2.calibration_event is not None
    assert c2.calibration_event["progress_pct"] == pytest.approx(66.7, abs=0.2)

    c3 = proc.process_frame(
        {"seq": 4, "uptime_ms": 18000, "temp": 24.0, "hum": 50.0, "dht_ok": True, "mq_raw": 190}
    )
    assert c3.calibration_event is not None
    assert c3.calibration_event["status"] == "calibrated"
    assert c3.calibration_event["progress_pct"] == 100.0
    assert c3.calibration_event["baseline_value"] == pytest.approx(200.0)
    assert c3.reading["mq_filtered"] == pytest.approx(200.0)
    assert c3.reading["baseline_ratio"] == pytest.approx(1.0)
    assert c3.reading["indicator_status"] == "normal"

    # Two brief elevated readings followed by recovery should NOT trigger alert
    a1 = proc.process_frame(
        {"seq": 5, "uptime_ms": 20000, "temp": 24.5, "hum": 49.0, "dht_ok": True, "mq_raw": 300}
    )
    assert a1.reading["mq_filtered"] == pytest.approx(233.33, abs=0.01)
    assert a1.reading["baseline_ratio"] == pytest.approx(1.167, abs=0.002)
    assert a1.alert is None

    a2 = proc.process_frame(
        {"seq": 6, "uptime_ms": 22000, "temp": 24.5, "hum": 49.0, "dht_ok": True, "mq_raw": 320}
    )
    assert a2.reading["baseline_ratio"] == pytest.approx(1.35, abs=0.01)
    assert a2.reading["indicator_status"] == "elevated"
    assert a2.alert is None  # only 1st elevated reading

    a3 = proc.process_frame(
        {"seq": 7, "uptime_ms": 24000, "temp": 24.5, "hum": 49.0, "dht_ok": True, "mq_raw": 100}
    )
    assert a3.reading["baseline_ratio"] == pytest.approx(1.20, abs=0.01)
    # Feed normal baseline readings to break streak before 3rd
    proc.process_frame(
        {"seq": 8, "uptime_ms": 26000, "temp": 24.5, "hum": 49.0, "dht_ok": True, "mq_raw": 200}
    )
    proc.process_frame(
        {"seq": 9, "uptime_ms": 28000, "temp": 24.5, "hum": 49.0, "dht_ok": True, "mq_raw": 200}
    )

    # Now sustain 3 consecutive readings with baseline_ratio >= 1.20 (mq_raw=260..280)
    s1 = proc.process_frame(
        {"seq": 10, "uptime_ms": 30000, "temp": 25.1, "hum": 47.2, "dht_ok": True, "mq_raw": 320}
    )
    assert s1.reading["indicator_status"] == "elevated"
    assert s1.alert is None

    s2 = proc.process_frame(
        {"seq": 11, "uptime_ms": 32000, "temp": 25.2, "hum": 47.0, "dht_ok": True, "mq_raw": 260}
    )
    assert s2.reading["indicator_status"] == "elevated"
    assert s2.alert is None

    s3 = proc.process_frame(
        {"seq": 12, "uptime_ms": 34000, "temp": 25.3, "hum": 46.8, "dht_ok": True, "mq_raw": 260}
    )
    assert s3.reading["indicator_status"] == "elevated"
    assert s3.alert is not None
    assert s3.alert["alert_type"] == "elevated_shift"
    assert s3.alert["severity"] == "warning"
    assert s3.alert["temp_context"] == pytest.approx(25.3)
    assert s3.alert["hum_context"] == pytest.approx(46.8)

    # Within 60s cooldown -> same alert_type suppressed
    s4 = proc.process_frame(
        {"seq": 13, "uptime_ms": 36000, "temp": 25.4, "hum": 46.5, "dht_ok": True, "mq_raw": 260}
    )
    assert s4.alert is None

    # After 60s cooldown -> same alert_type fires again
    s5 = proc.process_frame(
        {"seq": 14, "uptime_ms": 96000, "temp": 25.5, "hum": 46.0, "dht_ok": True, "mq_raw": 260}
    )
    assert s5.alert is not None
    assert s5.alert["alert_type"] == "elevated_shift"


def test_rolling_zscore_uncalibrated_alert() -> None:
    proc = SensorProcessor(
        warmup_seconds=0,
        moving_avg_window=1,
        anomaly_consecutive_count=3,
        alert_cooldown_seconds=60.0,
    )
    for i in range(1, 13):
        out = proc.process_frame(
            {"seq": i, "uptime_ms": i * 2000, "temp": 23.0, "hum": 45.0, "dht_ok": True, "mq_raw": 250}
        )
        assert out.reading["indicator_status"] == "uncalibrated"
        assert out.alert is None

    # 3 consecutive rapid Z-score spikes while uncalibrated
    z1 = proc.process_frame(
        {"seq": 13, "uptime_ms": 26000, "temp": 23.0, "hum": 45.0, "dht_ok": True, "mq_raw": 310}
    )
    z2 = proc.process_frame(
        {"seq": 14, "uptime_ms": 28000, "temp": 23.0, "hum": 45.0, "dht_ok": True, "mq_raw": 312}
    )
    z3 = proc.process_frame(
        {"seq": 15, "uptime_ms": 30000, "temp": None, "hum": None, "dht_ok": False, "mq_raw": 315}
    )
    assert z1.alert is None
    assert z2.alert is None
    assert z3.alert is not None
    assert z3.alert["alert_type"] == "zscore_anomaly"
    assert z3.alert["baseline_ratio"] is None
    assert z3.alert["temp_context"] is None
    assert z3.alert["hum_context"] is None


# ---------------------------------------------------------------------------
# 4. SerialManager (Mocked PySerial Hardware Stream & Auto-Reconnect)
# ---------------------------------------------------------------------------


class _FakeSerialPort:
    def __init__(self, script: list[bytes | Exception]) -> None:
        self._script = list(script)
        self.reset_called = False
        self.closed = False

    def reset_input_buffer(self) -> None:
        self.reset_called = True

    def readline(self) -> bytes:
        if self.closed:
            raise serial.SerialException("Port closed")
        if self._script:
            item = self._script.pop(0)
            if isinstance(item, Exception):
                raise item
            return item
        time.sleep(0.02)
        return b""

    def close(self) -> None:
        self.closed = True


def test_serial_manager_parsing_and_reconnect(tmp_path: Path) -> None:
    db = DatabaseManager(tmp_path / "serial_test.db")
    proc = SensorProcessor(warmup_seconds=0)
    ws = WebSocketManager()

    port_instances: list[_FakeSerialPort] = []
    first_port = _FakeSerialPort(
        [
            b'{"event":"boot","device":"airsense_nano","fw":"1.0.0","baud":115200}\n',
            b"{corrupt_json_line\n",
            b'{"seq":1,"uptime_ms":2000,"temp":26.0,"hum":48.0,"dht_ok":true,"mq_raw":312}\n',
            serial.SerialException("Simulated USB unplug"),
        ]
    )
    second_port = _FakeSerialPort(
        [
            b'{"seq":1,"uptime_ms":2000,"temp":26.5,"hum":47.5,"dht_ok":true,"mq_raw":318}\n',
        ]
    )

    def fake_factory(**kwargs: object) -> _FakeSerialPort:
        if not port_instances:
            port_instances.append(first_port)
            return first_port
        port_instances.append(second_port)
        return second_port

    def fake_comports() -> list[SimpleNamespace]:
        return [
            SimpleNamespace(
                device="COM3",
                description="USB-SERIAL CH340 (COM3)",
                hwid="USB VID:PID=1A86:7523 SER=5",
            ),
            SimpleNamespace(
                device="COM1",
                description="Communications Port (COM1)",
                hwid="ACPI\\PNP0501",
            ),
        ]

    mgr = SerialManager(
        db=db,
        processor=proc,
        ws_manager=ws,
        dtr_reset_wait=0.0,
        reconnect_backoffs=(0.05, 0.05, 0.1),
        serial_factory=fake_factory,
        ports_provider=fake_comports,
    )

    try:
        ports = mgr.list_ports()
        assert len(ports) == 2
        ch340 = [p for p in ports if p["device"] == "COM3"][0]
        assert ch340["is_ch340"] is True
        com1 = [p for p in ports if p["device"] == "COM1"][0]
        assert com1["is_ch340"] is False

        status = mgr.connect("COM3", 115200)
        assert status["connected"] is True
        assert first_port.reset_called is True

        # Wait briefly for both scripted ports to process
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            latest = db.get_latest_reading()
            if latest and latest["mq_raw"] == 318:
                break
            time.sleep(0.02)

        latest = db.get_latest_reading()
        assert latest is not None
        assert latest["mq_raw"] == 318

        final_status = mgr.get_status()
        assert final_status["connected"] is True
        assert final_status["error_count"] >= 2  # 1 corrupt JSON + 1 unplug event
        assert len(port_instances) == 2
    finally:
        mgr.disconnect()
        db.close()


# ---------------------------------------------------------------------------
# 5. FastAPI REST & WebSocket Tests (Disconnected Honesty & Secret Safety)
# ---------------------------------------------------------------------------


def test_api_disconnected_honesty_and_secret_safety(tmp_path: Path) -> None:
    secret_key = "AIzaSy-DO-NOT-LEAK-IN-API-99999"
    cfg = Settings(
        sqlite_db_path=str(tmp_path / "api_honesty.db"),
        gemini_api_key=secret_key,
    )
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        status_resp = client.get("/api/device/status")
        assert status_resp.status_code == 200
        status_data = status_resp.json()
        assert status_data["connected"] is False
        assert status_data["status"] == "disconnected"
        assert status_data["last_reading"] is None
        assert status_data["sensor_health"] == {"dht11_ok": None, "mq135_ok": None}

        latest_resp = client.get("/api/readings/latest")
        assert latest_resp.status_code == 200
        assert latest_resp.json() == {"reading": None}

        trend_resp = client.get("/api/readings/trend?range=1h")
        assert trend_resp.status_code == 200
        assert trend_resp.json() == {"range": "1h", "count": 0, "points": []}

        sessions_resp = client.get("/api/sessions")
        assert sessions_resp.status_code == 200
        assert sessions_resp.json() == {"sessions": []}

        alerts_resp = client.get("/api/alerts")
        assert alerts_resp.status_code == 200
        assert alerts_resp.json() == {"alerts": [], "total": 0}

        cal_resp = client.post("/api/device/calibrate-baseline")
        assert cal_resp.status_code == 409

        settings_resp = client.get("/api/settings")
        assert settings_resp.status_code == 200
        assert settings_resp.json()["gemini_key_configured"] is True
        assert secret_key not in settings_resp.text

        health_resp = client.get("/api/system/health")
        assert health_resp.status_code == 200
        health_data = health_resp.json()
        assert health_data["wal_mode"] == "wal"
        assert health_data["wal_enabled"] is True
        assert health_data["gemini_key_configured"] is True
        assert health_data["serial_connected"] is False
        assert secret_key not in health_resp.text


def test_api_sessions_readings_alerts_settings_and_ws(tmp_path: Path) -> None:
    cfg = Settings(
        sqlite_db_path=str(tmp_path / "api_full.db"),
        gemini_api_key="",
    )
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        # Start session
        start_resp = client.post("/api/sessions/start", json={"notes": "Indoor baseline run"})
        assert start_resp.status_code == 201
        session_id = start_resp.json()["session"]["id"]

        db: DatabaseManager = app.state.db
        db.insert_reading(
            {
                "seq": 1,
                "uptime_ms": 2000,
                "temp_raw": 26.0,
                "hum_raw": 48.0,
                "dht_ok": True,
                "mq_raw": 300,
                "mq_filtered": 300.0,
                "baseline_ratio": 1.0,
                "indicator_status": "normal",
                "is_warming_up": False,
            },
            session_id=session_id,
        )
        db.insert_reading(
            {
                "seq": 2,
                "uptime_ms": 4000,
                "temp_raw": None,
                "hum_raw": None,
                "dht_ok": False,
                "mq_raw": 360,
                "mq_filtered": 330.0,
                "baseline_ratio": 1.32,
                "indicator_status": "elevated",
                "is_warming_up": False,
            },
            session_id=session_id,
        )
        created_alert = db.insert_alert(
            {
                "alert_type": "elevated_shift",
                "severity": "warning",
                "message": "Sustained elevated gas response",
                "mq_value": 330.0,
                "baseline_ratio": 1.32,
                "temp_context": 26.0,
                "hum_context": 48.0,
            },
            session_id=session_id,
        )

        # Paginated session readings
        page1 = client.get(f"/api/sessions/{session_id}/readings?limit=1&offset=0").json()
        assert page1["total"] == 2
        assert len(page1["readings"]) == 1
        assert page1["readings"][0]["seq"] == 1

        page2 = client.get(f"/api/sessions/{session_id}/readings?limit=1&offset=1").json()
        assert len(page2["readings"]) == 1
        assert page2["readings"][0]["dht_ok"] is False
        assert page2["readings"][0]["temp_raw"] is None

        # Trend returns real stored points
        trend = client.get("/api/readings/trend?range=1h").json()
        assert trend["count"] == 2

        # Stop session and verify summary stats exclude null DHT failure
        stop_resp = client.post("/api/sessions/stop")
        assert stop_resp.status_code == 200
        stopped = stop_resp.json()["session"]
        assert stopped["status"] == "completed"
        assert stopped["readings_count"] == 2
        assert stopped["avg_temp"] == pytest.approx(26.0)
        assert stopped["avg_hum"] == pytest.approx(48.0)
        assert stopped["avg_mq_raw"] == pytest.approx(330.0)

        # Alerts list & acknowledge
        unack = client.get(f"/api/alerts?session_id={session_id}&unacknowledged_only=true").json()
        assert unack["total"] == 1
        ack_resp = client.post(f"/api/alerts/{created_alert['id']}/acknowledge")
        assert ack_resp.status_code == 200
        assert ack_resp.json()["alert"]["acknowledged"] is True
        unack_after = client.get("/api/alerts?unacknowledged_only=true").json()
        assert unack_after["total"] == 0

        # Settings update & cross-field validation
        bad_settings = client.put(
            "/api/settings",
            json={"elevated_ratio_threshold": 1.6, "high_shift_ratio_threshold": 1.4},
        )
        assert bad_settings.status_code == 422

        good_settings = client.put(
            "/api/settings",
            json={"warmup_seconds": 120, "workspace_name": "Studio Lab"},
        )
        assert good_settings.status_code == 200
        assert good_settings.json()["settings"]["warmup_seconds"] == 120
        assert good_settings.json()["settings"]["workspace_name"] == "Studio Lab"
        assert app.state.processor.warmup_seconds == 120

        # Health reports gemini_key_configured=False when empty
        health = client.get("/api/system/health").json()
        assert health["gemini_key_configured"] is False

        # WebSocket /ws/live initial device_status delivery
        with client.websocket_connect("/ws/live") as ws:
            msg = json.loads(ws.receive_text())
            assert msg["type"] == "device_status"
            assert msg["data"]["connected"] is False

        # Connect with empty port returns 400; nonexistent COM port returns 503
        missing_port_resp = client.post("/api/device/connect", json={})
        assert missing_port_resp.status_code == 400

        bad_port_resp = client.post("/api/device/connect", json={"port": "COM254"})
        assert bad_port_resp.status_code == 503


def test_websocket_broadcasts_live_telemetry_and_alerts(tmp_path: Path) -> None:
    cfg = Settings(sqlite_db_path=str(tmp_path / "ws_live.db"))
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        fake_port = _FakeSerialPort(
            [
                b'{"event":"boot","device":"airsense_nano","fw":"1.0.0","baud":115200}\n',
                b'{"seq":1,"uptime_ms":2000,"temp":25.0,"hum":45.0,"dht_ok":true,"mq_raw":310}\n',
            ]
        )
        serial_mgr: SerialManager = app.state.serial_manager
        serial_mgr._serial_factory = lambda **kwargs: fake_port
        serial_mgr.dtr_reset_wait = 0.0

        with client.websocket_connect("/ws/live") as ws:
            initial = json.loads(ws.receive_text())
            assert initial["type"] == "device_status"
            assert initial["data"]["connected"] is False

            conn_resp = client.post("/api/device/connect", json={"port": "COM9"})
            assert conn_resp.status_code == 200
            assert conn_resp.json()["connected"] is True

            # Collect events until we see the live reading event
            seen_types: list[str] = []
            for _ in range(5):
                ev = json.loads(ws.receive_text())
                seen_types.append(ev["type"])
                if ev["type"] == "reading":
                    assert ev["data"]["seq"] == 1
                    assert ev["data"]["mq_raw"] == 310
                    assert ev["data"]["temp_raw"] == 25.0
                    break

            assert "reading" in seen_types

            disc_resp = client.post("/api/device/disconnect")
            assert disc_resp.status_code == 200
            assert disc_resp.json()["connected"] is False


def test_api_calibration_and_high_shift_alert_flow(tmp_path: Path) -> None:
    cfg = Settings(sqlite_db_path=str(tmp_path / "cal_flow.db"))
    app = create_app(settings_override=cfg)

    with TestClient(app) as client:
        client.put(
            "/api/settings",
            json={
                "warmup_seconds": 0,
                "baseline_duration_seconds": 10,
                "moving_avg_window": 2,
                "anomaly_consecutive_count": 3,
            },
        )
        start_resp = client.post("/api/sessions/start", json={"notes": "Calibration test"})
        session_id = start_resp.json()["session"]["id"]

        fake_port = _FakeSerialPort(
            [
                b'{"event":"boot","device":"airsense_nano","fw":"1.0.0","baud":115200}\n',
                b'{"seq":1,"uptime_ms":2000,"temp":25.0,"hum":45.0,"dht_ok":true,"mq_raw":200}\n',
            ]
        )
        serial_mgr: SerialManager = app.state.serial_manager
        serial_mgr._serial_factory = lambda **kwargs: fake_port
        serial_mgr.dtr_reset_wait = 0.0

        client.post("/api/device/connect", json={"port": "COM4"})

        # Wait for first frame
        deadline = time.monotonic() + 2.0
        while time.monotonic() < deadline:
            if client.get("/api/readings/latest").json()["reading"] is not None:
                break
            time.sleep(0.02)

        cal_resp = client.post("/api/device/calibrate-baseline")
        assert cal_resp.status_code == 200
        assert cal_resp.json()["status"] == "calibrating"

        # Feed calibration frames (>= 10s elapsed) and then 3 consecutive high_shift frames (>= 1.45 * 200 = 290)
        fake_port._script.extend(
            [
                b'{"seq":2,"uptime_ms":7000,"temp":25.0,"hum":45.0,"dht_ok":true,"mq_raw":200}\n',
                b'{"seq":3,"uptime_ms":12000,"temp":25.0,"hum":45.0,"dht_ok":true,"mq_raw":200}\n',
                b'{"seq":4,"uptime_ms":14000,"temp":25.2,"hum":44.5,"dht_ok":true,"mq_raw":400}\n',
                b'{"seq":5,"uptime_ms":16000,"temp":25.3,"hum":44.4,"dht_ok":true,"mq_raw":320}\n',
                b'{"seq":6,"uptime_ms":18000,"temp":25.4,"hum":44.3,"dht_ok":true,"mq_raw":320}\n',
            ]
        )

        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            alerts = client.get(f"/api/alerts?session_id={session_id}").json()["alerts"]
            if alerts:
                break
            time.sleep(0.02)

        session_data = client.get(f"/api/sessions/{session_id}").json()["session"]
        assert session_data["baseline_value"] == pytest.approx(200.0)

        alerts_data = client.get(f"/api/alerts?session_id={session_id}").json()["alerts"]
        assert len(alerts_data) == 1
        assert alerts_data[0]["alert_type"] == "high_shift"
        assert alerts_data[0]["severity"] == "critical"

        client.post("/api/device/disconnect")


