import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Droplets,
  GitCompare,
  Thermometer,
  Wind,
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
  AnalyticsSummary,
  CorrelationMetric,
  SessionCompareResponse,
  SessionItem,
} from "../types/telemetry";

const ANALYTICS_RANGES: AnalyticsRange[] = ["1h", "6h", "24h", "7d", "all"];

function fmtNum(val: number | null | undefined, decimals = 1, suffix = ""): string {
  if (val === null || val === undefined) {
    return "—";
  }
  return `${val.toFixed(decimals)}${suffix}`;
}

export function AnalyticsPage() {
  const { t } = useI18n();

  const [scopeMode, setScopeMode] = useState<"range" | "session">("range");
  const [range, setRange] = useState<AnalyticsRange>("24h");
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(false);

  const [sessionAId, setSessionAId] = useState<number | "">("");
  const [sessionBId, setSessionBId] = useState<number | "">("");
  const [compareData, setCompareData] = useState<SessionCompareResponse | null>(null);

  useEffect(() => {
    apiClient
      .getSessions(100, 0)
      .then((res) => {
        setSessions(res.sessions);
        if (res.sessions.length >= 2) {
          setSessionAId(res.sessions[0].id);
          setSessionBId(res.sessions[1].id);
        } else if (res.sessions.length === 1) {
          setSessionAId(res.sessions[0].id);
        }
      })
      .catch(() => setSessions([]));
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiClient
      .getAnalyticsSummary(
        scopeMode === "session" && selectedSessionId !== null
          ? { sessionId: selectedSessionId }
          : { range }
      )
      .then((res) => {
        if (active) {
          setSummary(res);
        }
      })
      .catch(() => {
        if (active) {
          setSummary(null);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [scopeMode, range, selectedSessionId]);

  useEffect(() => {
    if (sessionAId === "" || sessionBId === "") {
      setCompareData(null);
      return;
    }
    let active = true;
    apiClient
      .compareSessions(Number(sessionAId), Number(sessionBId))
      .then((res) => {
        if (active) {
          setCompareData(res);
        }
      })
      .catch(() => {
        if (active) {
          setCompareData(null);
        }
      });
    return () => {
      active = false;
    };
  }, [sessionAId, sessionBId]);

  const trendChartData = useMemo(
    () =>
      (summary?.trend_points ?? []).map((p) => ({
        time: new Date(p.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        temp: p.temp_raw,
        hum: p.hum_raw,
        mq: p.mq_filtered,
      })),
    [summary]
  );

  const compareChartData = useMemo(() => {
    if (!compareData) {
      return [];
    }
    const merged = new Map<
      number,
      { elapsed: number; mq_a: number | null; mq_b: number | null }
    >();
    for (const pt of compareData.session_a.series) {
      const key = Math.round(pt.elapsed_seconds);
      const entry = merged.get(key) ?? { elapsed: key, mq_a: null, mq_b: null };
      entry.mq_a = pt.mq_filtered;
      merged.set(key, entry);
    }
    for (const pt of compareData.session_b.series) {
      const key = Math.round(pt.elapsed_seconds);
      const entry = merged.get(key) ?? { elapsed: key, mq_a: null, mq_b: null };
      entry.mq_b = pt.mq_filtered;
      merged.set(key, entry);
    }
    return Array.from(merged.values()).sort((a, b) => a.elapsed - b.elapsed);
  }, [compareData]);

  const renderStrengthLabel = (strength: CorrelationMetric["strength"]) => {
    switch (strength) {
      case "weak":
        return t.analytics.strengthWeak;
      case "moderate":
        return t.analytics.strengthModerate;
      case "strong":
        return t.analytics.strengthStrong;
      default:
        return t.analytics.insufficientData;
    }
  };

  const renderCorrelationCard = (
    title: string,
    metric: CorrelationMetric | undefined,
    explanation: string
  ) => {
    const valid = metric && metric.r !== null;
    return (
      <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#102A31]">{title}</div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
              !valid
                ? "bg-slate-100 text-slate-600"
                : metric.strength === "strong"
                  ? "bg-amber-100 text-amber-800"
                  : metric.strength === "moderate"
                    ? "bg-sky-100 text-sky-800"
                    : "bg-emerald-100 text-emerald-800"
            }`}
          >
            {renderStrengthLabel(metric?.strength ?? "insufficient_data")}
          </span>
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          <span dir="ltr" className="text-2xl font-extrabold text-[#102A31]">
            {valid ? `r = ${metric.r!.toFixed(3)}` : t.analytics.insufficientData}
          </span>
          <span className="text-[11px] font-medium text-slate-500">
            ({metric?.samples ?? 0} {t.analytics.samplesLabel})
          </span>
        </div>

        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
          {valid ? explanation : t.analytics.insufficientDetail}
        </p>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#102A31]">
          {t.analytics.title}
        </h1>
        <p className="text-xs font-medium text-slate-500">
          {t.analytics.subtitle}
        </p>
      </div>

      {/* Scope Selector Bar */}
      <section className="eco-card rounded-3xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScopeMode("range")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                scopeMode === "range"
                  ? "bg-[#102B31] text-white"
                  : "bg-slate-100 text-slate-600 hover:text-[#102A31]"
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
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                scopeMode === "session"
                  ? "bg-[#102B31] text-white"
                  : "bg-slate-100 text-slate-600 hover:text-[#102A31]"
              }`}
            >
              {t.analytics.scopeSession}
            </button>
          </div>

          {scopeMode === "range" ? (
            <div className="flex items-center gap-1 rounded-full bg-slate-100 p-1">
              {ANALYTICS_RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                    range === r
                      ? "bg-[#102B31] text-white shadow-sm"
                      : "text-slate-600 hover:text-[#102A31]"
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
                setSelectedSessionId(e.target.value ? Number(e.target.value) : null)
              }
              className="min-w-[220px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#102A31]"
            >
              <option value="">{t.analytics.selectSessionPlaceholder}</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.id} — {new Date(s.started_at).toLocaleString()} ({s.readings_count})
                </option>
              ))}
            </select>
          )}
        </div>
      </section>

      {/* 4 Statistical Summary Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="eco-card rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-700">
            <Thermometer className="h-4 w-4" />
            <span>{t.analytics.tempCardTitle}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-slate-400">{t.analytics.statMin}: </span>
              <span className="font-bold">{fmtNum(summary?.temperature.min)}</span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.statAvg}: </span>
              <span className="font-bold">{fmtNum(summary?.temperature.avg)}</span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.statMax}: </span>
              <span className="font-bold">{fmtNum(summary?.temperature.max)}</span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.statStd}: </span>
              <span className="font-bold">{fmtNum(summary?.temperature.std, 2)}</span>
            </div>
          </div>
        </div>

        <div className="eco-card rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-sky-700">
            <Droplets className="h-4 w-4" />
            <span>{t.analytics.humCardTitle}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-slate-400">{t.analytics.statMin}: </span>
              <span className="font-bold">{fmtNum(summary?.humidity.min)}</span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.statAvg}: </span>
              <span className="font-bold">{fmtNum(summary?.humidity.avg)}</span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.statMax}: </span>
              <span className="font-bold">{fmtNum(summary?.humidity.max)}</span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.statStd}: </span>
              <span className="font-bold">{fmtNum(summary?.humidity.std, 2)}</span>
            </div>
          </div>
        </div>

        <div className="eco-card rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-orange-600">
            <Wind className="h-4 w-4" />
            <span>{t.analytics.mqCardTitle}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-slate-400">{t.analytics.statMin}: </span>
              <span className="font-bold">{fmtNum(summary?.mq_filtered.min)}</span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.statAvg}: </span>
              <span className="font-bold">{fmtNum(summary?.mq_filtered.avg)}</span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.statMax}: </span>
              <span className="font-bold">{fmtNum(summary?.mq_filtered.max)}</span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.statStd}: </span>
              <span className="font-bold">{fmtNum(summary?.mq_filtered.std, 2)}</span>
            </div>
          </div>
        </div>

        <div className="eco-card rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-[#102A31]">
            <Activity className="h-4 w-4 text-indigo-600" />
            <span>{t.analytics.ratioAlertsTitle}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-slate-400">{t.analytics.statAvg}: </span>
              <span dir="ltr" className="font-bold">
                {fmtNum(summary?.baseline_ratio.avg, 3, "x")}
              </span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.statMax}: </span>
              <span dir="ltr" className="font-bold">
                {fmtNum(summary?.baseline_ratio.max, 3, "x")}
              </span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.readingsCountLabel}: </span>
              <span className="font-bold">{summary?.readings_count ?? 0}</span>
            </div>
            <div>
              <span className="text-slate-400">{t.analytics.alertsCountLabel}: </span>
              <span className="font-bold">{summary?.alerts_count ?? 0}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Trend & Correlation Section */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="eco-card rounded-3xl p-5 lg:col-span-7">
          <div className="mb-3 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#102A31]" />
            <h2 className="text-sm font-bold text-[#102A31]">
              {t.analytics.trendCardTitle}
            </h2>
          </div>

          <div className="h-64 w-full">
            {trendChartData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                {loading ? "..." : t.analytics.emptyScope}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#64748B" }} minTickGap={24} />
                  <YAxis yAxisId="left" domain={[0, 100]} tick={{ fontSize: 10, fill: "#64748B" }} width={34} />
                  <YAxis yAxisId="right" orientation="right" domain={["auto", "auto"]} tick={{ fontSize: 10, fill: "#EA580C" }} width={40} />
                  <Tooltip />
                  <Line yAxisId="left" type="monotone" dataKey="temp" name={t.dashboard.temperature} stroke="#16A34A" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                  <Line yAxisId="left" type="monotone" dataKey="hum" name={t.dashboard.humidity} stroke="#0EA5E9" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                  <Line yAxisId="right" type="monotone" dataKey="mq" name={t.dashboard.mq135} stroke="#EA580C" strokeWidth={2.2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="eco-card rounded-3xl p-5 lg:col-span-5">
          <h2 className="mb-3 text-sm font-bold text-[#102A31]">
            {t.analytics.correlationTitle}
          </h2>
          <div className="space-y-3">
            {renderCorrelationCard(
              t.analytics.mqVsHum,
              summary?.correlation.mq_vs_hum,
              t.analytics.humExplanation
            )}
            {renderCorrelationCard(
              t.analytics.mqVsTemp,
              summary?.correlation.mq_vs_temp,
              t.analytics.tempExplanation
            )}
          </div>
        </div>
      </section>

      {/* Session-to-Session Comparison */}
      <section className="eco-card rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-[#102A31]">
              {t.analytics.compareTitle}
            </h2>
          </div>

          {sessions.length >= 2 && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-emerald-700">
                  {t.analytics.sessionALabel}:
                </span>
                <select
                  value={sessionAId}
                  onChange={(e) => setSessionAId(e.target.value ? Number(e.target.value) : "")}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#102A31]"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      #{s.id} ({new Date(s.started_at).toLocaleDateString()})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-sky-700">
                  {t.analytics.sessionBLabel}:
                </span>
                <select
                  value={sessionBId}
                  onChange={(e) => setSessionBId(e.target.value ? Number(e.target.value) : "")}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#102A31]"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      #{s.id} ({new Date(s.started_at).toLocaleDateString()})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {!compareData || sessions.length < 2 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 py-8 text-center text-xs font-medium text-slate-500">
            {t.analytics.compareEmpty}
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="overflow-x-auto lg:col-span-5">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 text-start font-semibold">{t.analytics.compareMetric}</th>
                    <th className="py-2 text-start font-semibold text-emerald-700">
                      #{compareData.session_a.summary.id}
                    </th>
                    <th className="py-2 text-start font-semibold text-sky-700">
                      #{compareData.session_b.summary.id}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-semibold text-[#102A31]">
                  <tr>
                    <td className="py-2 text-slate-500">{t.history.colAvgTemp}</td>
                    <td className="py-2">{fmtNum(compareData.session_a.summary.avg_temp, 1, "°C")}</td>
                    <td className="py-2">{fmtNum(compareData.session_b.summary.avg_temp, 1, "°C")}</td>
                  </tr>
                  <tr>
                    <td className="py-2 text-slate-500">{t.history.colAvgHum}</td>
                    <td className="py-2">{fmtNum(compareData.session_a.summary.avg_hum, 0, "%")}</td>
                    <td className="py-2">{fmtNum(compareData.session_b.summary.avg_hum, 0, "%")}</td>
                  </tr>
                  <tr>
                    <td className="py-2 text-slate-500">{t.history.colAvgMq}</td>
                    <td className="py-2">{fmtNum(compareData.session_a.summary.avg_mq_filtered, 1)}</td>
                    <td className="py-2">{fmtNum(compareData.session_b.summary.avg_mq_filtered, 1)}</td>
                  </tr>
                  <tr>
                    <td className="py-2 text-slate-500">{t.history.colBaseline}</td>
                    <td className="py-2">{fmtNum(compareData.session_a.summary.baseline_value, 1)}</td>
                    <td className="py-2">{fmtNum(compareData.session_b.summary.baseline_value, 1)}</td>
                  </tr>
                  <tr>
                    <td className="py-2 text-slate-500">{t.history.colReadings}</td>
                    <td className="py-2">{compareData.session_a.summary.readings_count}</td>
                    <td className="py-2">{compareData.session_b.summary.readings_count}</td>
                  </tr>
                  <tr>
                    <td className="py-2 text-slate-500">{t.history.colAlerts}</td>
                    <td className="py-2">{compareData.session_a.summary.alerts_count}</td>
                    <td className="py-2">{compareData.session_b.summary.alerts_count}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="h-56 lg:col-span-7">
              {compareChartData.length === 0 ? (
                <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
                  {t.analytics.emptyScope}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={compareChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="elapsed"
                      tick={{ fontSize: 10, fill: "#64748B" }}
                      label={{ value: t.analytics.elapsedSeconds, position: "insideBottom", offset: -2, fontSize: 10 }}
                    />
                    <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10, fill: "#64748B" }} width={40} />
                    <Tooltip />
                    <Line
                      type="monotone"
                      dataKey="mq_a"
                      name={`${t.analytics.sessionALabel} #${compareData.session_a.summary.id}`}
                      stroke="#10B981"
                      strokeWidth={2.2}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="mq_b"
                      name={`${t.analytics.sessionBLabel} #${compareData.session_b.summary.id}`}
                      stroke="#0EA5E9"
                      strokeWidth={2.2}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
