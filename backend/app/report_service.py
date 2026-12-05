"""Offline-first PDF and CSV report generation engine for AirSense AI."""

from __future__ import annotations

import csv
import io
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from reportlab.lib import colors  # noqa: E402
from reportlab.lib.pagesizes import A4  # noqa: E402
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet  # noqa: E402
from reportlab.lib.units import mm  # noqa: E402
from reportlab.platypus import (  # noqa: E402
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.db.database import DatabaseManager
from app.stats_utils import compute_metric_stats, compute_pearson_correlation

_RANGE_DELTAS: dict[str, timedelta] = {
    "1h": timedelta(hours=1),
    "6h": timedelta(hours=6),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
}

SCIENTIFIC_DISCLAIMER = (
    "Scientific Accuracy Notice: AirSense AI uses an uncalibrated MQ-135 tin-dioxide "
    "(SnO2) relative gas response sensor (0-1023 ADC). This report does NOT provide "
    "certified ppm, CO2, or PM2.5 measurements; gas indicators reflect relative shifts "
    "against the local clean-air baseline."
)


class ReportNoDataError(RuntimeError):
    """Raised when attempting to export a report with zero SQLite readings."""


def _fmt(val: float | int | None, decimals: int = 2, suffix: str = "") -> str:
    if val is None:
        return "N/A"
    if isinstance(val, int):
        return f"{val}{suffix}"
    return f"{val:.{decimals}f}{suffix}"


class ReportService:
    """Generates live previews, UTF-8-SIG CSV exports, and A4 PDF reports locally."""

    def __init__(self, db: DatabaseManager) -> None:
        self.db = db

    def _load_scope(
        self,
        session_id: int | None = None,
        time_range: Literal["1h", "6h", "24h", "7d", "all"] = "24h",
    ) -> dict[str, Any]:
        since_iso: str | None = None
        baseline_value: float | None = None

        if session_id is not None:
            session = self.db.get_session(session_id)
            if session is None:
                raise ReportNoDataError(f"Session #{session_id} was not found in SQLite.")
            baseline_value = session.get("baseline_value")
            readings = self.db.get_readings_for_analytics(session_id=session_id)
            alerts = self.db.get_recent_alerts_for_scope(session_id=session_id, limit=20)
            window_label = f"session:{session_id}"
        else:
            if time_range != "all":
                since_iso = (
                    datetime.now(timezone.utc) - _RANGE_DELTAS[time_range]
                ).isoformat()
            readings = self.db.get_readings_for_analytics(since_iso=since_iso)
            alerts = self.db.get_recent_alerts_for_scope(since_iso=since_iso, limit=20)
            window_label = f"range:{time_range}"
            for s in self.db.list_sessions(limit=5):
                if s.get("baseline_value") is not None:
                    baseline_value = s["baseline_value"]
                    break

        app_settings = self.db.get_app_settings()
        workspace_name = str(app_settings.get("workspace_name") or "AirSense Station")
        saved_ai = self.db.get_latest_ai_analysis_for_scope(
            session_id=session_id,
            window_label=window_label,
        )

        temps: list[float] = []
        hums: list[float] = []
        mq_raws: list[float] = []
        mq_filtered_vals: list[float] = []
        ratios: list[float] = []
        pair_temp_x: list[float] = []
        pair_temp_y: list[float] = []
        pair_hum_x: list[float] = []
        pair_hum_y: list[float] = []

        trend_points: list[dict[str, Any]] = []
        for r in readings:
            mq_raws.append(float(r["mq_raw"]))
            mq_filtered_vals.append(float(r["mq_filtered"]))
            if r["dht_ok"] and r["temp_raw"] is not None and r["hum_raw"] is not None:
                t_val = float(r["temp_raw"])
                h_val = float(r["hum_raw"])
                temps.append(t_val)
                hums.append(h_val)
                pair_temp_x.append(t_val)
                pair_temp_y.append(float(r["mq_filtered"]))
                pair_hum_x.append(h_val)
                pair_hum_y.append(float(r["mq_filtered"]))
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
            "session_id": session_id,
            "window_label": window_label,
            "workspace_name": workspace_name,
            "baseline_value": baseline_value,
            "readings": readings,
            "readings_count": len(readings),
            "valid_dht_count": len(temps),
            "temperature": compute_metric_stats(temps, include_std=True),
            "humidity": compute_metric_stats(hums, include_std=True),
            "mq_raw": compute_metric_stats(mq_raws, include_std=True),
            "mq_filtered": compute_metric_stats(mq_filtered_vals, include_std=True),
            "baseline_ratio": compute_metric_stats(ratios, include_std=False),
            "correlation": {
                "mq_vs_temp": compute_pearson_correlation(pair_temp_x, pair_temp_y),
                "mq_vs_hum": compute_pearson_correlation(pair_hum_x, pair_hum_y),
            },
            "alerts": alerts,
            "trend_points": trend_points,
            "saved_ai_analysis": saved_ai,
            "disclaimer": SCIENTIFIC_DISCLAIMER,
        }

    def build_report_preview(
        self,
        session_id: int | None = None,
        time_range: Literal["1h", "6h", "24h", "7d", "all"] = "24h",
    ) -> dict[str, Any]:
        """Return structured preview JSON for the frontend Reports page."""
        scope = self._load_scope(session_id=session_id, time_range=time_range)
        return {
            "session_id": scope["session_id"],
            "window_label": scope["window_label"],
            "workspace_name": scope["workspace_name"],
            "baseline_value": scope["baseline_value"],
            "readings_count": scope["readings_count"],
            "valid_dht_count": scope["valid_dht_count"],
            "temperature": scope["temperature"],
            "humidity": scope["humidity"],
            "mq_raw": scope["mq_raw"],
            "mq_filtered": scope["mq_filtered"],
            "baseline_ratio": scope["baseline_ratio"],
            "correlation": scope["correlation"],
            "alerts": scope["alerts"],
            "trend_points": scope["trend_points"],
            "saved_ai_analysis": scope["saved_ai_analysis"],
            "disclaimer": scope["disclaimer"],
        }

    def generate_csv_bytes(
        self,
        session_id: int | None = None,
        time_range: Literal["1h", "6h", "24h", "7d", "all"] = "24h",
    ) -> tuple[bytes, str]:
        """Export real SQLite readings to Excel-friendly UTF-8-SIG CSV bytes."""
        scope = self._load_scope(session_id=session_id, time_range=time_range)
        readings: list[dict[str, Any]] = scope["readings"]
        if not readings:
            raise ReportNoDataError(
                f"No readings available in SQLite for {scope['window_label']}."
            )

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(
            [
                "timestamp",
                "session_id",
                "seq",
                "temp_raw",
                "hum_raw",
                "dht_ok",
                "mq_raw",
                "mq_filtered",
                "baseline_ratio",
                "indicator_status",
                "is_warming_up",
            ]
        )
        for r in readings:
            writer.writerow(
                [
                    r["timestamp"],
                    r["session_id"] if r["session_id"] is not None else "",
                    r["seq"],
                    r["temp_raw"] if r["temp_raw"] is not None else "",
                    r["hum_raw"] if r["hum_raw"] is not None else "",
                    "true" if r["dht_ok"] else "false",
                    r["mq_raw"],
                    r["mq_filtered"],
                    r["baseline_ratio"] if r["baseline_ratio"] is not None else "",
                    r["indicator_status"],
                    "true" if r["is_warming_up"] else "false",
                ]
            )

        stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        scope_slug = scope["window_label"].replace(":", "_")
        filename = f"airsense_{scope_slug}_{stamp}.csv"

        self.db.insert_report_record(
            session_id=session_id,
            window_label=scope["window_label"],
            fmt="csv",
            readings_count=len(readings),
            filename=filename,
        )
        return buf.getvalue().encode("utf-8-sig"), filename

    @staticmethod
    def _render_trend_chart_png(
        readings: list[dict[str, Any]],
        baseline_value: float | None,
    ) -> bytes:
        xs = list(range(len(readings)))
        temps = [
            float(r["temp_raw"]) if (r["dht_ok"] and r["temp_raw"] is not None) else float("nan")
            for r in readings
        ]
        hums = [
            float(r["hum_raw"]) if (r["dht_ok"] and r["hum_raw"] is not None) else float("nan")
            for r in readings
        ]
        mq_raws = [float(r["mq_raw"]) for r in readings]
        mq_filtered = [float(r["mq_filtered"]) for r in readings]

        fig, (ax_env, ax_mq) = plt.subplots(2, 1, figsize=(7.2, 4.4), sharex=True)
        try:
            ax_env.plot(xs, temps, color="#16A34A", linewidth=1.6, label="Temp (C)")
            ax_env.set_ylabel("Temp (C)", color="#16A34A", fontsize=8)
            ax_env.tick_params(axis="y", labelcolor="#16A34A", labelsize=8)
            ax_env.grid(True, linestyle="--", alpha=0.35)

            ax_hum = ax_env.twinx()
            ax_hum.plot(xs, hums, color="#0EA5E9", linewidth=1.6, label="Humidity (%)")
            ax_hum.set_ylabel("Humidity (%)", color="#0EA5E9", fontsize=8)
            ax_hum.tick_params(axis="y", labelcolor="#0EA5E9", labelsize=8)
            ax_env.set_title("Temperature & Humidity Trend", fontsize=9, fontweight="bold")

            ax_mq.plot(
                xs,
                mq_raws,
                color="#F59E0B",
                linewidth=1.1,
                linestyle="--",
                label="MQ-135 Raw",
            )
            ax_mq.plot(
                xs,
                mq_filtered,
                color="#EA580C",
                linewidth=1.8,
                label="MQ-135 Filtered",
            )
            if baseline_value is not None:
                ax_mq.axhline(
                    y=baseline_value,
                    color="#10B981",
                    linestyle=":",
                    linewidth=1.5,
                    label=f"Baseline ({baseline_value:.1f})",
                )
            ax_mq.set_ylabel("ADC (0-1023)", fontsize=8)
            ax_mq.set_xlabel("Sample Index", fontsize=8)
            ax_mq.tick_params(labelsize=8)
            ax_mq.grid(True, linestyle="--", alpha=0.35)
            ax_mq.legend(loc="upper right", fontsize=7)
            ax_mq.set_title("MQ-135 Relative Gas Response", fontsize=9, fontweight="bold")

            fig.tight_layout()
            out_buf = io.BytesIO()
            fig.savefig(out_buf, format="png", dpi=160)
            return out_buf.getvalue()
        finally:
            plt.close(fig)

    def generate_pdf_bytes(
        self,
        session_id: int | None = None,
        time_range: Literal["1h", "6h", "24h", "7d", "all"] = "24h",
    ) -> tuple[bytes, str]:
        """Generate an engineering-grade A4 PDF report with embedded Matplotlib chart."""
        scope = self._load_scope(session_id=session_id, time_range=time_range)
        readings: list[dict[str, Any]] = scope["readings"]
        if not readings:
            raise ReportNoDataError(
                f"No readings available in SQLite for {scope['window_label']}."
            )

        chart_png = self._render_trend_chart_png(readings, scope["baseline_value"])

        pdf_buf = io.BytesIO()
        doc = SimpleDocTemplate(
            pdf_buf,
            pagesize=A4,
            leftMargin=16 * mm,
            rightMargin=16 * mm,
            topMargin=16 * mm,
            bottomMargin=16 * mm,
        )

        styles = getSampleStyleSheet()
        title_style = ParagraphStyle(
            "AirSenseTitle",
            parent=styles["Heading1"],
            fontSize=16,
            textColor=colors.HexColor("#0B1F24"),
            spaceAfter=4,
        )
        section_style = ParagraphStyle(
            "AirSenseSection",
            parent=styles["Heading2"],
            fontSize=11,
            textColor=colors.HexColor("#102B31"),
            spaceBefore=10,
            spaceAfter=4,
        )
        body_style = ParagraphStyle(
            "AirSenseBody",
            parent=styles["Normal"],
            fontSize=9,
            leading=13,
            textColor=colors.HexColor("#1E293B"),
        )
        disclaimer_style = ParagraphStyle(
            "AirSenseDisclaimer",
            parent=styles["Normal"],
            fontSize=8.5,
            leading=12,
            textColor=colors.HexColor("#0F172A"),
        )

        generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
        elements: list[Any] = [
            Paragraph("AirSense AI — Environmental Monitoring Report", title_style),
            Paragraph(
                f"<b>Station:</b> {scope['workspace_name']} &nbsp;|&nbsp; "
                f"<b>Scope:</b> {scope['window_label']} &nbsp;|&nbsp; "
                f"<b>Readings:</b> {scope['readings_count']} &nbsp;|&nbsp; "
                f"<b>Generated:</b> {generated_at}",
                body_style,
            ),
            Spacer(1, 6),
        ]

        # Scientific Accuracy Disclaimer Box
        disclaimer_table = Table([[Paragraph(SCIENTIFIC_DISCLAIMER, disclaimer_style)]], colWidths=[178 * mm])
        disclaimer_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#EDF4F8")),
                    ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#94A3B8")),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ("LEFTPADDING", (0, 0), (-1, -1), 8),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ]
            )
        )
        elements.extend([disclaimer_table, Spacer(1, 8)])

        # Environmental Statistics Summary Table
        elements.append(Paragraph("Environmental Statistics Summary", section_style))
        corr_t = scope["correlation"]["mq_vs_temp"]
        corr_h = scope["correlation"]["mq_vs_hum"]
        stats_rows = [
            ["Metric", "Min", "Avg", "Max", "Std Dev"],
            [
                "Temperature (C)",
                _fmt(scope["temperature"]["min"], 1),
                _fmt(scope["temperature"]["avg"], 1),
                _fmt(scope["temperature"]["max"], 1),
                _fmt(scope["temperature"]["std"], 2),
            ],
            [
                "Humidity (%)",
                _fmt(scope["humidity"]["min"], 1),
                _fmt(scope["humidity"]["avg"], 1),
                _fmt(scope["humidity"]["max"], 1),
                _fmt(scope["humidity"]["std"], 2),
            ],
            [
                "MQ-135 Raw (ADC)",
                _fmt(scope["mq_raw"]["min"], 0),
                _fmt(scope["mq_raw"]["avg"], 1),
                _fmt(scope["mq_raw"]["max"], 0),
                _fmt(scope["mq_raw"]["std"], 2),
            ],
            [
                "MQ-135 Filtered (ADC)",
                _fmt(scope["mq_filtered"]["min"], 1),
                _fmt(scope["mq_filtered"]["avg"], 1),
                _fmt(scope["mq_filtered"]["max"], 1),
                _fmt(scope["mq_filtered"]["std"], 2),
            ],
            [
                "Baseline Ratio",
                _fmt(scope["baseline_ratio"]["min"], 3, "x"),
                _fmt(scope["baseline_ratio"]["avg"], 3, "x"),
                _fmt(scope["baseline_ratio"]["max"], 3, "x"),
                "N/A",
            ],
            [
                "Pearson r (MQ vs Temp)",
                _fmt(corr_t["r"], 4),
                corr_t["strength"],
                f"{corr_t['samples']} samples",
                "N/A",
            ],
            [
                "Pearson r (MQ vs Humidity)",
                _fmt(corr_h["r"], 4),
                corr_h["strength"],
                f"{corr_h['samples']} samples",
                "N/A",
            ],
        ]
        stats_table = Table(stats_rows, colWidths=[56 * mm, 30 * mm, 30 * mm, 32 * mm, 30 * mm])
        stats_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#102B31")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        elements.extend([stats_table, Spacer(1, 8)])

        # Embedded Matplotlib Chart
        elements.append(Paragraph("Environmental & MQ-135 Trend Chart", section_style))
        elements.append(Image(io.BytesIO(chart_png), width=174 * mm, height=106 * mm))
        elements.append(Spacer(1, 8))

        # Recorded Alerts Table
        elements.append(Paragraph("Recorded Alerts", section_style))
        alerts: list[dict[str, Any]] = scope["alerts"]
        if not alerts:
            elements.append(Paragraph("No alerts recorded in this scope.", body_style))
        else:
            alert_rows = [["Timestamp", "Severity", "Type", "Message"]]
            for a in alerts[:20]:
                alert_rows.append(
                    [
                        a["timestamp"][:19],
                        a["severity"],
                        a["alert_type"],
                        Paragraph(a["message"], body_style),
                    ]
                )
            alert_table = Table(alert_rows, colWidths=[38 * mm, 22 * mm, 30 * mm, 88 * mm])
            alert_table.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#102B31")),
                        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                        ("FONTSIZE", (0, 0), (-1, -1), 8),
                        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ]
                )
            )
            elements.append(alert_table)

        elements.append(Spacer(1, 8))

        # Saved Gemini AI Insights section
        elements.append(Paragraph("Saved Cloud AI Insights", section_style))
        saved_ai = scope["saved_ai_analysis"]
        if saved_ai is None:
            elements.append(
                Paragraph("No Cloud AI analysis recorded for this scope.", body_style)
            )
        else:
            out = saved_ai["output"]
            elements.append(
                Paragraph(
                    f"<b>Model:</b> {saved_ai['model']} ({saved_ai['created_at']})<br/>"
                    f"<b>Summary:</b> {out.get('summary', '')}<br/>"
                    f"<b>Trend:</b> {out.get('trend_interpretation', '')}<br/>"
                    f"<b>Confidence &amp; Limits:</b> {out.get('confidence_and_limits', '')}",
                    body_style,
                )
            )

        doc.build(elements)

        stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        scope_slug = scope["window_label"].replace(":", "_")
        filename = f"airsense_{scope_slug}_{stamp}.pdf"

        self.db.insert_report_record(
            session_id=session_id,
            window_label=scope["window_label"],
            fmt="pdf",
            readings_count=len(readings),
            filename=filename,
        )
        return pdf_buf.getvalue(), filename
