"""Alert query and acknowledgement endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db.database import DatabaseManager
from app.dependencies import get_db

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


@router.get("")
async def list_alerts(
    session_id: int | None = Query(default=None),
    unacknowledged_only: bool = Query(default=False),
    limit: int = Query(default=100, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """List persisted environmental shift alerts with optional filters."""
    alerts, total = db.list_alerts(
        session_id=session_id,
        unacknowledged_only=unacknowledged_only,
        limit=limit,
        offset=offset,
    )
    return {"alerts": alerts, "total": total}


@router.post("/{alert_id}/acknowledge")
async def acknowledge_alert(
    alert_id: int,
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Acknowledge a specific alert by ID."""
    updated = db.acknowledge_alert(alert_id)
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Alert {alert_id} not found.",
        )
    return {"alert": updated}
