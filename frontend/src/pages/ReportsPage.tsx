import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  BrainCircuit,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  ShieldCheck,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiClient } from "../api/client";
import { useI18n } from "../i18n/I18nContext";
import type {
  AnalyticsRange,
  ReportHistoryRecord,
  ReportPreview,
  SessionItem,
} from "../types/telemetry";

const RANGES: AnalyticsRange[] = ["1h", "6h", "24h", "7d", "all"];

function fmt(val: number | null | undefined, decimals = 1, suffix = ""): string {
  if (val === null || val === undefined) {
    return "—";
  }
  return `${val.toFixed(decimals)}${suffix}`;
}

export function ReportsPage() {
  const { t } = useI18n();

  const [scopeMode, setScopeMode] = useState<"range" | "session">("range");
  const [range, setRange] = useState<AnalyticsRange>("24h");
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);

  const [preview, setPreview] = useState<ReportPreview | null>(null);
  const [history, setHistory] = useState<ReportHistoryRecord[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [exportingFormat, setExportingFormat] = useState<"pdf" | "csv" | null>(
    null
  );
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const scopeOptions = useMemo(
    () =>
      scopeMode === "session" && selectedSessionId !== null
        ? { sessionId: selectedSessionId }
        : { range },
    [scopeMode, selectedSessionId, range]
  );

  const refreshHistory = useCallback(async () => {
    try {
      const res = await apiClient.getReportHistory(50, 0);
      setHistory(res.reports);
    } catch {
      setHistory([]);
    }
  }, []);

  useEffect(() => {
    apiClient
      .getSessions(100, 0)
      .then((res) => setSessions(res.sessions))
      .catch(() => setSessions([]));
    void refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    let active = true;
    setLoadingPreview(true);
    apiClient
      .getReportPreview(scopeOptions)
      .then((res) => {
        if (active) {
          setPreview(res);
        }
      })
      .catch(() => {
        if (active) {
          setPreview(null);
        }
      })
      .finally(() => {
        if (active) {
          setLoadingPreview(false);
        }
      });
    return () => {
      active = false;
    };
  }, [scopeOptions]);

  const handleExport = async (format: "pdf" | "csv") => {
    setExportingFormat(format);
    setFeedback(null);
    try {
      const filename = await apiClient.downloadReportExport(format, scopeOptions);
      setFeedback({
        type: "success",
        text: `${t.reportsPage.exportSuccess} ${filename}`,
      });
      await refreshHistory();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Export failed",
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const hasData = Boolean(preview && preview.readings_count > 0);
  const trendData = useMemo(
    () =>
      (preview?.trend_points ?? []).map((p) => ({
        time: new Date(p.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        temp: p.temp_raw,
        hum: p.hum_raw,
        mq: p.mq_filtered,
      })),
    [preview]
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#102A31]">
          {t.reportsPage.title}
        </h1>
        <p className="text-xs font-medium text-slate-500">
          {t.reportsPage.subtitle}
        </p>
      </div>

      {/* Report Scope & Export Bar */}
      <section className="eco-card rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScopeMode("range")}
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                scopeMode === "range"
                  ? "bg-[#102B31] text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {t.analytics.scopeWindow}
            </button>
            <button
              type="button"
              onClick={() => {
                setScopeMode("session");
                if (selectedSessionId === null && sessions.length > 0) {
                  setSelectedSessionId(sessions[0].id);
                }
              }}
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                scopeMode === "session"
                  ? "bg-[#102B31] text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {t.analytics.scopeSession}
            </button>

            {scopeMode === "range" ? (
              <div className="flex items-center gap-1 rounded-full bg-slate-100 p-1">
                {RANGES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRange(r)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      range === r ? "bg-[#102B31] text-white" : "text-slate-600"
                    }`}
                  >
                    {r === "all" ? t.analytics.rangeAll : r}
                  </button>
                ))}
              </div>
            ) : (
              <select
                value={selectedSessionId ?? ""}
                onChange={(e) =>
                  setSelectedSessionId(
                    e.target.value ? Number(e.target.value) : null
                  )
                }
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#102A31]"
              >
                <option value="">{t.analytics.selectSessionPlaceholder}</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    #{s.id} — {new Date(s.started_at).toLocaleString()} (
                    {s.readings_count})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={!hasData || exportingFormat !== null}
              onClick={() => void handleExport("pdf")}
              className="eco-tactile-btn inline-flex items-center gap-2 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              <span>
                {exportingFormat === "pdf"
                  ? t.reportsPage.exporting
                  : t.reportsPage.exportPdf}
              </span>
            </button>

            <button
              type="button"
              disabled={!hasData || exportingFormat !== null}
              onClick={() => void handleExport("csv")}
              className="eco-tactile-btn inline-flex items-center gap-2 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>
                {exportingFormat === "csv"
                  ? t.reportsPage.exporting
                  : t.reportsPage.exportCsv}
              </span>
            </button>
          </div>
        </div>

        {!hasData && !loadingPreview && (
          <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs font-semibold text-amber-900">
            {t.reportsPage.noDataNotice}
          </div>
        )}

        {feedback && (
          <div
            className={`mt-3 flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-bold ${
              feedback.type === "success"
                ? "border-emerald-200 bg-emerald-50/90 text-emerald-800"
                : "border-rose-200 bg-rose-50/90 text-rose-800"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </section>

      {/* Live Report Preview */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Environmental Summary & Statistics */}
        <section className="eco-card rounded-3xl p-5 lg:col-span-6">
          <h2 className="text-sm font-bold text-[#102A31]">
            {t.reportsPage.summaryTitle}
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-start font-semibold">{t.reportsPage.metricCol}</th>
                  <th className="py-2 text-start font-semibold">{t.analytics.statMin}</th>
                  <th className="py-2 text-start font-semibold">{t.analytics.statAvg}</th>
                  <th className="py-2 text-start font-semibold">{t.analytics.statMax}</th>
                  <th className="py-2 text-start font-semibold">{t.analytics.statStd}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-semibold text-[#102A31]">
                <tr>
                  <td className="py-2 text-emerald-700">{t.analytics.tempCardTitle}</td>
                  <td className="py-2">{fmt(preview?.temperature.min)}</td>
                  <td className="py-2">{fmt(preview?.temperature.avg)}</td>
                  <td className="py-2">{fmt(preview?.temperature.max)}</td>
                  <td className="py-2">{fmt(preview?.temperature.std, 2)}</td>
                </tr>
                <tr>
                  <td className="py-2 text-sky-700">{t.analytics.humCardTitle}</td>
                  <td className="py-2">{fmt(preview?.humidity.min)}</td>
                  <td className="py-2">{fmt(preview?.humidity.avg)}</td>
                  <td className="py-2">{fmt(preview?.humidity.max)}</td>
                  <td className="py-2">{fmt(preview?.humidity.std, 2)}</td>
                </tr>
                <tr>
                  <td className="py-2 text-amber-700">{t.live.readoutMqRaw}</td>
                  <td className="py-2">{fmt(preview?.mq_raw.min, 0)}</td>
                  <td className="py-2">{fmt(preview?.mq_raw.avg, 1)}</td>
                  <td className="py-2">{fmt(preview?.mq_raw.max, 0)}</td>
                  <td className="py-2">{fmt(preview?.mq_raw.std, 2)}</td>
                </tr>
                <tr>
                  <td className="py-2 text-orange-600">{t.live.readoutMqFiltered}</td>
                  <td className="py-2">{fmt(preview?.mq_filtered.min, 1)}</td>
                  <td className="py-2">{fmt(preview?.mq_filtered.avg, 1)}</td>
                  <td className="py-2">{fmt(preview?.mq_filtered.max, 1)}</td>
                  <td className="py-2">{fmt(preview?.mq_filtered.std, 2)}</td>
                </tr>
                <tr>
                  <td className="py-2">{t.live.readoutRatio}</td>
                  <td dir="ltr" className="py-2">{fmt(preview?.baseline_ratio.min, 3, "x")}</td>
                  <td dir="ltr" className="py-2">{fmt(preview?.baseline_ratio.avg, 3, "x")}</td>
                  <td dir="ltr" className="py-2">{fmt(preview?.baseline_ratio.max, 3, "x")}</td>
                  <td className="py-2">—</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl border border-slate-200/70 bg-white/80 p-2.5">
              <div className="text-[11px] font-semibold text-slate-500">
                {t.analytics.mqVsTemp}
              </div>
              <div dir="ltr" className="mt-0.5 font-extrabold text-[#102A31]">
                {preview?.correlation.mq_vs_temp.r !== null &&
                preview?.correlation.mq_vs_temp.r !== undefined
                  ? `r = ${preview.correlation.mq_vs_temp.r.toFixed(3)}`
                  : t.analytics.insufficientData}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-white/80 p-2.5">
              <div className="text-[11px] font-semibold text-slate-500">
                {t.analytics.mqVsHum}
              </div>
              <div dir="ltr" className="mt-0.5 font-extrabold text-[#102A31]">
                {preview?.correlation.mq_vs_hum.r !== null &&
                preview?.correlation.mq_vs_hum.r !== undefined
                  ? `r = ${preview.correlation.mq_vs_hum.r.toFixed(3)}`
                  : t.analytics.insufficientData}
              </div>
            </div>
          </div>
        </section>

        {/* Dual Y-Axis Trend Preview */}
        <section className="eco-card rounded-3xl p-5 lg:col-span-6">
          <div className="mb-3 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#102A31]" />
            <h2 className="text-sm font-bold text-[#102A31]">
              {t.reportsPage.trendTitle}
            </h2>
          </div>

          <div className="h-60 w-full">
            {trendData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                {loadingPreview ? "..." : t.analytics.emptyScope}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#64748B" }} minTickGap={24} />
                  <YAxis yAxisId="left" domain={[0, 100]} tick={{ fontSize: 10, fill: "#64748B" }} width={34} />
                  <YAxis yAxisId="right" orientation="right" domain={["auto", "auto"]} tick={{ fontSize: 10, fill: "#EA580C" }} width={40} />
                  <Tooltip />
                  <Line yAxisId="left" type="monotone" dataKey="temp" stroke="#16A34A" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                  <Line yAxisId="left" type="monotone" dataKey="hum" stroke="#0EA5E9" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                  <Line yAxisId="right" type="monotone" dataKey="mq" stroke="#EA580C" strokeWidth={2.2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      {/* Alerts Preview & Saved AI Insights */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="eco-card rounded-3xl p-5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <h2 className="text-sm font-bold text-[#102A31]">
              {t.reportsPage.alertsTitle}
            </h2>
          </div>

          {!preview || preview.alerts.length === 0 ? (
            <div className="mt-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 py-6 text-center text-xs font-medium text-slate-500">
              {t.reportsPage.noAlerts}
            </div>
          ) : (
            <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">
              {preview.alerts.map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl border border-slate-200/80 bg-white/80 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold uppercase text-amber-700">
                      {a.severity}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {new Date(a.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 font-medium text-slate-700">{a.message}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="eco-card rounded-3xl p-5">
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-[#102A31]">
              {t.reportsPage.aiTitle}
            </h2>
          </div>

          {preview?.saved_ai_analysis ? (
            <div className="mt-3 space-y-2 text-xs text-slate-700">
              <div className="text-[11px] font-bold text-indigo-700">
                {preview.saved_ai_analysis.model} —{" "}
                {new Date(preview.saved_ai_analysis.created_at).toLocaleString()}
              </div>
              <p className="leading-relaxed">
                {preview.saved_ai_analysis.output.summary}
              </p>
              <p className="text-[11px] text-slate-500">
                {preview.saved_ai_analysis.output.confidence_and_limits}
              </p>
            </div>
          ) : (
            <div className="mt-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 py-6 text-center text-xs font-medium text-slate-500">
              {t.reportsPage.noAiSaved}
            </div>
          )}

          <div className="mt-4 flex items-start gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-3 text-[11px] font-medium text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{preview?.disclaimer}</span>
          </div>
        </section>
      </div>

      {/* Export History Table */}
      <section className="eco-card rounded-3xl p-5">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-[#102A31]" />
          <h2 className="text-sm font-bold text-[#102A31]">
            {t.reportsPage.historyTitle}
          </h2>
        </div>

        <div className="mt-3 overflow-x-auto">
          {history.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 py-6 text-center text-xs font-medium text-slate-500">
              {t.reportsPage.historyEmpty}
            </div>
          ) : (
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pe-3 text-start font-semibold">{t.reportsPage.colDate}</th>
                  <th className="py-2 pe-3 text-start font-semibold">{t.reportsPage.colFilename}</th>
                  <th className="py-2 pe-3 text-start font-semibold">{t.reportsPage.colFormat}</th>
                  <th className="py-2 pe-3 text-start font-semibold">{t.reportsPage.colScope}</th>
                  <th className="py-2 text-start font-semibold">{t.reportsPage.colReadingsCount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[#102A31]">
                {history.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 pe-3 whitespace-nowrap font-medium">
                      {new Date(item.created_at).toLocaleString()}
                    </td>
                    <td dir="ltr" className="py-2 pe-3 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <Download className="h-3.5 w-3.5 text-slate-400" />
                        {item.filename}
                      </span>
                    </td>
                    <td className="py-2 pe-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          item.format === "pdf"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-sky-100 text-sky-700"
                        }`}
                      >
                        {item.format}
                      </span>
                    </td>
                    <td dir="ltr" className="py-2 pe-3 font-medium text-slate-600">
                      {item.window_label}
                    </td>
                    <td className="py-2 font-bold">{item.readings_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
