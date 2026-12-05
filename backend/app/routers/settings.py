"""Application settings and system health endpoints (never exposes secret API keys)."""

from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from app.config import Settings
from app.db.database import DatabaseManager
from app.dependencies import (
    get_app_settings_obj,
    get_db,
    get_processor,
    get_serial_manager,
)
from app.processing import SensorProcessor
from app.serial_manager import SerialManager

router = APIRouter(tags=["settings", "system"])


class SettingsUpdateRequest(BaseModel):
    """Partial or full update payload for persisted AirSense settings."""

    warmup_seconds: int | None = Field(default=None, ge=0, le=1800)
    baseline_duration_seconds: int | None = Field(default=None, ge=10, le=300)
    moving_avg_window: int | None = Field(default=None, ge=1, le=30)
    elevated_ratio_threshold: float | None = Field(default=None, ge=1.05, le=3.0)
    high_shift_ratio_threshold: float | None = Field(default=None, gt=1.05, le=10.0)
    anomaly_consecutive_count: int | None = Field(default=None, ge=1, le=20)
    ai_daily_limit: int | None = Field(default=None, ge=1, le=500)
    workspace_name: str | None = Field(default=None, min_length=1, max_length=50)

    @field_validator("workspace_name")
    @classmethod
    def validate_workspace_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("workspace_name must be a non-empty string.")
        if len(cleaned) > 50:
            raise ValueError("workspace_name must be at most 50 characters.")
        return cleaned


@router.get("/api/settings")
async def get_settings_endpoint(
    db: DatabaseManager = Depends(get_db),
    settings: Settings = Depends(get_app_settings_obj),
) -> dict[str, Any]:
    """Return runtime settings from SQLite plus non-secret integration flags."""
    return {
        "settings": db.get_app_settings(),
        "gemini_key_configured": settings.gemini_key_configured,
        "gemini_model": settings.gemini_model,
        "serial_baud_rate": settings.serial_baud_rate,
    }


@router.put("/api/settings")
async def update_settings_endpoint(
    payload: SettingsUpdateRequest,
    db: DatabaseManager = Depends(get_db),
    processor: SensorProcessor = Depends(get_processor),
    settings: Settings = Depends(get_app_settings_obj),
) -> dict[str, Any]:
    """Update persisted settings and immediately synchronize SensorProcessor."""
    updates = payload.model_dump(exclude_none=True)
    current = db.get_app_settings()
    merged_elevated = float(
        updates.get("elevated_ratio_threshold", current["elevated_ratio_threshold"])
    )
    merged_high = float(
        updates.get("high_shift_ratio_threshold", current["high_shift_ratio_threshold"])
    )
    if merged_elevated >= merged_high:
        raise HTTPException(
            status_code=422,
            detail=(
                "elevated_ratio_threshold must be strictly less than "
                "high_shift_ratio_threshold."
            ),
        )

    updated = db.update_app_settings(updates)
    processor.update_config(updated)
    return {
        "settings": updated,
        "gemini_key_configured": settings.gemini_key_configured,
    }


@router.get("/api/system/health")
async def get_system_health(
    request: Request,
    db: DatabaseManager = Depends(get_db),
    settings: Settings = Depends(get_app_settings_obj),
    serial_manager: SerialManager = Depends(get_serial_manager),
) -> dict[str, Any]:
    """Return local database, WAL mode, uptime, and non-secret configuration health."""
    wal_mode = db.get_wal_mode()
    started_at = getattr(request.app.state, "started_at_monotonic", time.monotonic())
    uptime_seconds = round(max(0.0, time.monotonic() - started_at), 2)
    serial_status = serial_manager.get_status()

    return {
        "status": "ok",
        "db_path": str(db.db_path),
        "db_size_bytes": db.get_db_size_bytes(),
        "wal_mode": wal_mode,
        "wal_enabled": wal_mode == "wal",
        "server_uptime_seconds": uptime_seconds,
        "gemini_key_configured": settings.gemini_key_configured,
        "serial_connected": bool(serial_status["connected"]),
    }
