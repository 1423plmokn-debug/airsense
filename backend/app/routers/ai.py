"""Cloud AI (Google Gemini) endpoints and offline SQLite analysis/chat archive."""

from __future__ import annotations

import asyncio
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from app.ai_service import AIService
from app.db.database import DatabaseManager
from app.dependencies import get_ai_service, get_db

router = APIRouter(prefix="/api/ai", tags=["ai"])


class AnalyzeRequest(BaseModel):
    """Request payload for running a grounded Gemini environmental analysis."""

    session_id: int | None = None
    range: Literal["1h", "6h", "24h", "7d", "all"] = "24h"
    language: Literal["en", "ar"] = "en"


class ChatRequest(BaseModel):
    """Request payload for grounded AI Assistant conversation turns."""

    message: str = Field(min_length=1, max_length=2000)
    session_id: int | None = None
    range: Literal["1h", "6h", "24h", "7d", "all"] = "24h"
    language: Literal["en", "ar"] = "en"


@router.get("/status")
async def get_ai_status(
    ai_service: AIService = Depends(get_ai_service),
) -> dict[str, Any]:
    """Return key configuration status, model name, and local daily quota usage."""
    return ai_service.get_status()


@router.post("/test-connection")
async def test_ai_connection(
    ai_service: AIService = Depends(get_ai_service),
) -> dict[str, Any]:
    """Run a lightweight live connectivity/authentication test against Gemini."""
    return await asyncio.to_thread(ai_service.test_connection)


@router.post("/analyze")
async def analyze_environment(
    payload: AnalyzeRequest,
    ai_service: AIService = Depends(get_ai_service),
) -> dict[str, Any]:
    """Run structured Gemini analysis grounded strictly on SQLite summary data."""
    return await asyncio.to_thread(
        ai_service.analyze_environment,
        session_id=payload.session_id,
        time_range=payload.range,
        language=payload.language,
    )


@router.get("/analyses")
async def list_saved_analyses(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """List persisted AI analyses from SQLite newest first (100% offline-capable)."""
    return {"analyses": db.list_ai_analyses(limit=limit, offset=offset)}


@router.get("/analyses/latest")
async def get_latest_analysis(
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Return the most recent saved AI analysis, or null if none exist."""
    return {"analysis": db.get_latest_ai_analysis()}


@router.post("/chat")
async def chat_with_assistant(
    payload: ChatRequest,
    ai_service: AIService = Depends(get_ai_service),
) -> dict[str, Any]:
    """Ask a question grounded on real SQLite telemetry and persist the turn."""
    return await asyncio.to_thread(
        ai_service.chat_with_data,
        message=payload.message,
        session_id=payload.session_id,
        time_range=payload.range,
        language=payload.language,
    )


@router.get("/chat/history")
async def get_chat_history(
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Return saved AI Assistant chat history from SQLite (100% offline-capable)."""
    return {"messages": db.list_chat_messages(limit=limit, offset=offset)}


@router.delete("/chat/history")
async def clear_chat_history(
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Clear all saved AI Assistant chat turns from SQLite."""
    deleted = db.clear_chat_history()
    return {"deleted_count": deleted}
