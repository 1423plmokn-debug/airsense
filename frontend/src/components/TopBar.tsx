import { useMemo, useState } from "react";
import { Bell, Check, Globe, Menu, Radio, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useLiveTelemetry } from "../context/TelemetryContext";
import { useI18n } from "../i18n/I18nContext";
import { NAV_ITEMS } from "./Sidebar";

interface TopBarProps {
  onOpenMobileNav: () => void;
}

export function TopBar({ onOpenMobileNav }: TopBarProps) {
  const { t, toggleLang } = useI18n();
  const { unacknowledgedAlerts, acknowledgeAlert, settings } = useLiveTelemetry();
  const navigate = useNavigate();

  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return NAV_ITEMS;
    }
    return NAV_ITEMS.filter((item) =>
      t.nav[item.labelKey].toLowerCase().includes(q)
    );
  }, [query, t]);

  const handleSelectPage = (path: string) => {
    setQuery("");
    setSearchOpen(false);
    navigate(path);
  };

  const stationName = settings?.workspace_name || "AirSense Station";

  return (
    <header className="relative z-30 flex flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-2 sm:px-6">
      {/* Left / Start: Mobile menu button + Command Search */}
      <div className="flex flex-1 items-center gap-3 min-w-[220px]">
        <button
          type="button"
          onClick={onOpenMobileNav}
          className="eco-card flex h-10 w-10 items-center justify-center rounded-xl text-[#102A31] lg:hidden"
          aria-label="Open navigation"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="relative w-full max-w-md">
          <div className="eco-card flex items-center gap-2.5 rounded-full px-4 py-2">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              type="text"
              value={query}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => window.setTimeout(() => setSearchOpen(false), 150)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && searchResults.length > 0) {
                  handleSelectPage(searchResults[0].path);
                } else if (e.key === "Escape") {
                  setSearchOpen(false);
                }
              }}
              placeholder={t.topbar.searchPlaceholder}
              className="w-full bg-transparent text-xs font-medium text-[#102A31] placeholder:text-slate-400 focus:outline-none sm:text-sm"
            />
          </div>

          {searchOpen && (
            <div className="eco-card absolute start-0 end-0 top-full z-50 mt-2 overflow-hidden rounded-2xl p-1.5 shadow-xl">
              {searchResults.length === 0 ? (
                <div className="px-3 py-2 text-xs font-medium text-slate-500">
                  {t.topbar.noSearchResults}
                </div>
              ) : (
                searchResults.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onMouseDown={() => handleSelectPage(item.path)}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start text-xs font-semibold text-[#102A31] transition hover:bg-emerald-500/10"
                  >
                    <span className="text-emerald-600">{item.icon}</span>
                    <span>{t.nav[item.labelKey]}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right / End: Language Toggle, Alerts Bell, Station Chip */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={toggleLang}
          className="eco-card inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold text-[#102A31] transition hover:bg-white"
        >
          <Globe className="h-3.5 w-3.5 text-emerald-600" />
          <span>{t.topbar.toggleLanguage}</span>
        </button>

        {/* Alerts Bell Popover */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setAlertsOpen((v) => !v)}
            className="eco-card relative flex h-10 w-10 items-center justify-center rounded-full text-[#102A31] transition hover:bg-white"
            aria-label={t.topbar.alertsTitle}
          >
            <Bell className="h-4 w-4" />
            {unacknowledgedAlerts.length > 0 && (
              <span className="absolute -top-1 -end-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold text-white shadow">
                {unacknowledgedAlerts.length}
              </span>
            )}
          </button>

          {alertsOpen && (
            <div className="eco-card absolute end-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-2xl p-3 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-200/70 pb-2">
                <span className="text-xs font-bold text-[#102A31]">
                  {t.topbar.alertsTitle}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                  {unacknowledgedAlerts.length}
                </span>
              </div>

              <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                {unacknowledgedAlerts.length === 0 ? (
                  <div className="py-5 text-center text-xs font-medium text-slate-500">
                    {t.topbar.noAlerts}
                  </div>
                ) : (
                  unacknowledgedAlerts.map((alert) => (
                    <div
                      key={alert.id}
                      className="rounded-xl border border-slate-200/80 bg-white/80 p-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            alert.severity === "critical"
                              ? "bg-rose-100 text-rose-700"
                              : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {alert.severity}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(alert.timestamp).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs font-medium text-slate-700">
                        {alert.message}
                      </p>
                      <button
                        type="button"
                        onClick={() => void acknowledgeAlert(alert.id)}
                        className="mt-2 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-700"
                      >
                        <Check className="h-3 w-3" />
                        {t.topbar.acknowledge}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Station Identity Chip */}
        <div className="eco-card flex h-10 items-center gap-2.5 rounded-full px-3.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
            <Radio className="h-3.5 w-3.5" />
          </div>
          <div className="hidden text-start sm:block">
            <div className="max-w-[140px] truncate text-xs font-bold text-[#102A31]">
              {stationName}
            </div>
            <div className="text-[10px] font-medium text-slate-500">
              {t.topbar.stationLabel}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
