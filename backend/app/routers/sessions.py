"""Monitoring session management and paginated reading history endpoints."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.db.database import DatabaseManager
from app.dependencies import get_db, get_processor
from app.processing import SensorProcessor

router = APIRouter(prefix="/api/sessions", tags=["sessions"])


class SessionStartRequest(BaseModel):
    """Optional metadata when starting a monitoring session."""

    notes: str | None = Field(default=None, max_length=1000)


class SessionStopRequest(BaseModel):
    """Optional target session ID when stopping monitoring."""

    session_id: int | None = None


@router.get("")
async def list_sessions(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    session_status: Literal["active", "completed"] | None = Query(
        default=None, alias="status"
    ),
    limit: int = Query(default=100, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """List monitoring sessions ordered newest first with optional filters."""
    sessions = db.list_sessions(
        limit=limit,
        offset=offset,
        start_date=start_date,
        end_date=end_date,
        status=session_status,
    )
    return {"sessions": sessions}


@router.post("/start", status_code=status.HTTP_201_CREATED)
async def start_session(
    payload: SessionStartRequest = Body(default_factory=SessionStartRequest),
    db: DatabaseManager = Depends(get_db),
    processor: SensorProcessor = Depends(get_processor),
) -> dict[str, Any]:
    """Start a new active monitoring session."""
    session = db.start_session(
        notes=payload.notes,
        baseline_value=processor.baseline_value,
    )
    return {"session": session}


@router.post("/stop")
async def stop_session(
    payload: SessionStopRequest | None = Body(default=None),
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Stop the active (or specified) monitoring session and finalize aggregates."""
    target_id = payload.session_id if payload else None
    stopped = db.stop_session(session_id=target_id)
    if stopped is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active monitoring session found to stop.",
        )
    return {"session": stopped}


@router.get("/{session_id}")
async def get_session(
    session_id: int,
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Fetch a single monitoring session with summary stats."""
    session = db.get_session(session_id)
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_id} not found.",
        )
    return {"session": session}


@router.get("/{session_id}/readings")
async def get_session_readings(
    session_id: int,
    limit: int = Query(default=100, ge=1, le=5000),
    offset: int = Query(default=0, ge=0),
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Fetch paginated sensor readings recorded during a monitoring session."""
    if db.get_session(session_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_id} not found.",
        )
    readings, total = db.get_session_readings(
        session_id=session_id, limit=limit, offset=offset
    )
    return {
        "session_id": session_id,
        "total": total,
        "limit": limit,
        "offset": offset,
        "readings": readings,
    }
