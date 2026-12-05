import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Filter,
  RotateCcw,
  X,
} from "lucide-react";
import { apiClient } from "../api/client";
import { useI18n } from "../i18n/I18nContext";
import type {
  AlertItem,
  Reading,
  SessionDetail,
  SessionItem,
  SessionStatusFilter,
} from "../types/telemetry";

const READINGS_PAGE_SIZE = 50;

function formatSessionDuration(startedAt: string, endedAt: string | null, ongoingLabel: string): string {
  if (!endedAt) {
    return ongoingLabel;
  }
  const startMs = new Date(startedAt).getTime();
  const endMs = new Date(endedAt).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
    return "—";
  }
  const totalSec = Math.floor((endMs - startMs) / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}h ${m}m ${s}s`;
  }
  if (m > 0) {
    return `${m}m ${s}s`;
  }
  return `${s}s`;
}

export function HistoryPage() {
  const { t } = useI18n();

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [statusFilter, setStatusFilter] = useState<SessionStatusFilter>("");

  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [detailAlerts, setDetailAlerts] = useState<AlertItem[]>([]);
  const [detailReadings, setDetailReadings] = useState<Reading[]>([]);
  const [readingsTotal, setReadingsTotal] = useState(0);
  const [readingsOffset, setReadingsOffset] = useState(0);
  const [detailLoading, setDetailLoading] = useState(false);

  const fetchSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getSessions(100, 0, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        status: statusFilter || undefined,
      });
      setSessions(res.sessions);
    } catch {
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, statusFilter]);

  useEffect(() => {
    void fetchSessions();
  }, [fetchSessions]);

  const loadSessionInspection = useCallback(
    async (sessionId: number, offset = 0) => {
      setSelectedId(sessionId);
      setDetailLoading(true);
      setReadingsOffset(offset);
      try {
        const [detailRes, alertsRes, readingsRes] = await Promise.all([
          apiClient.getSessionDetail(sessionId),
          apiClient.getAlerts({ sessionId, limit: 100 }),
          apiClient.getSessionReadings(sessionId, READINGS_PAGE_SIZE, offset),
        ]);
        setDetail(detailRes.session);
        setDetailAlerts(alertsRes.alerts);
        setDetailReadings(readingsRes.readings);
        setReadingsTotal(readingsRes.total);
      } catch {
        setDetail(null);
        setDetailAlerts([]);
        setDetailReadings([]);
        setReadingsTotal(0);
      } finally {
        setDetailLoading(false);
      }
    },
    []
  );

  const handleResetFilters = () => {
    setStartDate("");
    setEndDate("");
    setStatusFilter("");
  };

  const pageStart = readingsTotal === 0 ? 0 : readingsOffset + 1;
  const pageEnd = Math.min(readingsTotal, readingsOffset + detailReadings.length);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#102A31]">
          {t.history.title}
        </h1>
        <p className="text-xs font-medium text-slate-500">{t.history.subtitle}</p>
      </div>

      {/* Filter Bar */}
      <section className="eco-card rounded-3xl p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-2 self-center pe-2 text-xs font-bold text-[#102A31]">
            <Filter className="h-4 w-4 text-emerald-600" />
          </div>

          <div className="min-w-[150px] flex-1">
            <label className="block text-[11px] font-bold text-slate-500">
              {t.history.dateFrom}
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#102A31] focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="min-w-[150px] flex-1">
            <label className="block text-[11px] font-bold text-slate-500">
              {t.history.dateTo}
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#102A31] focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="min-w-[150px] flex-1">
            <label className="block text-[11px] font-bold text-slate-500">
              {t.history.statusFilter}
            </label>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as SessionStatusFilter)
              }
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#102A31] focus:border-emerald-500 focus:outline-none"
            >
              <option value="">{t.history.statusAll}</option>
              <option value="active">{t.status.active}</option>
              <option value="completed">{t.status.completed}</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm transition hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t.history.resetFilters}</span>
          </button>
        </div>
      </section>

      {/* Sessions Table */}
      <section className="eco-card rounded-3xl p-5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-[#102A31]">
            <Clock className="h-4 w-4" />
          </div>
          <h2 className="text-sm font-bold text-[#102A31]">{t.history.title}</h2>
        </div>

        <div className="mt-3 overflow-x-auto">
          {sessions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 py-10 text-center">
              <div className="text-sm font-bold text-[#102A31]">
                {loading ? "..." : t.history.emptyTitle}
              </div>
              <div className="mt-1 text-xs font-medium text-slate-500">
                {t.history.emptySubtitle}
              </div>
            </div>
          ) : (
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 text-slate-500">
                  <th className="py-2.5 pe-3 text-start font-semibold">{t.history.colId}</th>
                  <th className="py-2.5 pe-3 text-start font-semibold">{t.history.colStartTime}</th>
                  <th className="py-2.5 pe-3 text-start font-semibold">{t.history.colDuration}</th>
                  <th className="py-2.5 pe-3 text-start font-semibold">{t.history.colReadings}</th>
                  <th className="py-2.5 pe-3 text-start font-semibold">{t.history.colAvgTemp}</th>
                  <th className="py-2.5 pe-3 text-start font-semibold">{t.history.colAvgHum}</th>
                  <th className="py-2.5 pe-3 text-start font-semibold">{t.history.colAvgMq}</th>
                  <th className="py-2.5 pe-3 text-start font-semibold">{t.history.colBaseline}</th>
                  <th className="py-2.5 pe-3 text-start font-semibold">{t.history.colAlerts}</th>
                  <th className="py-2.5 pe-3 text-start font-semibold">{t.history.colStatus}</th>
                  <th className="py-2.5 text-end font-semibold">{t.history.colAction}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => void loadSessionInspection(s.id, 0)}
                    className={`cursor-pointer transition hover:bg-emerald-50/50 ${
                      selectedId === s.id ? "bg-emerald-50/70" : ""
                    }`}
                  >
                    <td className="py-2.5 pe-3 font-bold text-[#102A31]">#{s.id}</td>
                    <td className="py-2.5 pe-3 whitespace-nowrap font-medium text-slate-700">
                      {new Date(s.started_at).toLocaleString()}
                    </td>
                    <td dir="ltr" className="py-2.5 pe-3 whitespace-nowrap font-medium text-slate-600">
                      {formatSessionDuration(s.started_at, s.ended_at, t.history.ongoing)}
                    </td>
                    <td className="py-2.5 pe-3 font-semibold">{s.readings_count}</td>
                    <td className="py-2.5 pe-3 font-semibold">
                      {s.avg_temp !== null ? s.avg_temp.toFixed(1) : "—"}
                    </td>
                    <td className="py-2.5 pe-3 font-semibold">
                      {s.avg_hum !== null ? `${s.avg_hum.toFixed(0)}%` : "—"}
                    </td>
                    <td className="py-2.5 pe-3 font-semibold">
                      {s.avg_mq_raw !== null ? Math.round(s.avg_mq_raw) : "—"}
                    </td>
                    <td className="py-2.5 pe-3 font-semibold">
                      {s.baseline_value !== null ? s.baseline_value.toFixed(1) : "—"}
                    </td>
                    <td className="py-2.5 pe-3 font-semibold">
                      {s.alerts_count ?? 0}
                    </td>
                    <td className="py-2.5 pe-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          s.status === "active"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {s.status === "active" ? t.status.active : t.status.completed}
                      </span>
                    </td>
                    <td className="py-2.5 text-end">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void loadSessionInspection(s.id, 0);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#102B31] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-800"
                      >
                        <Eye className="h-3 w-3" />
                        <span>{t.history.inspect}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Session Inspection Panel */}
      {selectedId !== null && (
        <section className="eco-card rounded-3xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-[#102A31]">
                {t.history.detailTitle} #{selectedId}
              </h3>
              {detail?.notes && (
                <p className="mt-0.5 text-xs font-medium text-slate-500">
                  {t.history.notesLabel}: {detail.notes}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t.history.closeDetail}</span>
            </button>
          </div>

          {detailLoading && !detail ? (
            <div className="py-6 text-center text-xs font-medium text-slate-500">...</div>
          ) : detail ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-slate-200/70 bg-white/80 p-3 text-xs">
                  <div className="text-slate-500 font-semibold">{t.history.colAvgTemp}</div>
                  <div className="mt-1 font-extrabold text-emerald-700">
                    {detail.avg_temp !== null ? `${detail.avg_temp.toFixed(1)} °C` : "—"}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    {detail.min_temp ?? "—"} .. {detail.max_temp ?? "—"}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200/70 bg-white/80 p-3 text-xs">
                  <div className="text-slate-500 font-semibold">{t.history.colAvgHum}</div>
                  <div className="mt-1 font-extrabold text-sky-700">
                    {detail.avg_hum !== null ? `${detail.avg_hum.toFixed(0)} %` : "—"}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    {detail.min_hum ?? "—"} .. {detail.max_hum ?? "—"}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200/70 bg-white/80 p-3 text-xs">
                  <div className="text-slate-500 font-semibold">{t.history.colAvgMq}</div>
                  <div className="mt-1 font-extrabold text-orange-600">
                    {detail.avg_mq_filtered !== null
                      ? detail.avg_mq_filtered.toFixed(1)
                      : "—"}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    Raw: {detail.min_mq_raw ?? "—"} .. {detail.max_mq_raw ?? "—"}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200/70 bg-white/80 p-3 text-xs">
                  <div className="text-slate-500 font-semibold">{t.history.colAlerts}</div>
                  <div className="mt-1 font-extrabold text-[#102A31]">
                    {detail.alerts_count}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    {t.history.colBaseline}: {detail.baseline_value ?? "—"}
                  </div>
                </div>
              </div>

              {/* Alerts list for this session */}
              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#102A31]">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                  <span>{t.history.alertsSection}</span>
                </h4>
                {detailAlerts.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3 text-xs text-slate-500">
                    {t.history.noSessionAlerts}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {detailAlerts.map((a) => (
                      <div
                        key={a.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              a.severity === "critical"
                                ? "bg-rose-100 text-rose-700"
                                : "bg-amber-100 text-amber-700"
                            }`}
                          >
                            {a.severity}
                          </span>
                          <span className="font-semibold text-slate-700">{a.message}</span>
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {new Date(a.timestamp).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Paginated Readings Table */}
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#102A31]">
                    {t.history.readingsSection}
                  </h4>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>
                      {t.history.pageSummary} {pageStart}-{pageEnd} {t.history.of} {readingsTotal}
                    </span>
                    <button
                      type="button"
                      disabled={readingsOffset === 0 || detailLoading}
                      onClick={() =>
                        void loadSessionInspection(
                          selectedId,
                          Math.max(0, readingsOffset - READINGS_PAGE_SIZE)
                        )
                      }
                      className="rounded-lg border border-slate-200 bg-white p-1 disabled:opacity-40"
                      aria-label={t.history.prevPage}
                    >
                      <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                    </button>
                    <button
                      type="button"
                      disabled={
                        readingsOffset + READINGS_PAGE_SIZE >= readingsTotal ||
                        detailLoading
                      }
                      onClick={() =>
                        void loadSessionInspection(
                          selectedId,
                          readingsOffset + READINGS_PAGE_SIZE
                        )
                      }
                      className="rounded-lg border border-slate-200 bg-white p-1 disabled:opacity-40"
                      aria-label={t.history.nextPage}
                    >
                      <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
                    </button>
                  </div>
                </div>

                {detailReadings.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-xs text-slate-500">
                    {t.history.noSessionReadings}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pe-3 text-start font-semibold">{t.history.colTimestamp}</th>
                          <th className="py-2 pe-3 text-start font-semibold">{t.history.colSeq}</th>
                          <th className="py-2 pe-3 text-start font-semibold">{t.history.colTempRaw}</th>
                          <th className="py-2 pe-3 text-start font-semibold">{t.history.colHumRaw}</th>
                          <th className="py-2 pe-3 text-start font-semibold">{t.history.colMqRaw}</th>
                          <th className="py-2 pe-3 text-start font-semibold">{t.history.colMqFiltered}</th>
                          <th className="py-2 pe-3 text-start font-semibold">{t.history.colRatio}</th>
                          <th className="py-2 text-start font-semibold">{t.history.colIndicator}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detailReadings.map((r) => (
                          <tr key={r.id} className="text-[#102A31]">
                            <td className="py-1.5 pe-3 whitespace-nowrap text-slate-600">
                              {new Date(r.timestamp).toLocaleTimeString()}
                            </td>
                            <td className="py-1.5 pe-3 font-medium">{r.seq}</td>
                            <td className="py-1.5 pe-3">
                              {r.dht_ok && r.temp_raw !== null
                                ? `${r.temp_raw.toFixed(1)}°C`
                                : t.status.dhtError}
                            </td>
                            <td className="py-1.5 pe-3">
                              {r.dht_ok && r.hum_raw !== null
                                ? `${r.hum_raw.toFixed(0)}%`
                                : t.status.dhtError}
                            </td>
                            <td className="py-1.5 pe-3 font-semibold">{r.mq_raw}</td>
                            <td className="py-1.5 pe-3 font-semibold text-orange-600">
                              {r.mq_filtered.toFixed(1)}
                            </td>
                            <td dir="ltr" className="py-1.5 pe-3 font-semibold">
                              {r.baseline_ratio !== null ? `${r.baseline_ratio.toFixed(3)}x` : "—"}
                            </td>
                            <td className="py-1.5">
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold">
                                {t.status[r.indicator_status]}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </section>
      )}
    </div>
  );
}
