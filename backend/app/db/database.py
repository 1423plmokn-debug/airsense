"""Thread-safe SQLite database manager (WAL mode) and repository helpers."""

from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

DEFAULT_APP_SETTINGS: dict[str, str] = {
    "warmup_seconds": "180",
    "baseline_duration_seconds": "60",
    "moving_avg_window": "5",
    "elevated_ratio_threshold": "1.20",
    "high_shift_ratio_threshold": "1.45",
    "anomaly_consecutive_count": "3",
    "ai_daily_limit": "50",
    "workspace_name": "AirSense Station",
}

_INT_SETTING_KEYS = {
    "warmup_seconds",
    "baseline_duration_seconds",
    "moving_avg_window",
    "anomaly_consecutive_count",
    "ai_daily_limit",
}
_FLOAT_SETTING_KEYS = {
    "elevated_ratio_threshold",
    "high_shift_ratio_threshold",
}


def utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp string."""
    return datetime.now(timezone.utc).isoformat()


def _cast_setting_value(key: str, raw: str) -> Any:
    if key in _INT_SETTING_KEYS:
        return int(float(raw))
    if key in _FLOAT_SETTING_KEYS:
        return float(raw)
    return raw


def _serialize_session(row: sqlite3.Row) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": row["id"],
        "started_at": row["started_at"],
        "ended_at": row["ended_at"],
        "status": row["status"],
        "baseline_value": row["baseline_value"],
        "readings_count": row["readings_count"],
        "avg_temp": row["avg_temp"],
        "avg_hum": row["avg_hum"],
        "avg_mq_raw": row["avg_mq_raw"],
        "notes": row["notes"],
    }
    keys = row.keys()
    if "alerts_count" in keys:
        data["alerts_count"] = int(row["alerts_count"] or 0)
    return data


def _serialize_reading(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "session_id": row["session_id"],
        "timestamp": row["timestamp"],
        "seq": row["seq"],
        "uptime_ms": row["uptime_ms"],
        "temp_raw": row["temp_raw"],
        "hum_raw": row["hum_raw"],
        "dht_ok": bool(row["dht_ok"]),
        "mq_raw": row["mq_raw"],
        "mq_filtered": row["mq_filtered"],
        "baseline_ratio": row["baseline_ratio"],
        "indicator_status": row["indicator_status"],
        "is_warming_up": bool(row["is_warming_up"]),
    }


def _serialize_alert(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "session_id": row["session_id"],
        "timestamp": row["timestamp"],
        "alert_type": row["alert_type"],
        "severity": row["severity"],
        "message": row["message"],
        "mq_value": row["mq_value"],
        "baseline_ratio": row["baseline_ratio"],
        "temp_context": row["temp_context"],
        "hum_context": row["hum_context"],
        "acknowledged": bool(row["acknowledged"]),
    }


class DatabaseManager:
    """Thread-safe SQLite manager enabling WAL mode, FKs, and schema seeding."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._write_lock = threading.RLock()
        self._conn_lock = threading.Lock()
        self._local = threading.local()
        self._connections: list[sqlite3.Connection] = []
        self.initialize()

    def _get_connection(self) -> sqlite3.Connection:
        conn: sqlite3.Connection | None = getattr(self._local, "conn", None)
        if conn is not None:
            return conn

        conn = sqlite3.connect(
            str(self.db_path),
            timeout=5.0,
            check_same_thread=False,
            isolation_level=None,
        )
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON;")
        conn.execute("PRAGMA busy_timeout=5000;")
        self._local.conn = conn
        with self._conn_lock:
            self._connections.append(conn)
        return conn

    @contextmanager
    def _write_tx(self) -> Iterator[sqlite3.Connection]:
        with self._write_lock:
            conn = self._get_connection()
            conn.execute("BEGIN IMMEDIATE;")
            try:
                yield conn
            except Exception:
                if conn.in_transaction:
                    conn.execute("ROLLBACK;")
                raise
            else:
                if conn.in_transaction:
                    conn.execute("COMMIT;")

    def initialize(self) -> None:
        """Create schema tables, indexes, WAL mode, and seed default settings."""
        with self._write_lock:
            conn = self._get_connection()
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA synchronous=NORMAL;")
            conn.execute("PRAGMA foreign_keys=ON;")
            conn.execute("PRAGMA busy_timeout=5000;")

            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    started_at TEXT NOT NULL,
                    ended_at TEXT,
                    status TEXT NOT NULL DEFAULT 'active',
                    baseline_value REAL,
                    readings_count INTEGER NOT NULL DEFAULT 0,
                    avg_temp REAL,
                    avg_hum REAL,
                    avg_mq_raw REAL,
                    notes TEXT
                );

                CREATE TABLE IF NOT EXISTS readings (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
                    timestamp TEXT NOT NULL,
                    seq INTEGER NOT NULL,
                    uptime_ms INTEGER NOT NULL,
                    temp_raw REAL,
                    hum_raw REAL,
                    dht_ok INTEGER NOT NULL,
                    mq_raw INTEGER NOT NULL,
                    mq_filtered REAL NOT NULL,
                    baseline_ratio REAL,
                    indicator_status TEXT NOT NULL,
                    is_warming_up INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS alerts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
                    timestamp TEXT NOT NULL,
                    alert_type TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    message TEXT NOT NULL,
                    mq_value REAL NOT NULL,
                    baseline_ratio REAL,
                    temp_context REAL,
                    hum_context REAL,
                    acknowledged INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS ai_analyses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
                    created_at TEXT NOT NULL,
                    analysis_type TEXT NOT NULL,
                    window_label TEXT,
                    input_summary_json TEXT NOT NULL,
                    output_json TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    model TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS chat_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
                    created_at TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    context_window_json TEXT
                );

                CREATE TABLE IF NOT EXISTS app_settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS reports (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_at TEXT NOT NULL,
                    session_id INTEGER REFERENCES sessions(id) ON DELETE SET NULL,
                    window_label TEXT NOT NULL,
                    format TEXT NOT NULL,
                    readings_count INTEGER NOT NULL,
                    filename TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_readings_session_timestamp
                    ON readings(session_id, timestamp);

                CREATE INDEX IF NOT EXISTS idx_readings_timestamp
                    ON readings(timestamp);

                CREATE INDEX IF NOT EXISTS idx_alerts_session_timestamp
                    ON alerts(session_id, timestamp);
                """
            )

            now = utc_now_iso()
            with self._write_tx() as tx_conn:
                for key, value in DEFAULT_APP_SETTINGS.items():
                    tx_conn.execute(
                        """
                        INSERT OR IGNORE INTO app_settings (key, value, updated_at)
                        VALUES (?, ?, ?);
                        """,
                        (key, value, now),
                    )

    def close(self) -> None:
        """Close all tracked SQLite connections cleanly."""
        with self._conn_lock:
            for conn in self._connections:
                try:
                    conn.close()
                except sqlite3.Error:
                    pass
            self._connections.clear()
        if hasattr(self._local, "conn"):
            delattr(self._local, "conn")

    # ------------------------------------------------------------------
    # Diagnostics & System Helpers
    # ------------------------------------------------------------------

    def get_wal_mode(self) -> str:
        """Return active SQLite journal mode."""
        conn = self._get_connection()
        row = conn.execute("PRAGMA journal_mode;").fetchone()
        return str(row[0]).lower() if row else "unknown"

    def get_db_size_bytes(self) -> int:
        """Return total SQLite database size in bytes (main file + WAL if present)."""
        total = 0
        for suffix in ("", "-wal", "-shm"):
            candidate = Path(f"{self.db_path}{suffix}")
            if candidate.exists():
                total += candidate.stat().st_size
        return total

    def list_tables(self) -> list[str]:
        """Return user-created table names in the database."""
        conn = self._get_connection()
        rows = conn.execute(
            """
            SELECT name FROM sqlite_master
            WHERE type='table' AND name NOT LIKE 'sqlite_%'
            ORDER BY name;
            """
        ).fetchall()
        return [str(r["name"]) for r in rows]

    # ------------------------------------------------------------------
    # App Settings Repository
    # ------------------------------------------------------------------

    def get_app_settings(self) -> dict[str, Any]:
        """Return all persisted settings cast to their appropriate types."""
        conn = self._get_connection()
        rows = conn.execute("SELECT key, value FROM app_settings;").fetchall()
        merged: dict[str, str] = dict(DEFAULT_APP_SETTINGS)
        for row in rows:
            merged[str(row["key"])] = str(row["value"])
        return {k: _cast_setting_value(k, v) for k, v in merged.items()}

    def update_app_settings(self, updates: dict[str, Any]) -> dict[str, Any]:
        """Persist updated settings and return the complete typed settings dict."""
        now = utc_now_iso()
        with self._write_tx() as conn:
            for key, value in updates.items():
                if key not in DEFAULT_APP_SETTINGS:
                    continue
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET
                        value = excluded.value,
                        updated_at = excluded.updated_at;
                    """,
                    (key, str(value), now),
                )
        return self.get_app_settings()

    # ------------------------------------------------------------------
    # Sessions Repository
    # ------------------------------------------------------------------

    def get_active_session(self) -> dict[str, Any] | None:
        """Return the most recent active monitoring session, if any."""
        conn = self._get_connection()
        row = conn.execute(
            """
            SELECT * FROM sessions
            WHERE status = 'active'
            ORDER BY id DESC
            LIMIT 1;
            """
        ).fetchone()
        return _serialize_session(row) if row else None

    def _refresh_session_stats_in_tx(self, conn: sqlite3.Connection, session_id: int) -> None:
        stats = conn.execute(
            """
            SELECT
                COUNT(*) AS cnt,
                ROUND(AVG(temp_raw), 2) AS avg_temp,
                ROUND(AVG(hum_raw), 2) AS avg_hum,
                ROUND(AVG(mq_raw), 2) AS avg_mq_raw
            FROM readings
            WHERE session_id = ?;
            """,
            (session_id,),
        ).fetchone()
        if stats is None:
            return
        conn.execute(
            """
            UPDATE sessions
            SET readings_count = ?,
                avg_temp = ?,
                avg_hum = ?,
                avg_mq_raw = ?
            WHERE id = ?;
            """,
            (
                int(stats["cnt"] or 0),
                stats["avg_temp"],
                stats["avg_hum"],
                stats["avg_mq_raw"],
                session_id,
            ),
        )

    def start_session(
        self,
        notes: str | None = None,
        baseline_value: float | None = None,
    ) -> dict[str, Any]:
        """Close any lingering active sessions and start a new active session."""
        now = utc_now_iso()
        with self._write_tx() as conn:
            active_rows = conn.execute(
                "SELECT id FROM sessions WHERE status = 'active';"
            ).fetchall()
            for row in active_rows:
                self._refresh_session_stats_in_tx(conn, int(row["id"]))
                conn.execute(
                    "UPDATE sessions SET status = 'completed', ended_at = ? WHERE id = ?;",
                    (now, int(row["id"])),
                )

            cur = conn.execute(
                """
                INSERT INTO sessions (started_at, status, baseline_value, readings_count, notes)
                VALUES (?, 'active', ?, 0, ?);
                """,
                (now, baseline_value, notes),
            )
            session_id = int(cur.lastrowid)
            created = conn.execute(
                "SELECT * FROM sessions WHERE id = ?;", (session_id,)
            ).fetchone()
            assert created is not None
            return _serialize_session(created)

    def stop_session(self, session_id: int | None = None) -> dict[str, Any] | None:
        """Finalize an active session and compute summary aggregates."""
        now = utc_now_iso()
        with self._write_tx() as conn:
            if session_id is None:
                target = conn.execute(
                    "SELECT id FROM sessions WHERE status = 'active' ORDER BY id DESC LIMIT 1;"
                ).fetchone()
                if target is None:
                    return None
                target_id = int(target["id"])
            else:
                target = conn.execute(
                    "SELECT id, status FROM sessions WHERE id = ?;", (session_id,)
                ).fetchone()
                if target is None:
                    return None
                target_id = int(target["id"])

            self._refresh_session_stats_in_tx(conn, target_id)
            conn.execute(
                """
                UPDATE sessions
                SET status = 'completed',
                    ended_at = COALESCE(ended_at, ?)
                WHERE id = ?;
                """,
                (now, target_id),
            )
            updated = conn.execute(
                "SELECT * FROM sessions WHERE id = ?;", (target_id,)
            ).fetchone()
            return _serialize_session(updated) if updated else None

    def set_session_baseline(
        self, session_id: int, baseline_value: float
    ) -> dict[str, Any] | None:
        """Persist a calibrated baseline value onto a session record."""
        with self._write_tx() as conn:
            conn.execute(
                "UPDATE sessions SET baseline_value = ? WHERE id = ?;",
                (baseline_value, session_id),
            )
            row = conn.execute(
                "SELECT * FROM sessions WHERE id = ?;", (session_id,)
            ).fetchone()
            return _serialize_session(row) if row else None

    def list_sessions(
        self,
        limit: int = 100,
        offset: int = 0,
        start_date: str | None = None,
        end_date: str | None = None,
        status: str | None = None,
    ) -> list[dict[str, Any]]:
        """Return sessions ordered newest first with optional date/status filters."""
        clauses: list[str] = []
        params: list[Any] = []

        if start_date:
            s_val = start_date.strip()
            if len(s_val) == 10:
                clauses.append("substr(s.started_at, 1, 10) >= ?")
            else:
                clauses.append("s.started_at >= ?")
            params.append(s_val)

        if end_date:
            e_val = end_date.strip()
            if len(e_val) == 10:
                clauses.append("substr(s.started_at, 1, 10) <= ?")
            else:
                clauses.append("s.started_at <= ?")
            params.append(e_val)

        if status:
            clauses.append("s.status = ?")
            params.append(status)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        conn = self._get_connection()
        rows = conn.execute(
            f"""
            SELECT
                s.*,
                (SELECT COUNT(*) FROM alerts a WHERE a.session_id = s.id) AS alerts_count
            FROM sessions s
            {where_sql}
            ORDER BY s.started_at DESC, s.id DESC
            LIMIT ? OFFSET ?;
            """,
            tuple([*params, limit, offset]),
        ).fetchall()
        return [_serialize_session(r) for r in rows]

    def get_session(self, session_id: int) -> dict[str, Any] | None:
        """Return a single session by ID with alert count and min/max/avg metrics."""
        conn = self._get_connection()
        row = conn.execute(
            """
            SELECT
                s.*,
                (SELECT COUNT(*) FROM alerts a WHERE a.session_id = s.id) AS alerts_count
            FROM sessions s
            WHERE s.id = ?;
            """,
            (session_id,),
        ).fetchone()
        if row is None:
            return None

        session_data = _serialize_session(row)
        agg = conn.execute(
            """
            SELECT
                ROUND(MIN(temp_raw), 2) AS min_temp,
                ROUND(MAX(temp_raw), 2) AS max_temp,
                ROUND(MIN(hum_raw), 2) AS min_hum,
                ROUND(MAX(hum_raw), 2) AS max_hum,
                MIN(mq_raw) AS min_mq_raw,
                MAX(mq_raw) AS max_mq_raw,
                ROUND(AVG(mq_filtered), 2) AS avg_mq_filtered,
                ROUND(MIN(mq_filtered), 2) AS min_mq_filtered,
                ROUND(MAX(mq_filtered), 2) AS max_mq_filtered
            FROM readings
            WHERE session_id = ?;
            """,
            (session_id,),
        ).fetchone()
        if agg is not None:
            session_data.update(
                {
                    "min_temp": agg["min_temp"],
                    "max_temp": agg["max_temp"],
                    "min_hum": agg["min_hum"],
                    "max_hum": agg["max_hum"],
                    "min_mq_raw": agg["min_mq_raw"],
                    "max_mq_raw": agg["max_mq_raw"],
                    "avg_mq_filtered": agg["avg_mq_filtered"],
                    "min_mq_filtered": agg["min_mq_filtered"],
                    "max_mq_filtered": agg["max_mq_filtered"],
                }
            )
        return session_data

    def get_readings_for_analytics(
        self,
        session_id: int | None = None,
        since_iso: str | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch readings ordered chronologically for analytics computation."""
        conn = self._get_connection()
        if session_id is not None:
            rows = conn.execute(
                """
                SELECT * FROM readings
                WHERE session_id = ?
                ORDER BY timestamp ASC, id ASC;
                """,
                (session_id,),
            ).fetchall()
        elif since_iso is not None:
            rows = conn.execute(
                """
                SELECT * FROM readings
                WHERE timestamp >= ?
                ORDER BY timestamp ASC, id ASC;
                """,
                (since_iso,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT * FROM readings
                ORDER BY timestamp ASC, id ASC;
                """
            ).fetchall()
        return [_serialize_reading(r) for r in rows]

    def count_alerts_for_scope(
        self,
        session_id: int | None = None,
        since_iso: str | None = None,
    ) -> int:
        """Count alerts matching a session or time window."""
        conn = self._get_connection()
        if session_id is not None:
            row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM alerts WHERE session_id = ?;",
                (session_id,),
            ).fetchone()
        elif since_iso is not None:
            row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM alerts WHERE timestamp >= ?;",
                (since_iso,),
            ).fetchone()
        else:
            row = conn.execute("SELECT COUNT(*) AS cnt FROM alerts;").fetchone()
        return int(row["cnt"]) if row else 0

    # ------------------------------------------------------------------
    # Readings Repository
    # ------------------------------------------------------------------

    def insert_reading(
        self, reading: dict[str, Any], session_id: int | None = None
    ) -> dict[str, Any]:
        """Insert a processed reading and update active session summary stats."""
        timestamp = reading.get("timestamp") or utc_now_iso()
        with self._write_tx() as conn:
            cur = conn.execute(
                """
                INSERT INTO readings (
                    session_id, timestamp, seq, uptime_ms,
                    temp_raw, hum_raw, dht_ok,
                    mq_raw, mq_filtered, baseline_ratio,
                    indicator_status, is_warming_up
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    session_id,
                    timestamp,
                    int(reading["seq"]),
                    int(reading["uptime_ms"]),
                    reading.get("temp_raw"),
                    reading.get("hum_raw"),
                    1 if reading["dht_ok"] else 0,
                    int(reading["mq_raw"]),
                    float(reading["mq_filtered"]),
                    reading.get("baseline_ratio"),
                    str(reading["indicator_status"]),
                    1 if reading["is_warming_up"] else 0,
                ),
            )
            reading_id = int(cur.lastrowid)
            if session_id is not None:
                self._refresh_session_stats_in_tx(conn, session_id)
            row = conn.execute(
                "SELECT * FROM readings WHERE id = ?;", (reading_id,)
            ).fetchone()
            assert row is not None
            return _serialize_reading(row)

    def get_session_readings(
        self, session_id: int, limit: int = 100, offset: int = 0
    ) -> tuple[list[dict[str, Any]], int]:
        """Return paginated readings for a session plus total count."""
        conn = self._get_connection()
        count_row = conn.execute(
            "SELECT COUNT(*) AS total FROM readings WHERE session_id = ?;",
            (session_id,),
        ).fetchone()
        total = int(count_row["total"]) if count_row else 0
        rows = conn.execute(
            """
            SELECT * FROM readings
            WHERE session_id = ?
            ORDER BY timestamp ASC, id ASC
            LIMIT ? OFFSET ?;
            """,
            (session_id, limit, offset),
        ).fetchall()
        return ([_serialize_reading(r) for r in rows], total)

    def get_latest_reading(self) -> dict[str, Any] | None:
        """Return the most recent reading stored in SQLite, or None."""
        conn = self._get_connection()
        row = conn.execute(
            "SELECT * FROM readings ORDER BY timestamp DESC, id DESC LIMIT 1;"
        ).fetchone()
        return _serialize_reading(row) if row else None

    def get_readings_trend(self, since_iso: str) -> list[dict[str, Any]]:
        """Return timestamp-ordered readings since `since_iso`."""
        conn = self._get_connection()
        rows = conn.execute(
            """
            SELECT * FROM readings
            WHERE timestamp >= ?
            ORDER BY timestamp ASC, id ASC;
            """,
            (since_iso,),
        ).fetchall()
        return [_serialize_reading(r) for r in rows]

    # ------------------------------------------------------------------
    # Alerts Repository
    # ------------------------------------------------------------------

    def insert_alert(
        self, alert: dict[str, Any], session_id: int | None = None
    ) -> dict[str, Any]:
        """Insert an environmental shift alert."""
        timestamp = alert.get("timestamp") or utc_now_iso()
        with self._write_tx() as conn:
            cur = conn.execute(
                """
                INSERT INTO alerts (
                    session_id, timestamp, alert_type, severity, message,
                    mq_value, baseline_ratio, temp_context, hum_context, acknowledged
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    session_id,
                    timestamp,
                    str(alert["alert_type"]),
                    str(alert["severity"]),
                    str(alert["message"]),
                    float(alert["mq_value"]),
                    alert.get("baseline_ratio"),
                    alert.get("temp_context"),
                    alert.get("hum_context"),
                    1 if alert.get("acknowledged", False) else 0,
                ),
            )
            alert_id = int(cur.lastrowid)
            row = conn.execute(
                "SELECT * FROM alerts WHERE id = ?;", (alert_id,)
            ).fetchone()
            assert row is not None
            return _serialize_alert(row)

    def list_alerts(
        self,
        session_id: int | None = None,
        unacknowledged_only: bool = False,
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[list[dict[str, Any]], int]:
        """Query alerts with optional session and acknowledgement filters."""
        clauses: list[str] = []
        params: list[Any] = []
        if session_id is not None:
            clauses.append("session_id = ?")
            params.append(session_id)
        if unacknowledged_only:
            clauses.append("acknowledged = 0")

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        conn = self._get_connection()
        count_row = conn.execute(
            f"SELECT COUNT(*) AS total FROM alerts {where_sql};",
            tuple(params),
        ).fetchone()
        total = int(count_row["total"]) if count_row else 0

        rows = conn.execute(
            f"""
            SELECT * FROM alerts
            {where_sql}
            ORDER BY timestamp DESC, id DESC
            LIMIT ? OFFSET ?;
            """,
            tuple([*params, limit, offset]),
        ).fetchall()
        return ([_serialize_alert(r) for r in rows], total)

    def acknowledge_alert(self, alert_id: int) -> dict[str, Any] | None:
        """Mark an alert as acknowledged and return it, or None if missing."""
        with self._write_tx() as conn:
            cur = conn.execute(
                "UPDATE alerts SET acknowledged = 1 WHERE id = ?;",
                (alert_id,),
            )
            if cur.rowcount == 0:
                return None
            row = conn.execute(
                "SELECT * FROM alerts WHERE id = ?;", (alert_id,)
            ).fetchone()
            return _serialize_alert(row) if row else None

    def get_recent_alerts_for_scope(
        self,
        session_id: int | None = None,
        since_iso: str | None = None,
        limit: int = 10,
    ) -> list[dict[str, Any]]:
        """Fetch up to `limit` most recent alerts matching a session or time window."""
        conn = self._get_connection()
        if session_id is not None:
            rows = conn.execute(
                """
                SELECT * FROM alerts
                WHERE session_id = ?
                ORDER BY timestamp DESC, id DESC
                LIMIT ?;
                """,
                (session_id, limit),
            ).fetchall()
        elif since_iso is not None:
            rows = conn.execute(
                """
                SELECT * FROM alerts
                WHERE timestamp >= ?
                ORDER BY timestamp DESC, id DESC
                LIMIT ?;
                """,
                (since_iso, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT * FROM alerts
                ORDER BY timestamp DESC, id DESC
                LIMIT ?;
                """,
                (limit,),
            ).fetchall()
        return [_serialize_alert(r) for r in rows]

    # ------------------------------------------------------------------
    # AI Analyses & Chat History Repositories
    # ------------------------------------------------------------------

    @staticmethod
    def _serialize_ai_analysis(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "session_id": row["session_id"],
            "created_at": row["created_at"],
            "analysis_type": row["analysis_type"],
            "window_label": row["window_label"],
            "input_summary": json.loads(row["input_summary_json"]),
            "output": json.loads(row["output_json"]),
            "provider": row["provider"],
            "model": row["model"],
        }

    @staticmethod
    def _serialize_chat_message(row: sqlite3.Row) -> dict[str, Any]:
        ctx_raw = row["context_window_json"]
        return {
            "id": row["id"],
            "session_id": row["session_id"],
            "created_at": row["created_at"],
            "role": row["role"],
            "content": row["content"],
            "context_window": json.loads(ctx_raw) if ctx_raw else None,
        }

    def insert_ai_analysis(
        self,
        *,
        session_id: int | None,
        analysis_type: str,
        window_label: str | None,
        input_summary: dict[str, Any],
        output: dict[str, Any],
        provider: str,
        model: str,
    ) -> dict[str, Any]:
        """Persist a completed AI environmental analysis into SQLite."""
        now = utc_now_iso()
        with self._write_tx() as conn:
            cur = conn.execute(
                """
                INSERT INTO ai_analyses (
                    session_id, created_at, analysis_type, window_label,
                    input_summary_json, output_json, provider, model
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    session_id,
                    now,
                    analysis_type,
                    window_label,
                    json.dumps(input_summary, ensure_ascii=False),
                    json.dumps(output, ensure_ascii=False),
                    provider,
                    model,
                ),
            )
            row_id = int(cur.lastrowid)
            row = conn.execute(
                "SELECT * FROM ai_analyses WHERE id = ?;", (row_id,)
            ).fetchone()
            assert row is not None
            return self._serialize_ai_analysis(row)

    def list_ai_analyses(self, limit: int = 50, offset: int = 0) -> list[dict[str, Any]]:
        """List saved AI analyses newest first."""
        conn = self._get_connection()
        rows = conn.execute(
            """
            SELECT * FROM ai_analyses
            ORDER BY created_at DESC, id DESC
            LIMIT ? OFFSET ?;
            """,
            (limit, offset),
        ).fetchall()
        return [self._serialize_ai_analysis(r) for r in rows]

    def get_latest_ai_analysis(self) -> dict[str, Any] | None:
        """Return the latest saved AI analysis, or None if none exist."""
        conn = self._get_connection()
        row = conn.execute(
            "SELECT * FROM ai_analyses ORDER BY created_at DESC, id DESC LIMIT 1;"
        ).fetchone()
        return self._serialize_ai_analysis(row) if row else None

    def count_ai_analyses(self) -> int:
        """Return total count of persisted AI analyses."""
        conn = self._get_connection()
        row = conn.execute("SELECT COUNT(*) AS cnt FROM ai_analyses;").fetchone()
        return int(row["cnt"]) if row else 0

    def count_today_ai_calls(self) -> int:
        """Count today's UTC AI calls across analyses and assistant replies."""
        today_prefix = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        conn = self._get_connection()
        a_row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM ai_analyses WHERE substr(created_at, 1, 10) = ?;",
            (today_prefix,),
        ).fetchone()
        c_row = conn.execute(
            """
            SELECT COUNT(*) AS cnt FROM chat_messages
            WHERE role = 'assistant' AND substr(created_at, 1, 10) = ?;
            """,
            (today_prefix,),
        ).fetchone()
        return int(a_row["cnt"] if a_row else 0) + int(c_row["cnt"] if c_row else 0)

    def insert_chat_message(
        self,
        *,
        session_id: int | None,
        role: str,
        content: str,
        context_window: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Persist a chat message turn into SQLite."""
        now = utc_now_iso()
        ctx_json = json.dumps(context_window, ensure_ascii=False) if context_window else None
        with self._write_tx() as conn:
            cur = conn.execute(
                """
                INSERT INTO chat_messages (
                    session_id, created_at, role, content, context_window_json
                )
                VALUES (?, ?, ?, ?, ?);
                """,
                (session_id, now, role, content, ctx_json),
            )
            row_id = int(cur.lastrowid)
            row = conn.execute(
                "SELECT * FROM chat_messages WHERE id = ?;", (row_id,)
            ).fetchone()
            assert row is not None
            return self._serialize_chat_message(row)

    def list_chat_messages(self, limit: int = 100, offset: int = 0) -> list[dict[str, Any]]:
        """List saved chat messages in chronological order."""
        conn = self._get_connection()
        rows = conn.execute(
            """
            SELECT * FROM (
                SELECT * FROM chat_messages
                ORDER BY created_at DESC, id DESC
                LIMIT ? OFFSET ?
            ) sub
            ORDER BY created_at ASC, id ASC;
            """,
            (limit, offset),
        ).fetchall()
        return [self._serialize_chat_message(r) for r in rows]

    def clear_chat_history(self) -> int:
        """Delete all saved chat messages and return deleted row count."""
        with self._write_tx() as conn:
            cur = conn.execute("DELETE FROM chat_messages;")
            return int(cur.rowcount or 0)

    def get_latest_ai_analysis_for_scope(
        self,
        session_id: int | None = None,
        window_label: str | None = None,
    ) -> dict[str, Any] | None:
        """Return the latest saved AI analysis matching a session or window label."""
        conn = self._get_connection()
        if session_id is not None:
            row = conn.execute(
                """
                SELECT * FROM ai_analyses
                WHERE session_id = ?
                ORDER BY created_at DESC, id DESC
                LIMIT 1;
                """,
                (session_id,),
            ).fetchone()
        elif window_label is not None:
            row = conn.execute(
                """
                SELECT * FROM ai_analyses
                WHERE window_label = ? AND session_id IS NULL
                ORDER BY created_at DESC, id DESC
                LIMIT 1;
                """,
                (window_label,),
            ).fetchone()
        else:
            row = None
        return self._serialize_ai_analysis(row) if row else None

    # ------------------------------------------------------------------
    # Reports Export History Repository
    # ------------------------------------------------------------------

    @staticmethod
    def _serialize_report(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "created_at": row["created_at"],
            "session_id": row["session_id"],
            "window_label": row["window_label"],
            "format": row["format"],
            "readings_count": row["readings_count"],
            "filename": row["filename"],
        }

    def insert_report_record(
        self,
        *,
        session_id: int | None,
        window_label: str,
        fmt: str,
        readings_count: int,
        filename: str,
    ) -> dict[str, Any]:
        """Log a successfully generated PDF or CSV report export into SQLite."""
        now = utc_now_iso()
        with self._write_tx() as conn:
            cur = conn.execute(
                """
                INSERT INTO reports (
                    created_at, session_id, window_label, format, readings_count, filename
                )
                VALUES (?, ?, ?, ?, ?, ?);
                """,
                (now, session_id, window_label, fmt, readings_count, filename),
            )
            row_id = int(cur.lastrowid)
            row = conn.execute(
                "SELECT * FROM reports WHERE id = ?;", (row_id,)
            ).fetchone()
            assert row is not None
            return self._serialize_report(row)

    def list_reports(self, limit: int = 50, offset: int = 0) -> list[dict[str, Any]]:
        """List exported report records newest first."""
        conn = self._get_connection()
        rows = conn.execute(
            """
            SELECT * FROM reports
            ORDER BY created_at DESC, id DESC
            LIMIT ? OFFSET ?;
            """,
            (limit, offset),
        ).fetchall()
        return [self._serialize_report(r) for r in rows]
