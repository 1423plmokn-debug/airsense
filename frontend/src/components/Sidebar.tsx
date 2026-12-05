import React from "react";
import {
  Activity,
  BarChart3,
  BrainCircuit,
  Clock,
  Cpu,
  FileText,
  Home,
  MessageSquare,
  Settings,
  X,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { useLiveTelemetry } from "../context/TelemetryContext";
import { useI18n } from "../i18n/I18nContext";
import { AirSenseLeafLogo } from "./BrandMarks";

export interface NavItemConfig {
  path: string;
  labelKey: keyof typeof import("../i18n/en").en.nav;
  icon: React.ReactNode;
}

export const NAV_ITEMS: NavItemConfig[] = [
  { path: "/", labelKey: "dashboard", icon: <Home className="h-4 w-4" /> },
  { path: "/live", labelKey: "live", icon: <Activity className="h-4 w-4" /> },
  { path: "/analytics", labelKey: "analytics", icon: <BarChart3 className="h-4 w-4" /> },
  { path: "/ai-center", labelKey: "aiCenter", icon: <BrainCircuit className="h-4 w-4" /> },
  { path: "/ai-assistant", labelKey: "aiAssistant", icon: <MessageSquare className="h-4 w-4" /> },
  { path: "/reports", labelKey: "reports", icon: <FileText className="h-4 w-4" /> },
  { path: "/history", labelKey: "history", icon: <Clock className="h-4 w-4" /> },
  { path: "/device", labelKey: "device", icon: <Cpu className="h-4 w-4" /> },
  { path: "/settings", labelKey: "settings", icon: <Settings className="h-4 w-4" /> },
];

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const { t } = useI18n();
  const { backendOnline, deviceStatus, lastUpdateAt } = useLiveTelemetry();

  const renderSystemState = () => {
    if (!backendOnline) {
      return {
        label: t.sidebar.backendOffline,
        dot: "bg-rose-400",
        pulse: false,
      };
    }
    if (deviceStatus?.connected) {
      return {
        label: t.sidebar.arduinoConnected,
        dot: "bg-emerald-400",
        pulse: true,
      };
    }
    if (deviceStatus?.status === "reconnecting") {
      return {
        label: t.sidebar.arduinoReconnecting,
        dot: "bg-amber-400",
        pulse: true,
      };
    }
    return {
      label: t.sidebar.arduinoDisconnected,
      dot: "bg-amber-300",
      pulse: false,
    };
  };

  const stateInfo = renderSystemState();
  const formattedTime = lastUpdateAt
    ? new Date(lastUpdateAt).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : t.sidebar.never;

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`eco-sidebar fixed inset-y-0 start-0 z-50 flex h-screen w-64 shrink-0 flex-col justify-between overflow-hidden text-white transition-transform duration-300 lg:sticky lg:top-0 lg:translate-x-0 ${
          mobileOpen
            ? "translate-x-0"
            : "-translate-x-full rtl:translate-x-full lg:rtl:translate-x-0"
        }`}
      >
        {/* Subtle bottom emerald ambient glow */}
        <div
          className="pointer-events-none absolute -bottom-14 start-1/2 h-56 w-56 -translate-x-1/2 rounded-full opacity-30 blur-3xl"
          style={{ background: "radial-gradient(circle, #22C55E 0%, transparent 70%)" }}
        />

        {/* Brand Header */}
        <div className="relative z-10 px-5 pt-6 pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-400/20 bg-white/5 shadow-inner">
                <AirSenseLeafLogo size={34} />
              </div>
              <div>
                <div className="text-lg font-extrabold tracking-tight text-white">
                  {t.brand.name}
                </div>
                <div className="text-[11px] font-medium text-emerald-200/75">
                  {t.brand.tagline}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 lg:hidden"
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 9 Navigation Links */}
        <nav className="relative z-10 flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === "/"}
              onClick={onCloseMobile}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  isActive
                    ? "border border-emerald-400/30 bg-gradient-to-r from-emerald-500/25 to-teal-500/10 text-white shadow-[0_6px_16px_-6px_rgba(16,185,129,0.4)]"
                    : "text-slate-300/85 hover:bg-white/5 hover:text-white"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={
                      isActive ? "text-emerald-300" : "text-slate-400"
                    }
                  >
                    {item.icon}
                  </span>
                  <span className="truncate">{t.nav[item.labelKey]}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Bottom Frosted Status Card */}
        <div className="relative z-10 p-4">
          <div className="rounded-2xl border border-white/12 bg-white/[0.07] p-3.5 backdrop-blur-md shadow-inner">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                {stateInfo.pulse && (
                  <span
                    className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${stateInfo.dot}`}
                  />
                )}
                <span
                  className={`relative inline-flex h-2.5 w-2.5 rounded-full ${stateInfo.dot}`}
                />
              </span>
              <span className="truncate text-xs font-bold text-white">
                {stateInfo.label}
              </span>
            </div>

            <div className="mt-2 border-t border-white/10 pt-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {t.sidebar.lastUpdate}
              </div>
              <div className="mt-0.5 truncate text-[11px] font-medium text-slate-200">
                {formattedTime}
              </div>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
