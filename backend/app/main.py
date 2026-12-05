"""FastAPI application entrypoint, lifespan management, CORS, and `/ws/live` hub."""

from __future__ import annotations

import asyncio
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import AsyncIterator

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.ai_service import AIService
from app.config import Settings, get_settings
from app.db.database import DatabaseManager
from app.processing import SensorProcessor
from app.report_service import ReportService
from app.routers import (
    ai,
    alerts,
    analytics,
    device,
    readings,
    reports,
    sessions,
    settings as settings_router,
)
from app.serial_manager import SerialManager
from app.ws_manager import WebSocketManager


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Create and configure the AirSense AI FastAPI application."""

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI) -> AsyncIterator[None]:
        cfg = settings_override or get_settings()
        db = DatabaseManager(cfg.resolved_db_path)
        persisted = db.get_app_settings()

        processor = SensorProcessor(
            warmup_seconds=persisted["warmup_seconds"],
            baseline_duration_seconds=persisted["baseline_duration_seconds"],
            moving_avg_window=persisted["moving_avg_window"],
            elevated_ratio_threshold=persisted["elevated_ratio_threshold"],
            high_shift_ratio_threshold=persisted["high_shift_ratio_threshold"],
            anomaly_consecutive_count=persisted["anomaly_consecutive_count"],
        )
        ws_manager = WebSocketManager()
        serial_manager = SerialManager(
            db=db,
            processor=processor,
            ws_manager=ws_manager,
            default_baudrate=cfg.serial_baud_rate,
        )
        serial_manager.set_event_loop(asyncio.get_running_loop())

        app_instance.state.settings = cfg
        app_instance.state.db = db
        app_instance.state.processor = processor
        app_instance.state.ws_manager = ws_manager
        app_instance.state.serial_manager = serial_manager
        app_instance.state.ai_service = AIService(db=db, settings=cfg)
        app_instance.state.report_service = ReportService(db=db)
        app_instance.state.started_at_monotonic = time.monotonic()

        try:
            yield
        finally:
            serial_manager.set_event_loop(None)
            serial_manager.disconnect()
            db.close()

    application = FastAPI(
        title="AirSense AI Backend",
        description="Offline-first real-time environmental monitoring platform API",
        version="2.0.0",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(device.router)
    application.include_router(sessions.router)
    application.include_router(readings.router)
    application.include_router(alerts.router)
    application.include_router(analytics.router)
    application.include_router(ai.router)
    application.include_router(reports.router)
    application.include_router(settings_router.router)

    @application.websocket("/ws/live")
    async def websocket_live_endpoint(websocket: WebSocket) -> None:
        ws_manager: WebSocketManager = websocket.app.state.ws_manager
        serial_manager: SerialManager = websocket.app.state.serial_manager
        await ws_manager.connect(websocket)
        try:
            await websocket.send_json(
                {
                    "type": "device_status",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "data": serial_manager.get_status(),
                }
            )
            while True:
                await websocket.receive_text()
        except WebSocketDisconnect:
            pass
        finally:
            await ws_manager.disconnect(websocket)

    return application


app = create_app()
