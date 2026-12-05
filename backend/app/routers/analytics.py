"""Offline-first local statistical analytics and session comparison endpoints."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db.database import DatabaseManager
from app.dependencies import get_db
from app.stats_utils import (
    compute_metric_stats as _metric_stats,
    compute_pearson_correlation as _pearson_correlation,
)

router = APIRouter(prefix="/api/analytics", tags=["analytics"])

_RANGE_DELTAS: dict[str, timedelta] = {
    "1h": timedelta(hours=1),
    "6h": timedelta(hours=6),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
}


def _build_elapsed_series(
    session: dict[str, Any], readings: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    if not readings:
        return []

    try:
        anchor_dt = datetime.fromisoformat(readings[0]["timestamp"])
    except Exception:
        anchor_dt = datetime.fromisoformat(session["started_at"])

    series: list[dict[str, Any]] = []
    for r in readings:
        try:
            curr_dt = datetime.fromisoformat(r["timestamp"])
            elapsed = max(0.0, round((curr_dt - anchor_dt).total_seconds(), 1))
        except Exception:
            elapsed = round(float(r["uptime_ms"]) / 1000.0, 1)

        series.append(
            {
                "elapsed_seconds": elapsed,
                "timestamp": r["timestamp"],
                "temp_raw": r["temp_raw"],
                "hum_raw": r["hum_raw"],
                "mq_raw": r["mq_raw"],
                "mq_filtered": r["mq_filtered"],
                "baseline_ratio": r["baseline_ratio"],
            }
        )
    return series


@router.get("/summary")
async def get_analytics_summary(
    session_id: int | None = Query(default=None),
    time_range: Literal["1h", "6h", "24h", "7d", "all"] = Query(
        default="24h", alias="range"
    ),
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Compute local statistical summary, Pearson correlations, and trend points."""
    since_iso: str | None = None
    if session_id is not None:
        session = db.get_session(session_id)
        if session is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Session {session_id} not found.",
            )
        readings = db.get_readings_for_analytics(session_id=session_id)
        alerts_count = db.count_alerts_for_scope(session_id=session_id)
    else:
        if time_range != "all":
            since_iso = (
                datetime.now(timezone.utc) - _RANGE_DELTAS[time_range]
            ).isoformat()
        readings = db.get_readings_for_analytics(since_iso=since_iso)
        alerts_count = db.count_alerts_for_scope(since_iso=since_iso)

    temps: list[float] = []
    hums: list[float] = []
    mq_raws: list[float] = []
    mq_filtered_vals: list[float] = []
    ratios: list[float] = []
    pair_mq_temp_x: list[float] = []
    pair_mq_temp_y: list[float] = []
    pair_mq_hum_x: list[float] = []
    pair_mq_hum_y: list[float] = []

    valid_dht_count = 0
    warmup_readings_count = 0

    trend_points: list[dict[str, Any]] = []
    for r in readings:
        mq_raws.append(float(r["mq_raw"]))
        mq_filtered_vals.append(float(r["mq_filtered"]))

        if r["is_warming_up"]:
            warmup_readings_count += 1

        if r["dht_ok"] and r["temp_raw"] is not None and r["hum_raw"] is not None:
            valid_dht_count += 1
            t_val = float(r["temp_raw"])
            h_val = float(r["hum_raw"])
            temps.append(t_val)
            hums.append(h_val)
            pair_mq_temp_x.append(t_val)
            pair_mq_temp_y.append(float(r["mq_filtered"]))
            pair_mq_hum_x.append(h_val)
            pair_mq_hum_y.append(float(r["mq_filtered"]))

        if r["baseline_ratio"] is not None:
            ratios.append(float(r["baseline_ratio"]))

        trend_points.append(
            {
                "timestamp": r["timestamp"],
                "temp_raw": r["temp_raw"],
                "hum_raw": r["hum_raw"],
                "mq_raw": r["mq_raw"],
                "mq_filtered": r["mq_filtered"],
                "baseline_ratio": r["baseline_ratio"],
            }
        )

    return {
        "scope": "session" if session_id is not None else time_range,
        "session_id": session_id,
        "readings_count": len(readings),
        "valid_dht_count": valid_dht_count,
        "warmup_readings_count": warmup_readings_count,
        "alerts_count": alerts_count,
        "temperature": _metric_stats(temps, include_std=True),
        "humidity": _metric_stats(hums, include_std=True),
        "mq_raw": _metric_stats(mq_raws, include_std=True),
        "mq_filtered": _metric_stats(mq_filtered_vals, include_std=True),
        "baseline_ratio": _metric_stats(ratios, include_std=False),
        "correlation": {
            "mq_vs_temp": _pearson_correlation(pair_mq_temp_x, pair_mq_temp_y),
            "mq_vs_hum": _pearson_correlation(pair_mq_hum_x, pair_mq_hum_y),
        },
        "trend_points": trend_points,
    }


@router.get("/compare")
async def compare_sessions(
    session_a: int = Query(...),
    session_b: int = Query(...),
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Compare two recorded SQLite sessions side-by-side over normalized elapsed time."""
    summary_a = db.get_session(session_a)
    if summary_a is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_a} not found.",
        )

    summary_b = db.get_session(session_b)
    if summary_b is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_b} not found.",
        )

    readings_a = db.get_readings_for_analytics(session_id=session_a)
    readings_b = db.get_readings_for_analytics(session_id=session_b)

    return {
        "session_a": {
            "summary": summary_a,
            "series": _build_elapsed_series(summary_a, readings_a),
        },
        "session_b": {
            "summary": summary_b,
            "series": _build_elapsed_series(summary_b, readings_b),
        },
    }
