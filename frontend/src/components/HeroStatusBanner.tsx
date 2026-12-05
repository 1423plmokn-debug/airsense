import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useI18n } from "../i18n/I18nContext";
import type { IndicatorStatus } from "../types/telemetry";
import { AirSenseLeafLogo, HeroEcoBackdrop } from "./BrandMarks";

interface HeroStatusBannerProps {
  connected: boolean;
  indicatorStatus: IndicatorStatus | null;
  baselineRatio: number | null;
  warmupRemainingSeconds: number;
}

export function HeroStatusBanner({
  connected,
  indicatorStatus,
  baselineRatio,
  warmupRemainingSeconds,
}: HeroStatusBannerProps) {
  const { t } = useI18n();

  let gradientClass = "from-[#0E2E36] via-[#174854] to-[#236470]";
  let statusTitle = t.status.disconnected;
  let subtitle = t.dashboard.heroSubtitleDisconnected;
  let pillLabel = t.status.disconnected;
  let dotColor = "bg-slate-300";

  if (connected && indicatorStatus) {
    pillLabel = t.status.liveBadge;
    switch (indicatorStatus) {
      case "normal":
        gradientClass = "from-[#0B4F3B] via-[#137C59] to-[#21A671]";
        statusTitle = t.status.normal;
        subtitle = t.dashboard.heroSubtitle;
        dotColor = "bg-emerald-300";
        break;
      case "elevated":
        gradientClass = "from-[#6E3C0A] via-[#AF6510] to-[#DF8F22]";
        statusTitle = t.status.elevated;
        subtitle = t.dashboard.heroSubtitle;
        dotColor = "bg-amber-200";
        break;
      case "high_shift":
        gradientClass = "from-[#6D1722] via-[#AD2836] to-[#DC4E56]";
        statusTitle = t.status.high_shift;
        subtitle = t.dashboard.heroSubtitle;
        dotColor = "bg-rose-200";
        break;
      case "warming_up":
        gradientClass = "from-[#12333C] via-[#1B4C58] to-[#286C79]";
        statusTitle = `${t.status.warming_up} (${warmupRemainingSeconds}s)`;
        subtitle = t.dashboard.heroSubtitleWarmup;
        dotColor = "bg-cyan-300";
        break;
      case "uncalibrated":
        gradientClass = "from-[#163944] via-[#215564] to-[#2E7587]";
        statusTitle = t.status.uncalibrated;
        subtitle = t.dashboard.heroSubtitleUncalibrated;
        dotColor = "bg-sky-200";
        break;
    }
  }

  // Position marker on green->red scale bar from baseline_ratio (0.8 .. 1.7)
  const showMarker =
    connected &&
    baselineRatio !== null &&
    indicatorStatus !== "warming_up" &&
    indicatorStatus !== "uncalibrated";
  const markerPct = showMarker
    ? Math.max(4, Math.min(96, ((baselineRatio - 0.8) / 0.9) * 100))
    : null;

  return (
    <div
      className={`relative flex min-h-[228px] flex-col justify-between overflow-hidden rounded-3xl bg-gradient-to-br ${gradientClass} p-6 text-white shadow-[0_20px_44px_-16px_rgba(11,31,36,0.48),inset_0_1px_0_rgba(255,255,255,0.28)]`}
    >
      <HeroEcoBackdrop className="pointer-events-none absolute bottom-0 end-0 h-full w-auto max-w-[60%] rtl:-scale-x-100" />

      {/* Top Badge */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur-md">
          <span className="relative flex h-2 w-2">
            {connected && (
              <span
                className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${dotColor}`}
              />
            )}
            <span className={`relative inline-flex h-2 w-2 rounded-full ${dotColor}`} />
          </span>
          {pillLabel}
        </span>

        {showMarker && baselineRatio !== null && (
          <span
            dir="ltr"
            className="rounded-full border border-white/20 bg-black/20 px-3 py-1 text-xs font-semibold text-white/95 backdrop-blur-md"
          >
            {baselineRatio.toFixed(2)}x
          </span>
        )}
      </div>

      {/* Main Content */}
      <div className="relative z-10 my-3 flex items-center gap-4">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/12 shadow-inner backdrop-blur-md">
          <AirSenseLeafLogo size={54} />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-white/80">
            {t.dashboard.heroTitlePrefix}
          </p>
          <h2 className="mt-0.5 text-3xl font-extrabold tracking-tight sm:text-4xl">
            {statusTitle}
          </h2>
          <p className="mt-1 max-w-md text-xs font-medium text-white/85 sm:text-sm">
            {subtitle}
          </p>
        </div>
      </div>

      {/* Bottom Scale Bar + View Details */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 pt-1">
        <div className="min-w-[180px] flex-1 max-w-xs">
          <div className="relative h-2.5 w-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500 shadow-inner">
            {markerPct !== null && (
              <span
                className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-900/20 bg-white shadow-md transition-all duration-500"
                style={{ left: `${markerPct}%` }}
              />
            )}
          </div>
          <div className="mt-1 flex justify-between text-[10px] font-semibold text-white/75">
            <span>{t.dashboard.scaleLow}</span>
            <span>{t.dashboard.scaleHigh}</span>
          </div>
        </div>

        <Link
          to="/live"
          className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/15 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/25"
        >
          <span>{t.dashboard.viewDetails}</span>
          <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
        </Link>
      </div>
    </div>
  );
}
