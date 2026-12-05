"""FastAPI request dependencies retrieving runtime services from app.state."""

from __future__ import annotations

from fastapi import Request

from app.ai_service import AIService
from app.config import Settings
from app.db.database import DatabaseManager
from app.processing import SensorProcessor
from app.report_service import ReportService
from app.serial_manager import SerialManager
from app.ws_manager import WebSocketManager


def get_app_settings_obj(request: Request) -> Settings:
    return request.app.state.settings


def get_db(request: Request) -> DatabaseManager:
    return request.app.state.db


def get_processor(request: Request) -> SensorProcessor:
    return request.app.state.processor


def get_serial_manager(request: Request) -> SerialManager:
    return request.app.state.serial_manager


def get_ws_manager(request: Request) -> WebSocketManager:
    return request.app.state.ws_manager


def get_ai_service(request: Request) -> AIService:
    return request.app.state.ai_service


def get_report_service(request: Request) -> ReportService:
    return request.app.state.report_service
