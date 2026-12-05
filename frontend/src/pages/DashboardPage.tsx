import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  Cpu,
  Droplets,
  Gauge,
  Leaf,
  Play,
  SlidersHorizontal,
  Square,
  Thermometer,
  Wind,
  Zap,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { apiClient } from "../api/client";
import { AiCoreEmblem } from "../components/BrandMarks";
import { HeroStatusBanner } from "../components/HeroStatusBanner";
import { KpiCard, type KpiTone } from "../components/KpiCard";
import { RadialGauge } from "../components/RadialGauge";
import { TrendChartCard } from "../components/TrendChartCard";
import { useLiveTelemetry } from "../context/TelemetryContext";
import { useI18n } from "../i18n/I18nContext";
import type { AiAnalysisRecord, IndicatorStatus } from "../types/telemetry";

function getIndicatorTone(
  connected: boolean,
  status: IndicatorStatus | null
): KpiTone {
  if (!connected || !status) {
    return "slate";
  }
  switch (status) {
    case "normal":
      return "emerald";
    case "elevated":
      return "amber";
    case "high_shift":
      return "coral";
    default:
      return "slate";
  }
}

export function DashboardPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const {
    deviceStatus,
    latestReading,
    liveReadings,
    alerts,
    sessions,
    activeSession,
    actionBusy,
    actionError,
    clearActionError,
    startSession,
    stopSession,
    calibrateBaseline,
  } = useLiveTelemetry();

  const [latestAnalysis, setLatestAnalysis] = useState<AiAnalysisRecord | null>(
    null
  );

  useEffect(() => {
    let active = true;
    apiClient
      .getLatestAiAnalysis()
      .then((res) => {
        if (active) {
          setLatestAnalysis(res.analysis);
        }
      })
      .catch(() => {
        if (active) {
          setLatestAnalysis(null);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const connected = Boolean(deviceStatus?.connected);
  const current = connected ? (deviceStatus?.last_reading ?? latestReading) : null;
  const previous =
    connected && liveReadings.length >= 2
      ? liveReadings[liveReadings.length - 2]
      : null;

  const indicatorStatus = current?.indicator_status ?? null;
  const indicatorLabel =
    connected && indicatorStatus
      ? t.status[indicatorStatus]
      : t.status.disconnected;

  const tempDisplay =
    !connected || !current
      ? "—"
      : !current.dht_ok || current.temp_raw === null
        ? t.status.dhtError
        : `${current.temp_raw.toFixed(1)}°C`;

  const humDisplay =
    !connected || !current
      ? "—"
      : !current.dht_ok || current.hum_raw === null
        ? t.status.dhtError
        : `${current.hum_raw.toFixed(0)}%`;

  const mqDisplay =
    !connected || !current ? "—" : `${Math.round(current.mq_filtered)}`;

  const tempDelta =
    connected &&
    current?.dht_ok &&
    current.temp_raw !== null &&
    previous?.dht_ok &&
    previous.temp_raw !== null
      ? current.temp_raw - previous.temp_raw
      : null;

  const humDelta =
    connected &&
    current?.dht_ok &&
    current.hum_raw !== null &&
    previous?.dht_ok &&
    previous.hum_raw !== null
      ? current.hum_raw - previous.hum_raw
      : null;

  const mqDelta =
    connected && current && previous
      ? current.mq_filtered - previous.mq_filtered
      : null;

  const sparkRecent = connected ? liveReadings.slice(-24) : [];
  const tempSpark = sparkRecent.map((r) => ({ v: r.dht_ok ? r.temp_raw : null }));
  const humSpark = sparkRecent.map((r) => ({ v: r.dht_ok ? r.hum_raw : null }));
  const mqSpark = sparkRecent.map((r) => ({ v: r.mq_filtered }));
  const aqSpark = sparkRecent.map((r) => ({
    v: r.baseline_ratio ?? r.mq_filtered,
  }));

  const isWarmingUp = Boolean(deviceStatus?.warmup.is_warming_up);
  const canCalibrate = connected && !isWarmingUp && !deviceStatus?.baseline.calibrating;
  const calibrateTooltip = !connected
    ? t.dashboard.calibrateDisabledDisconnected
    : isWarmingUp
      ? t.dashboard.calibrateDisabledWarmup
      : t.dashboard.calibrateBaseline;

  const topAlerts = alerts.slice(0, 3);
  const recentSessions = sessions.slice(0, 5);

  return (
    <div className="space-y-4">
      {actionError && (
        <div className="eco-card flex items-center justify-between gap-3 rounded-2xl border-rose-200 bg-rose-50/90 px-4 py-2.5 text-xs font-semibold text-rose-700">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={clearActionError}
            className="rounded-lg px-2 py-0.5 text-rose-700 hover:bg-rose-100"
          >
            OK
          </button>
        </div>
      )}

      {/* Row 1: 4 Top 2.5D KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title={t.dashboard.temperature}
          value={tempDisplay}
          delta={tempDelta}
          deltaDecimals={1}
          tone="emerald"
          icon={<Thermometer className="h-5 w-5" />}
          sparkData={tempSpark}
        />

        <KpiCard
          title={t.dashboard.humidity}
          value={humDisplay}
          delta={humDelta}
          deltaUnit="%"
          deltaDecimals={0}
          tone="sky"
          icon={<Droplets className="h-5 w-5" />}
          sparkData={humSpark}
        />

        <KpiCard
          title={t.dashboard.mq135}
          value={mqDisplay}
          subtitle={
            connected && current
              ? `${t.dashboard.mqRawPrefix}: ${current.mq_raw}`
              : undefined
          }
          delta={mqDelta}
          deltaDecimals={0}
          tone="amber"
          icon={<Wind className="h-5 w-5" />}
          sparkData={mqSpark}
        />

        <KpiCard
          title={t.dashboard.airQuality}
          value={indicatorLabel}
          badgeText={
            connected && current?.baseline_ratio !== null && current?.baseline_ratio !== undefined
              ? `${current.baseline_ratio.toFixed(2)}x`
              : undefined
          }
          hideDelta
          compactValue
          tone={getIndicatorTone(connected, indicatorStatus)}
          icon={<Leaf className="h-5 w-5" />}
          sparkData={aqSpark}
        />
      </section>

      {/* Row 2: Hero Status Banner (~58%) + Environmental Trend (~42%) */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <HeroStatusBanner
            connected={connected}
            indicatorStatus={indicatorStatus}
            baselineRatio={current?.baseline_ratio ?? null}
            warmupRemainingSeconds={deviceStatus?.warmup.remaining_seconds ?? 0}
          />
        </div>
        <div className="lg:col-span-5">
          <TrendChartCard />
        </div>
      </section>

      {/* Row 3: Sensor Readings + AI Insights + Alerts */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Sensor Readings (3 Circular SVG Radial Gauges) */}
        <div className="eco-card eco-card-interactive rounded-3xl p-5">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-[#102A31]">
              <Gauge className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-bold text-[#102A31]">
              {t.dashboard.sensorReadings}
            </h3>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <RadialGauge
              value={connected && current?.dht_ok ? current.temp_raw : null}
              min={0}
              max={50}
              displayValue={
                connected && current?.dht_ok && current.temp_raw !== null
                  ? `${current.temp_raw.toFixed(1)}°C`
                  : "—"
              }
              label={t.dashboard.temperature}
              gradientColors={["#22C55E", "#10B981"]}
              icon={<Thermometer className="h-4 w-4 text-emerald-600" />}
              inactive={!connected || !current?.dht_ok}
            />

            <RadialGauge
              value={connected && current?.dht_ok ? current.hum_raw : null}
              min={0}
              max={100}
              displayValue={
                connected && current?.dht_ok && current.hum_raw !== null
                  ? `${current.hum_raw.toFixed(0)}%`
                  : "—"
              }
              label={t.dashboard.humidity}
              gradientColors={["#38BDF8", "#0284C7"]}
              icon={<Droplets className="h-4 w-4 text-sky-600" />}
              inactive={!connected || !current?.dht_ok}
            />

            <RadialGauge
              value={connected && current ? current.mq_filtered : null}
              min={0}
              max={1023}
              displayValue={
                connected && current ? `${Math.round(current.mq_filtered)}` : "—"
              }
              label={t.dashboard.mq135}
              gradientColors={["#FB923C", "#EA580C"]}
              icon={<Wind className="h-4 w-4 text-orange-600" />}
              inactive={!connected || !current}
            />
          </div>
        </div>

        {/* AI Insights Card */}
        <div
          className="eco-card eco-card-interactive flex flex-col justify-between rounded-3xl p-5"
          style={{
            backgroundImage:
              "radial-gradient(circle at 85% 20%, rgba(129, 140, 248, 0.18), transparent 60%)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <Activity className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-bold text-[#102A31]">
                {t.dashboard.aiInsights}
              </h3>
            </div>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
              {t.dashboard.aiPhaseBadge}
            </span>
          </div>

          <div className="my-3 flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-50 to-teal-50 border border-indigo-100 shadow-inner">
              <AiCoreEmblem size={48} />
            </div>
            {latestAnalysis ? (
              <div className="min-w-0">
                <p className="line-clamp-3 text-xs font-semibold leading-relaxed text-slate-700">
                  {latestAnalysis.output.summary}
                </p>
                <div className="mt-1 text-[10px] font-medium text-slate-400">
                  {new Date(latestAnalysis.created_at).toLocaleString()}
                </div>
              </div>
            ) : (
              <p className="text-xs font-semibold leading-relaxed text-slate-600">
                {t.dashboard.aiNoAnalysisMsg}
              </p>
            )}
          </div>

          <div className="flex justify-end">
            <Link
              to="/ai-center"
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-[#102A31] shadow-sm transition hover:bg-slate-50"
            >
              <span>
                {latestAnalysis
                  ? t.dashboard.viewFullAnalysis
                  : t.dashboard.openAiCenter}
              </span>
              <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </Link>
          </div>
        </div>

        {/* Alerts Card */}
        <div
          className="eco-card eco-card-interactive flex flex-col justify-between rounded-3xl p-5"
          style={{
            backgroundImage:
              "radial-gradient(circle at 88% 85%, rgba(16, 185, 129, 0.14), transparent 55%)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                <Bell className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-bold text-[#102A31]">
                {t.dashboard.alertsCardTitle}
              </h3>
            </div>
            <Link
              to="/history"
              className="inline-flex items-center gap-1 text-xs font-bold text-sky-600 hover:text-sky-700"
            >
              <span>{t.dashboard.viewAll}</span>
              <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </Link>
          </div>

          {topAlerts.length === 0 ? (
            <div className="my-auto flex items-center gap-4 py-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <div className="text-sm font-bold text-[#102A31]">
                  {t.dashboard.alertsEmptyTitle}
                </div>
                <div className="mt-0.5 text-xs font-medium text-slate-500">
                  {t.dashboard.alertsEmptySubtitle}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {topAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="rounded-xl border border-slate-200/80 bg-white/80 p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        alert.severity === "critical"
                          ? "bg-rose-100 text-rose-700"
                          : "bg-amber-100 text-amber-700"
                      }`}
                    >
                      {alert.severity}
                    </span>
                    <span className="text-[10px] font-medium text-slate-400">
                      {new Date(alert.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-1 text-xs font-semibold text-slate-700">
                    {alert.message}
                  </p>
                  <div className="mt-1 flex gap-3 text-[10px] font-medium text-slate-500">
                    <span>
                      T: {alert.temp_context !== null ? `${alert.temp_context}°C` : "—"}
                    </span>
                    <span>
                      H: {alert.hum_context !== null ? `${alert.hum_context}%` : "—"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Row 4: Recent Sessions (~60%) + Quick Actions (~40%) */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Recent Sessions */}
        <div className="eco-card rounded-3xl p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-[#102A31]">
                <Clock className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-bold text-[#102A31]">
                {t.dashboard.recentSessions}
              </h3>
            </div>
            <Link
              to="/history"
              className="inline-flex items-center gap-1 text-xs font-bold text-sky-600 hover:text-sky-700"
            >
              <span>{t.dashboard.viewAll}</span>
              <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </Link>
          </div>

          <div className="mt-3 overflow-x-auto">
            {recentSessions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 py-6 text-center text-xs font-medium text-slate-500">
                {t.dashboard.sessionsEmpty}
              </div>
            ) : (
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 text-slate-500">
                    <th className="py-2 text-start font-semibold">
                      {t.dashboard.colDateTime}
                    </th>
                    <th className="py-2 text-start font-semibold">
                      {t.dashboard.colAvgTemp}
                    </th>
                    <th className="py-2 text-start font-semibold">
                      {t.dashboard.colAvgHum}
                    </th>
                    <th className="py-2 text-start font-semibold">
                      {t.dashboard.colAvgMq}
                    </th>
                    <th className="py-2 text-start font-semibold">
                      {t.dashboard.colStatus}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentSessions.map((s) => (
                    <tr key={s.id} className="text-[#102A31]">
                      <td className="py-2.5 font-medium whitespace-nowrap">
                        {new Date(s.started_at).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="py-2.5 font-semibold">
                        {s.avg_temp !== null ? `${s.avg_temp.toFixed(1)}` : "—"}
                      </td>
                      <td className="py-2.5 font-semibold">
                        {s.avg_hum !== null ? `${s.avg_hum.toFixed(0)}%` : "—"}
                      </td>
                      <td className="py-2.5 font-semibold">
                        {s.avg_mq_raw !== null ? `${Math.round(s.avg_mq_raw)}` : "—"}
                      </td>
                      <td className="py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            s.status === "active"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {s.status === "active"
                            ? t.status.active
                            : t.status.completed}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Quick Actions */}
        <div className="eco-card rounded-3xl p-5 lg:col-span-5">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
              <Zap className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-bold text-[#102A31]">
              {t.dashboard.quickActions}
            </h3>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() =>
                void (activeSession ? stopSession() : startSession())
              }
              className={`eco-tactile-btn flex flex-col items-center justify-center gap-2 rounded-2xl p-4 text-center text-xs font-bold transition disabled:opacity-60 ${
                activeSession
                  ? "bg-gradient-to-br from-rose-200 to-rose-300 text-rose-950"
                  : "bg-gradient-to-br from-emerald-300 to-emerald-400 text-emerald-950"
              }`}
            >
              {activeSession ? (
                <Square className="h-5 w-5" />
              ) : (
                <Play className="h-5 w-5" />
              )}
              <span>
                {activeSession
                  ? t.dashboard.stopMonitoring
                  : t.dashboard.startMonitoring}
              </span>
            </button>

            <button
              type="button"
              disabled={!canCalibrate || actionBusy}
              title={calibrateTooltip}
              onClick={() => void calibrateBaseline()}
              className="eco-tactile-btn flex flex-col items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-sky-100 to-sky-200 p-4 text-center text-xs font-bold text-sky-950 transition disabled:cursor-not-allowed disabled:opacity-50"
            >
              <SlidersHorizontal className="h-5 w-5 text-sky-700" />
              <span>{t.dashboard.calibrateBaseline}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate("/device")}
              className="eco-tactile-btn flex flex-col items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-indigo-100 to-violet-200 p-4 text-center text-xs font-bold text-indigo-950 transition"
            >
              <Cpu className="h-5 w-5 text-indigo-700" />
              <span>{t.dashboard.deviceCenterAction}</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
