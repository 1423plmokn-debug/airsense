"""Device & serial connection endpoints for AirSense AI."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.config import Settings
from app.dependencies import get_app_settings_obj, get_serial_manager
from app.processing import CalibrationError
from app.serial_manager import SerialConnectionError, SerialManager

router = APIRouter(prefix="/api/device", tags=["device"])


class ConnectRequest(BaseModel):
    """Request payload for opening an Arduino Nano Windows COM port."""

    port: str | None = Field(default=None, description="Windows COM port, e.g. COM3")
    baudrate: int | None = Field(default=None, ge=300, le=4000000)


@router.get("/ports")
async def list_serial_ports(
    serial_manager: SerialManager = Depends(get_serial_manager),
) -> dict[str, Any]:
    """List available serial COM ports and flag CH340 adapters."""
    ports = await asyncio.to_thread(serial_manager.list_ports)
    return {"ports": ports}


@router.get("/status")
async def get_device_status(
    serial_manager: SerialManager = Depends(get_serial_manager),
) -> dict[str, Any]:
    """Return real-time device connection, sensor health, warm-up, and baseline state."""
    return serial_manager.get_status()


@router.post("/connect")
async def connect_device(
    payload: ConnectRequest = Body(default_factory=ConnectRequest),
    serial_manager: SerialManager = Depends(get_serial_manager),
    settings: Settings = Depends(get_app_settings_obj),
) -> dict[str, Any]:
    """Connect to the Arduino Nano serial port and begin NDJSON streaming."""
    target_port = (payload.port or settings.serial_port or "").strip()
    if not target_port:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Serial port is required (pass `port` or configure SERIAL_PORT in .env).",
        )
    target_baud = payload.baudrate or settings.serial_baud_rate

    try:
        return await asyncio.to_thread(serial_manager.connect, target_port, target_baud)
    except SerialConnectionError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc


@router.post("/disconnect")
async def disconnect_device(
    serial_manager: SerialManager = Depends(get_serial_manager),
) -> dict[str, Any]:
    """Disconnect the serial reader and release the Windows COM port."""
    return await asyncio.to_thread(serial_manager.disconnect)


@router.post("/calibrate-baseline")
async def calibrate_baseline(
    serial_manager: SerialManager = Depends(get_serial_manager),
) -> dict[str, Any]:
    """Trigger MQ-135 baseline calibration when connected and past warm-up."""
    try:
        return serial_manager.start_baseline_calibration()
    except CalibrationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
