"""Latest reading and historical trend endpoints backed by SQLite."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query

from app.db.database import DatabaseManager
from app.dependencies import get_db

router = APIRouter(prefix="/api/readings", tags=["readings"])

_RANGE_DELTAS: dict[str, timedelta] = {
    "1h": timedelta(hours=1),
    "6h": timedelta(hours=6),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
}


@router.get("/latest")
async def get_latest_reading(
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Return the most recent stored reading, or null if none exist."""
    return {"reading": db.get_latest_reading()}


@router.get("/trend")
async def get_readings_trend(
    time_range: Literal["1h", "6h", "24h", "7d"] = Query(default="1h", alias="range"),
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Return real timestamped readings from SQLite for the requested window."""
    since_dt = datetime.now(timezone.utc) - _RANGE_DELTAS[time_range]
    points = db.get_readings_trend(since_dt.isoformat())
    return {
        "range": time_range,
        "count": len(points),
        "points": points,
    }
