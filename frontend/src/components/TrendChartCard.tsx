import { useEffect, useMemo, useState } from "react";
import { BarChart3 } from "lucide-react";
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
import { useLiveTelemetry } from "../context/TelemetryContext";
import { useI18n } from "../i18n/I18nContext";
import type { Reading, TrendRange } from "../types/telemetry";

const RANGES: TrendRange[] = ["1h", "6h", "24h", "7d"];

function formatTick(iso: string, range: TrendRange): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  if (range === "7d") {
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  }
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function TrendChartCard() {
  const { t } = useI18n();
  const { latestReading } = useLiveTelemetry();
  const [range, setRange] = useState<TrendRange>("1h");
  const [points, setPoints] = useState<Reading[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const [showTemp, setShowTemp] = useState(true);
  const [showHum, setShowHum] = useState(true);
  const [showMq, setShowMq] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiClient
      .getReadingsTrend(range)
      .then((res) => {
        if (active) {
          setPoints(res.points);
        }
      })
      .catch(() => {
        if (active) {
          setPoints([]);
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
  }, [range]);

  // Append newly streamed WebSocket readings seamlessly
  useEffect(() => {
    if (!latestReading) {
      return;
    }
    setPoints((prev) => {
      if (prev.length > 0 && prev[prev.length - 1].id === latestReading.id) {
        return prev;
      }
      const next = [...prev, latestReading];
      return next.slice(-500);
    });
  }, [latestReading]);

  const chartData = useMemo(
    () =>
      points.map((p) => ({
        time: formatTick(p.timestamp, range),
        temp: p.temp_raw,
        hum: p.hum_raw,
        mq: p.mq_filtered,
      })),
    [points, range]
  );

  return (
    <div className="eco-card flex h-full min-h-[228px] flex-col justify-between rounded-3xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-[#102A31]">
            <BarChart3 className="h-4 w-4" />
          </div>
          <h3 className="text-sm font-bold text-[#102A31]">
            {t.dashboard.trendTitle}
          </h3>
        </div>

        <div className="flex items-center gap-1 rounded-full bg-slate-100 p-1">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                range === r
                  ? "bg-[#102B31] text-white shadow-sm"
                  : "text-slate-600 hover:text-[#102A31]"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Legend Toggles */}
      <div className="mt-2 flex flex-wrap items-center justify-end gap-3 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setShowTemp((v) => !v)}
          className={`inline-flex items-center gap-1.5 transition ${
            showTemp ? "text-slate-700" : "text-slate-400 line-through"
          }`}
        >
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
          {t.dashboard.temperature}
        </button>
        <button
          type="button"
          onClick={() => setShowHum((v) => !v)}
          className={`inline-flex items-center gap-1.5 transition ${
            showHum ? "text-slate-700" : "text-slate-400 line-through"
          }`}
        >
          <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
          {t.dashboard.humidity}
        </button>
        <button
          type="button"
          onClick={() => setShowMq((v) => !v)}
          className={`inline-flex items-center gap-1.5 transition ${
            showMq ? "text-slate-700" : "text-slate-400 line-through"
          }`}
        >
          <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
          {t.dashboard.mq135}
        </button>
      </div>

      {/* Dual Y-Axis Chart */}
      <div className="mt-2 h-[145px] w-full">
        {chartData.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center text-xs font-medium text-slate-500">
            {loading ? "..." : t.dashboard.trendEmpty}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 6, right: 4, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fontSize: 10, fill: "#64748B" }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                yAxisId="left"
                domain={[0, 100]}
                tick={{ fontSize: 10, fill: "#64748B" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                domain={["auto", "auto"]}
                tick={{ fontSize: 10, fill: "#EA580C" }}
                axisLine={false}
                tickLine={false}
                width={38}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "rgba(255,255,255,0.95)",
                  borderRadius: "12px",
                  border: "1px solid #E2E8F0",
                  fontSize: "12px",
                }}
              />
              {showTemp && (
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="temp"
                  name={`${t.dashboard.temperature} (°C)`}
                  stroke="#16A34A"
                  strokeWidth={2.2}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
              {showHum && (
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="hum"
                  name={`${t.dashboard.humidity} (%)`}
                  stroke="#0EA5E9"
                  strokeWidth={2.2}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
              {showMq && (
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="mq"
                  name={t.dashboard.mq135}
                  stroke="#F97316"
                  strokeWidth={2.2}
                  dot={false}
                  isAnimationActive={false}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
