import React from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer } from "recharts";

export type KpiTone = "emerald" | "sky" | "amber" | "coral" | "slate";

interface KpiCardProps {
  title: string;
  value: string;
  subtitle?: string;
  delta?: number | null;
  deltaUnit?: string;
  deltaDecimals?: number;
  tone: KpiTone;
  icon: React.ReactNode;
  sparkData: Array<{ v: number | null }>;
  badgeText?: string;
  hideDelta?: boolean;
  compactValue?: boolean;
}

const TONE_STYLES: Record<
  KpiTone,
  {
    glow: string;
    iconBg: string;
    iconText: string;
    stroke: string;
    fill: string;
    pillBg: string;
    pillText: string;
  }
> = {
  emerald: {
    glow: "radial-gradient(circle at 12% 18%, rgba(34, 197, 94, 0.22), transparent 60%)",
    iconBg: "bg-emerald-100/85 border border-emerald-200/80",
    iconText: "text-emerald-600",
    stroke: "#16A34A",
    fill: "#22C55E",
    pillBg: "bg-emerald-500/15",
    pillText: "text-emerald-700",
  },
  sky: {
    glow: "radial-gradient(circle at 12% 18%, rgba(14, 165, 233, 0.22), transparent 60%)",
    iconBg: "bg-sky-100/85 border border-sky-200/80",
    iconText: "text-sky-600",
    stroke: "#0284C7",
    fill: "#38BDF8",
    pillBg: "bg-sky-500/15",
    pillText: "text-sky-700",
  },
  amber: {
    glow: "radial-gradient(circle at 12% 18%, rgba(245, 158, 11, 0.24), transparent 60%)",
    iconBg: "bg-amber-100/85 border border-amber-200/80",
    iconText: "text-amber-600",
    stroke: "#EA580C",
    fill: "#FB923C",
    pillBg: "bg-amber-500/15",
    pillText: "text-amber-700",
  },
  coral: {
    glow: "radial-gradient(circle at 12% 18%, rgba(239, 68, 68, 0.22), transparent 60%)",
    iconBg: "bg-rose-100/85 border border-rose-200/80",
    iconText: "text-rose-600",
    stroke: "#E11D48",
    fill: "#FB7185",
    pillBg: "bg-rose-500/15",
    pillText: "text-rose-700",
  },
  slate: {
    glow: "radial-gradient(circle at 12% 18%, rgba(100, 116, 139, 0.16), transparent 60%)",
    iconBg: "bg-slate-100 border border-slate-200",
    iconText: "text-slate-600",
    stroke: "#64748B",
    fill: "#94A3B8",
    pillBg: "bg-slate-200/80",
    pillText: "text-slate-700",
  },
};

export function KpiCard({
  title,
  value,
  subtitle,
  delta,
  deltaUnit = "",
  deltaDecimals = 1,
  tone,
  icon,
  sparkData,
  badgeText,
  hideDelta = false,
  compactValue = false,
}: KpiCardProps) {
  const uid = React.useId().replace(/:/g, "");
  const styles = TONE_STYLES[tone];
  const validSpark = sparkData.filter((d) => d.v !== null && Number.isFinite(d.v));

  const renderDelta = () => {
    if (badgeText) {
      return (
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${styles.pillBg} ${styles.pillText}`}
        >
          {badgeText}
        </span>
      );
    }
    if (hideDelta) {
      return null;
    }
    if (delta === undefined || delta === null) {
      return (
        <span className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-400">
          <Minus className="h-3.5 w-3.5" />
          0.0
        </span>
      );
    }
    const isPositive = delta > 0;
    const isNegative = delta < 0;
    const formatted = `${isPositive ? "+" : ""}${delta.toFixed(deltaDecimals)}${deltaUnit}`;
    return (
      <span
        className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
          isPositive
            ? "text-emerald-600"
            : isNegative
              ? "text-amber-600"
              : "text-slate-500"
        }`}
      >
        {isPositive ? (
          <ArrowUpRight className="h-3.5 w-3.5" />
        ) : isNegative ? (
          <ArrowDownRight className="h-3.5 w-3.5" />
        ) : (
          <Minus className="h-3.5 w-3.5" />
        )}
        <span dir="ltr">{formatted}</span>
      </span>
    );
  };

  return (
    <div
      className="eco-card eco-card-interactive overflow-hidden rounded-2xl p-4 pb-2"
      style={{ backgroundImage: styles.glow }}
    >
      <div className="relative z-10 flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm ${styles.iconBg} ${styles.iconText}`}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <div
              className={
                compactValue
                  ? "text-lg leading-tight font-extrabold tracking-tight text-[#102A31] sm:text-xl"
                  : "truncate text-2xl font-extrabold tracking-tight text-[#102A31]"
              }
            >
              {value}
            </div>
            <div className="truncate text-xs font-semibold text-slate-500">
              {title}
            </div>
            {subtitle && (
              <div className="truncate text-[11px] font-medium text-slate-400">
                {subtitle}
              </div>
            )}
          </div>
        </div>
        {(!hideDelta || badgeText) && (
          <div className="shrink-0 pt-0.5">{renderDelta()}</div>
        )}
      </div>

      {/* Sparkline */}
      <div className="mt-2 h-8 w-full">
        {validSpark.length >= 2 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={validSpark} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={`${uid}-spark`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={styles.fill} stopOpacity={0.32} />
                  <stop offset="100%" stopColor={styles.fill} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey="v"
                stroke={styles.stroke}
                strokeWidth={2}
                fill={`url(#${uid}-spark)`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-end pb-1">
            <div className="h-[2px] w-full rounded-full bg-slate-200/70" />
          </div>
        )}
      </div>
    </div>
  );
}
