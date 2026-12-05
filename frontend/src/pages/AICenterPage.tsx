import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Play,
  ShieldAlert,
  Thermometer,
  Wifi,
} from "lucide-react";
import { apiClient } from "../api/client";
import { useI18n } from "../i18n/I18nContext";
import type {
  AiAnalysisRecord,
  AiErrorPayload,
  AiStatusResponse,
  AiTestConnectionResponse,
  AnalyticsRange,
  SessionItem,
} from "../types/telemetry";

const RANGES: AnalyticsRange[] = ["1h", "6h", "24h", "7d", "all"];

export function AICenterPage() {
  const { t, lang } = useI18n();

  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [analyses, setAnalyses] = useState<AiAnalysisRecord[]>([]);
  const [selectedAnalysis, setSelectedAnalysis] =
    useState<AiAnalysisRecord | null>(null);

  const [scopeMode, setScopeMode] = useState<"range" | "session">("range");
  const [range, setRange] = useState<AnalyticsRange>("24h");
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);

  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<AiTestConnectionResponse | null>(
    null
  );

  const [runningAnalysis, setRunningAnalysis] = useState(false);
  const [analysisError, setAnalysisError] = useState<AiErrorPayload | null>(null);
  const [showInputJson, setShowInputJson] = useState(false);

  const loadData = useCallback(async () => {
    const [statusRes, analysesRes, sessionsRes] = await Promise.allSettled([
      apiClient.getAiStatus(),
      apiClient.getAiAnalyses(50, 0),
      apiClient.getSessions(50, 0),
    ]);

    if (statusRes.status === "fulfilled") {
      setAiStatus(statusRes.value);
    }
    if (analysesRes.status === "fulfilled") {
      const list = analysesRes.value.analyses;
      setAnalyses(list);
      setSelectedAnalysis((prev) => prev ?? list[0] ?? null);
    }
    if (sessionsRes.status === "fulfilled") {
      setSessions(sessionsRes.value.sessions);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnResult(null);
    try {
      const res = await apiClient.testAiConnection();
      setConnResult(res);
    } catch (err) {
      setConnResult({
        ok: false,
        error_code: "API_ERROR",
        error_detail: err instanceof Error ? err.message : "Request failed",
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleRunAnalysis = async () => {
    setRunningAnalysis(true);
    setAnalysisError(null);
    try {
      const res = await apiClient.runAiAnalysis(
        scopeMode === "session" && selectedSessionId !== null
          ? { session_id: selectedSessionId, language: lang }
          : { range, language: lang }
      );
      if (!res.ok) {
        setAnalysisError(res);
      } else {
        setSelectedAnalysis(res.analysis);
        setAnalyses((prev) => [
          res.analysis,
          ...prev.filter((a) => a.id !== res.analysis.id),
        ]);
        const refreshedStatus = await apiClient.getAiStatus();
        setAiStatus(refreshedStatus);
      }
    } catch (err) {
      setAnalysisError({
        ok: false,
        error_code: "API_ERROR",
        error_detail: err instanceof Error ? err.message : "Request failed",
      });
    } finally {
      setRunningAnalysis(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#102A31]">
          {t.aiCenter.title}
        </h1>
        <p className="text-xs font-medium text-slate-500">
          {t.aiCenter.subtitle}
        </p>
      </div>

      {/* Top Status & Quota Bar */}
      <section className="eco-card rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
                <BrainCircuit className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-slate-500">
                  {t.settingsPage.apiKeyStatus}
                </div>
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    aiStatus?.key_configured
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-rose-100 text-rose-700"
                  }`}
                >
                  {aiStatus?.key_configured
                    ? t.aiCenter.keyConfigured
                    : t.aiCenter.keyNotConfigured}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2">
              <div className="text-[10px] font-semibold text-slate-400">
                {t.aiCenter.modelLabel}
              </div>
              <div dir="ltr" className="font-extrabold text-[#102A31]">
                {aiStatus?.model ?? "gemini-3.5-flash-lite"}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2">
              <div className="text-[10px] font-semibold text-slate-400">
                {t.aiCenter.dailyQuota}
              </div>
              <div dir="ltr" className="font-extrabold text-[#102A31]">
                {aiStatus ? `${aiStatus.daily_used} / ${aiStatus.daily_limit}` : "0 / 50"}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2">
              <div className="text-[10px] font-semibold text-slate-400">
                {t.aiCenter.savedCount}
              </div>
              <div className="font-extrabold text-[#102A31]">
                {aiStatus?.saved_analyses_count ?? analyses.length}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={testingConn}
            onClick={() => void handleTestConnection()}
            className="eco-tactile-btn inline-flex items-center gap-2 rounded-2xl bg-[#102B31] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60"
          >
            <Wifi className="h-4 w-4 text-emerald-300" />
            <span>
              {testingConn
                ? t.aiCenter.testingConnection
                : t.aiCenter.testConnection}
            </span>
          </button>
        </div>

        {connResult && (
          <div
            className={`mt-4 flex items-start gap-2.5 rounded-2xl border p-3 text-xs font-semibold ${
              connResult.ok
                ? "border-emerald-200 bg-emerald-50/90 text-emerald-800"
                : "border-rose-200 bg-rose-50/90 text-rose-800"
            }`}
          >
            {connResult.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            )}
            <div>
              {connResult.ok ? (
                <span>
                  {t.aiCenter.connectionSuccess} ({connResult.model})
                </span>
              ) : (
                <div>
                  <span dir="ltr" className="font-extrabold">
                    [{connResult.error_code}]{" "}
                  </span>
                  <span>{connResult.error_detail}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Run New Analysis Card */}
      <section className="eco-card rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-sm font-bold text-[#102A31]">
              {t.aiCenter.runCardTitle}
            </h2>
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
                        range === r
                          ? "bg-[#102B31] text-white"
                          : "text-slate-600"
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
          </div>

          <button
            type="button"
            disabled={runningAnalysis}
            onClick={() => void handleRunAnalysis()}
            className="eco-tactile-btn inline-flex items-center gap-2 rounded-2xl bg-gradient-to-br from-indigo-500 to-teal-600 px-5 py-3 text-xs font-bold text-white disabled:opacity-60"
          >
            <Play className="h-4 w-4" />
            <span>
              {runningAnalysis
                ? t.aiCenter.runningButton
                : t.aiCenter.runButton}
            </span>
          </button>
        </div>

        {/* Explicit Error Banner (zero fake text) */}
        {analysisError && (
          <div className="mt-4 rounded-2xl border border-rose-300 bg-rose-50/95 p-4 text-xs text-rose-900">
            <div className="flex items-center gap-2 font-extrabold text-rose-700">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                {t.aiCenter.errorBannerTitle} —{" "}
                <span dir="ltr">[{analysisError.error_code}]</span>
              </span>
            </div>
            <p className="mt-1.5 font-medium text-rose-800">
              {analysisError.error_detail}
            </p>
          </div>
        )}
      </section>

      {/* Structured Analysis Results Grid */}
      {selectedAnalysis ? (
        <section className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div className="eco-card rounded-3xl p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-700">
                <Activity className="h-4 w-4" />
                <span>{t.aiCenter.summaryCard}</span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-700">
                {selectedAnalysis.output.summary}
              </p>
            </div>

            <div className="eco-card rounded-3xl p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-700">
                <BrainCircuit className="h-4 w-4" />
                <span>{t.aiCenter.trendCard}</span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-700">
                {selectedAnalysis.output.trend_interpretation}
              </p>
            </div>

            <div className="eco-card rounded-3xl p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-700">
                <AlertTriangle className="h-4 w-4" />
                <span>{t.aiCenter.anomalyCard}</span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-700">
                {selectedAnalysis.output.anomaly_explanation}
              </p>
            </div>

            <div className="eco-card rounded-3xl p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-teal-700">
                <Thermometer className="h-4 w-4" />
                <span>{t.aiCenter.tempHumCard}</span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-700">
                {selectedAnalysis.output.temp_humidity_context}
              </p>
            </div>

            <div className="eco-card rounded-3xl p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-700">
                <ShieldAlert className="h-4 w-4" />
                <span>{t.aiCenter.confidenceCard}</span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-700">
                {selectedAnalysis.output.confidence_and_limits}
              </p>
            </div>

            <div className="eco-card rounded-3xl p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#102A31]">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>{t.aiCenter.checksCard}</span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700">
                {selectedAnalysis.output.recommended_checks.map((chk, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <span>{chk}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Expandable SQLite Input Summary JSON */}
          <div className="eco-card rounded-2xl p-4">
            <button
              type="button"
              onClick={() => setShowInputJson((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-bold text-[#102A31]"
            >
              <span>
                {t.aiCenter.inputContextToggle} ({selectedAnalysis.window_label} —{" "}
                {new Date(selectedAnalysis.created_at).toLocaleString()})
              </span>
              {showInputJson ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
            {showInputJson && (
              <pre
                dir="ltr"
                className="mt-3 max-h-64 overflow-auto rounded-xl bg-slate-900 p-3 text-[11px] text-emerald-200"
              >
                {JSON.stringify(selectedAnalysis.input_summary, null, 2)}
              </pre>
            )}
          </div>
        </section>
      ) : (
        <div className="eco-card rounded-3xl p-8 text-center text-xs font-semibold text-slate-500">
          {t.aiCenter.noSelection}
        </div>
      )}

      {/* Saved Analyses Archive (Offline-Readable) */}
      <section className="eco-card rounded-3xl p-5">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-[#102A31]" />
          <h2 className="text-sm font-bold text-[#102A31]">
            {t.aiCenter.archiveTitle}
          </h2>
        </div>

        {analyses.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 py-6 text-center text-xs font-medium text-slate-500">
            {t.aiCenter.archiveEmpty}
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            {analyses.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedAnalysis(item)}
                className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-start text-xs transition ${
                  selectedAnalysis?.id === item.id
                    ? "border-emerald-400 bg-emerald-50/70"
                    : "border-slate-200/80 bg-white/80 hover:bg-slate-50"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-[#102A31]">
                    #{item.id} — {item.window_label ?? "scope"} ({item.model})
                  </div>
                  <div className="mt-0.5 line-clamp-1 text-slate-600">
                    {item.output.summary}
                  </div>
                </div>
                <span className="text-[11px] font-medium text-slate-400">
                  {new Date(item.created_at).toLocaleString()}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
