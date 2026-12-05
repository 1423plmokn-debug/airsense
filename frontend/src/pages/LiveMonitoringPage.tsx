import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Clock,
  Droplets,
  Play,
  SlidersHorizontal,
  Square,
  Thermometer,
  Wind,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useLiveTelemetry } from "../context/TelemetryContext";
import { useI18n } from "../i18n/I18nContext";

function formatDuration(startedAtIso: string, nowMs: number): string {
  const startMs = new Date(startedAtIso).getTime();
  if (Number.isNaN(startMs)) {
    return "00:00:00";
  }
  const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = String(Math.floor(diffSec / 3600)).padStart(2, "0");
  const mins = String(Math.floor((diffSec % 3600) / 60)).padStart(2, "0");
  const secs = String(diffSec % 60).padStart(2, "0");
  return `${hrs}:${mins}:${secs}`;
}

export function LiveMonitoringPage() {
  const { t } = useI18n();
  const {
    deviceStatus,
    latestReading,
    liveReadings,
    activeSession,
    calibrationProgress,
    actionBusy,
    startSession,
    stopSession,
  } = useLiveTelemetry();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!activeSession) {
      return;
    }
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeSession]);

  const connected = Boolean(deviceStatus?.connected);
  const current = connected ? (deviceStatus?.last_reading ?? latestReading) : null;

  const isWarmingUp = Boolean(connected && deviceStatus?.warmup.is_warming_up);
  const warmupTotal = deviceStatus?.warmup.warmup_seconds || 180;
  const warmupRemaining = deviceStatus?.warmup.remaining_seconds ?? 0;
  const warmupPct = Math.max(
    0,
    Math.min(100, ((warmupTotal - warmupRemaining) / Math.max(1, warmupTotal)) * 100)
  );

  const isCalibrating = Boolean(
    connected &&
      (deviceStatus?.baseline.calibrating ||
        calibrationProgress?.status === "calibrating")
  );
  const calPct =
    calibrationProgress?.progress_pct ??
    deviceStatus?.baseline.progress_pct ??
    0;

  const baselineValue = deviceStatus?.baseline.baseline_value ?? null;

  const chartData = useMemo(
    () =>
      liveReadings.map((r) => ({
        time: new Date(r.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        temp: r.dht_ok ? r.temp_raw : null,
        hum: r.dht_ok ? r.hum_raw : null,
        mq_raw: r.mq_raw,
        mq_filtered: r.mq_filtered,
      })),
    [liveReadings]
  );

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#102A31]">
            {t.live.title}
          </h1>
          <p className="text-xs font-medium text-slate-500">{t.live.subtitle}</p>
        </div>
      </div>

      {/* Live Control Bar */}
      <section className="eco-card rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() =>
                void (activeSession ? stopSession() : startSession())
              }
              className={`eco-tactile-btn inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold transition disabled:opacity-60 ${
                activeSession
                  ? "bg-rose-500 text-white"
                  : "bg-emerald-500 text-white"
              }`}
            >
              {activeSession ? (
                <Square className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              <span>
                {activeSession
                  ? t.dashboard.stopMonitoring
                  : t.dashboard.startMonitoring}
              </span>
            </button>

            <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-white/80 px-4 py-2">
              <Clock className="h-4 w-4 text-slate-500" />
              <div>
                <div className="text-[10px] font-semibold text-slate-400">
                  {t.live.sessionDuration}
                </div>
                <div dir="ltr" className="text-xs font-extrabold text-[#102A31]">
                  {activeSession
                    ? formatDuration(activeSession.started_at, nowMs)
                    : t.live.noActiveSession}
                </div>
              </div>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold ${
              connected
                ? "bg-emerald-100 text-emerald-700"
                : deviceStatus?.status === "reconnecting"
                  ? "bg-amber-100 text-amber-700"
                  : "bg-slate-200 text-slate-700"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                connected
                  ? "bg-emerald-500"
                  : deviceStatus?.status === "reconnecting"
                    ? "bg-amber-500"
                    : "bg-slate-500"
              }`}
            />
            {connected
              ? t.status.connected
              : deviceStatus?.status === "reconnecting"
                ? t.status.reconnecting
                : t.status.disconnected}
          </span>
        </div>

        {/* Warm-up and Calibration Progress Bars */}
        {(isWarmingUp || isCalibrating) && (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {isWarmingUp && (
              <div className="rounded-2xl border border-cyan-200/80 bg-cyan-50/70 p-3">
                <div className="flex items-center justify-between text-xs font-bold text-cyan-900">
                  <span>{t.live.warmupProgress}</span>
                  <span dir="ltr">
                    {warmupRemaining}
                    {t.live.remainingSec}
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-cyan-200/70">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-teal-500 transition-all duration-500"
                    style={{ width: `${warmupPct}%` }}
                  />
                </div>
              </div>
            )}

            {isCalibrating && (
              <div className="rounded-2xl border border-sky-200/80 bg-sky-50/70 p-3">
                <div className="flex items-center justify-between text-xs font-bold text-sky-900">
                  <span className="inline-flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    {t.live.calibrationProgress}
                  </span>
                  <span dir="ltr">{calPct.toFixed(1)}%</span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-sky-200/70">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 transition-all duration-500"
                    style={{ width: `${calPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Detailed Live Readout Strip */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <div className="eco-card rounded-2xl p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            {t.live.readoutTemp}
          </div>
          <div className="mt-1 text-lg font-extrabold text-emerald-700">
            {!connected || !current
              ? "—"
              : !current.dht_ok || current.temp_raw === null
                ? t.status.dhtError
                : `${current.temp_raw.toFixed(1)} °C`}
          </div>
        </div>

        <div className="eco-card rounded-2xl p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            {t.live.readoutHum}
          </div>
          <div className="mt-1 text-lg font-extrabold text-sky-700">
            {!connected || !current
              ? "—"
              : !current.dht_ok || current.hum_raw === null
                ? t.status.dhtError
                : `${current.hum_raw.toFixed(1)} %`}
          </div>
        </div>

        <div className="eco-card rounded-2xl p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            {t.live.readoutMqRaw}
          </div>
          <div className="mt-1 text-lg font-extrabold text-amber-700">
            {connected && current ? current.mq_raw : "—"}
          </div>
        </div>

        <div className="eco-card rounded-2xl p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            {t.live.readoutMqFiltered}
          </div>
          <div className="mt-1 text-lg font-extrabold text-orange-600">
            {connected && current ? current.mq_filtered.toFixed(1) : "—"}
          </div>
        </div>

        <div className="eco-card rounded-2xl p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            {t.live.readoutRatio}
          </div>
          <div dir="ltr" className="mt-1 text-lg font-extrabold text-[#102A31]">
            {connected && current?.baseline_ratio !== null && current?.baseline_ratio !== undefined
              ? `${current.baseline_ratio.toFixed(3)}x`
              : "—"}
          </div>
        </div>

        <div className="eco-card rounded-2xl p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            {t.live.readoutDhtHealth}
          </div>
          <div className="mt-1 text-sm font-extrabold">
            {!connected || !current ? (
              <span className="text-slate-400">{t.status.noData}</span>
            ) : current.dht_ok ? (
              <span className="text-emerald-600">{t.status.ok}</span>
            ) : (
              <span className="text-rose-600">{t.status.readError}</span>
            )}
          </div>
        </div>
      </section>

      {/* 3 Dedicated Live Recharts Charts */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Live Temperature */}
        <div className="eco-card rounded-3xl p-5">
          <div className="mb-3 flex items-center gap-2">
            <Thermometer className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-[#102A31]">
              {t.live.chartTempTitle}
            </h3>
          </div>
          <div className="h-56 w-full">
            {chartData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-slate-200 text-xs font-medium text-slate-500">
                {t.live.waitingForStream}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#64748B" }} minTickGap={24} />
                  <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10, fill: "#64748B" }} width={36} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="temp"
                    stroke="#16A34A"
                    strokeWidth={2.4}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Live Humidity */}
        <div className="eco-card rounded-3xl p-5">
          <div className="mb-3 flex items-center gap-2">
            <Droplets className="h-4 w-4 text-sky-600" />
            <h3 className="text-sm font-bold text-[#102A31]">
              {t.live.chartHumTitle}
            </h3>
          </div>
          <div className="h-56 w-full">
            {chartData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-slate-200 text-xs font-medium text-slate-500">
                {t.live.waitingForStream}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#64748B" }} minTickGap={24} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#64748B" }} width={36} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="hum"
                    stroke="#0EA5E9"
                    strokeWidth={2.4}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </section>

      {/* Live MQ-135 (Full width) */}
      <section className="eco-card rounded-3xl p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wind className="h-4 w-4 text-orange-600" />
            <h3 className="text-sm font-bold text-[#102A31]">
              {t.live.chartMqTitle}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-400" />
              {t.live.legendMqRaw}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-orange-600" />
              {t.live.legendMqFiltered}
            </span>
            {baselineValue !== null && (
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <Activity className="h-3.5 w-3.5" />
                {t.live.legendBaseline}: {baselineValue}
              </span>
            )}
          </div>
        </div>

        <div className="h-64 w-full">
          {chartData.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-slate-200 text-xs font-medium text-slate-500">
              {t.live.waitingForStream}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#64748B" }} minTickGap={24} />
                <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10, fill: "#64748B" }} width={42} />
                <Tooltip />
                {baselineValue !== null && (
                  <ReferenceLine
                    y={baselineValue}
                    stroke="#10B981"
                    strokeDasharray="6 4"
                    strokeWidth={2}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="mq_raw"
                  name={t.live.legendMqRaw}
                  stroke="#F59E0B"
                  strokeWidth={1.6}
                  strokeDasharray="4 4"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="mq_filtered"
                  name={t.live.legendMqFiltered}
                  stroke="#EA580C"
                  strokeWidth={2.5}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>
    </div>
  );
}
