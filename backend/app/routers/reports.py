"""Offline-first report preview, CSV/PDF export, and export history endpoints."""

from __future__ import annotations

import io
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import JSONResponse, StreamingResponse

from app.db.database import DatabaseManager
from app.dependencies import get_db, get_report_service
from app.report_service import ReportNoDataError, ReportService

router = APIRouter(prefix="/api/reports", tags=["reports"])


@router.get("/preview")
async def preview_report(
    session_id: int | None = Query(default=None),
    time_range: Literal["1h", "6h", "24h", "7d", "all"] = Query(
        default="24h", alias="range"
    ),
    report_service: ReportService = Depends(get_report_service),
) -> dict[str, Any]:
    """Return real SQLite summary statistics, trend points, alerts, and saved AI note."""
    try:
        return report_service.build_report_preview(
            session_id=session_id,
            time_range=time_range,
        )
    except ReportNoDataError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.get("/export/csv")
async def export_csv_report(
    session_id: int | None = Query(default=None),
    time_range: Literal["1h", "6h", "24h", "7d", "all"] = Query(
        default="24h", alias="range"
    ),
    report_service: ReportService = Depends(get_report_service),
):
    """Export real telemetry readings as UTF-8-SIG CSV or return 400 NO_DATA."""
    try:
        csv_bytes, filename = report_service.generate_csv_bytes(
            session_id=session_id,
            time_range=time_range,
        )
    except ReportNoDataError as exc:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"error_code": "NO_DATA", "detail": str(exc)},
        )

    return StreamingResponse(
        io.BytesIO(csv_bytes),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/pdf")
async def export_pdf_report(
    session_id: int | None = Query(default=None),
    time_range: Literal["1h", "6h", "24h", "7d", "all"] = Query(
        default="24h", alias="range"
    ),
    report_service: ReportService = Depends(get_report_service),
):
    """Export A4 PDF report with embedded Matplotlib chart or return 400 NO_DATA."""
    try:
        pdf_bytes, filename = report_service.generate_pdf_bytes(
            session_id=session_id,
            time_range=time_range,
        )
    except ReportNoDataError as exc:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"error_code": "NO_DATA", "detail": str(exc)},
        )

    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/history")
async def get_reports_history(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """List past exported report records newest first."""
    return {"reports": db.list_reports(limit=limit, offset=offset)}
