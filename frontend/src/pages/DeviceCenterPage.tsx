import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Cpu,
  Plug,
  RefreshCw,
  SlidersHorizontal,
  Unplug,
  Usb,
} from "lucide-react";
import { apiClient } from "../api/client";
import { useLiveTelemetry } from "../context/TelemetryContext";
import { useI18n } from "../i18n/I18nContext";
import type { SerialPortInfo } from "../types/telemetry";

function formatUptime(uptimeMs: number | null): string {
  if (uptimeMs === null || uptimeMs < 0) {
    return "—";
  }
  const totalSec = Math.floor(uptimeMs / 1000);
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

export function DeviceCenterPage() {
  const { t } = useI18n();
  const {
    deviceStatus,
    calibrationProgress,
    actionBusy,
    actionError,
    clearActionError,
    connectSerial,
    disconnectSerial,
    calibrateBaseline,
  } = useLiveTelemetry();

  const [ports, setPorts] = useState<SerialPortInfo[]>([]);
  const [selectedPort, setSelectedPort] = useState<string>("");
  const [baudrate, setBaudrate] = useState<number>(115200);
  const [scanning, setScanning] = useState<boolean>(false);

  const loadPorts = useCallback(async () => {
    setScanning(true);
    try {
      const res = await apiClient.getDevicePorts();
      setPorts(res.ports);
      setSelectedPort((prev) => {
        if (prev && res.ports.some((p) => p.device === prev)) {
          return prev;
        }
        const ch340 = res.ports.find((p) => p.is_ch340);
        return ch340?.device ?? res.ports[0]?.device ?? "";
      });
    } catch {
      setPorts([]);
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void loadPorts();
  }, [loadPorts]);

  const connected = Boolean(deviceStatus?.connected);
  const isWarmingUp = Boolean(deviceStatus?.warmup.is_warming_up);
  const isCalibrating = Boolean(
    deviceStatus?.baseline.calibrating ||
      calibrationProgress?.status === "calibrating"
  );
  const calPct =
    calibrationProgress?.progress_pct ??
    deviceStatus?.baseline.progress_pct ??
    0;

  const selectedPortInfo = ports.find((p) => p.device === selectedPort) ?? null;

  const mqStateLabel = !connected
    ? t.status.disconnected
    : isWarmingUp
      ? `${t.status.warming_up} (${deviceStatus?.warmup.remaining_seconds ?? 0}s)`
      : isCalibrating
        ? t.status.calibrating
        : deviceStatus?.baseline.calibrated
          ? t.status.calibrated
          : t.status.uncalibrated;

  const dhtStateLabel = !connected
    ? t.status.noData
    : deviceStatus?.sensor_health.dht11_ok === true
      ? t.status.ok
      : deviceStatus?.sensor_health.dht11_ok === false
        ? t.status.readError
        : t.status.noData;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#102A31]">
          {t.device.title}
        </h1>
        <p className="text-xs font-medium text-slate-500">
          {t.device.subtitle}
        </p>
      </div>

      {actionError && (
        <div className="eco-card flex items-center justify-between gap-3 rounded-2xl border-rose-200 bg-rose-50/90 px-4 py-3 text-xs font-semibold text-rose-700">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={clearActionError}
            className="rounded-lg px-2 py-0.5 hover:bg-rose-100"
          >
            OK
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Windows Serial Connection Card */}
        <section className="eco-card rounded-3xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <Usb className="h-5 w-5" />
              </div>
              <h2 className="text-base font-bold text-[#102A31]">
                {t.device.serialCardTitle}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => void loadPorts()}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#102A31] shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`}
              />
              <span>{t.device.refreshPorts}</span>
            </button>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-600">
                  {t.device.comPortLabel}
                </label>
                {selectedPortInfo?.is_ch340 && (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                    {t.device.ch340Badge}
                  </span>
                )}
              </div>

              <select
                value={selectedPort}
                onChange={(e) => setSelectedPort(e.target.value)}
                disabled={connected || ports.length === 0}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-[#102A31] shadow-sm focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              >
                {ports.length === 0 ? (
                  <option value="">{t.device.noPortsFound}</option>
                ) : (
                  ports.map((p) => (
                    <option key={p.device} value={p.device}>
                      {p.device} — {p.description}
                      {p.is_ch340 ? ` (${t.device.ch340Badge})` : ""}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-600">
                {t.device.baudRateLabel}
              </label>
              <select
                value={baudrate}
                onChange={(e) => setBaudrate(Number(e.target.value))}
                disabled={connected}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-[#102A31] shadow-sm focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              >
                <option value={115200}>115200</option>
                <option value={9600}>9600</option>
              </select>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                disabled={connected || !selectedPort || actionBusy}
                onClick={() => void connectSerial(selectedPort, baudrate)}
                className="eco-tactile-btn inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-3 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plug className="h-4 w-4" />
                <span>{actionBusy ? t.device.connecting : t.device.connect}</span>
              </button>

              <button
                type="button"
                disabled={!connected || actionBusy}
                onClick={() => void disconnectSerial()}
                className="eco-tactile-btn inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-rose-500 to-rose-600 px-4 py-3 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Unplug className="h-4 w-4" />
                <span>{t.device.disconnect}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Hardware & Sensor Diagnostics Card */}
        <section className="eco-card rounded-3xl p-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
              <Cpu className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-[#102A31]">
              {t.device.diagnosticsTitle}
            </h2>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-white/80 p-3 border border-slate-200/70">
              <div className="text-slate-500 font-semibold">
                {t.device.fieldConnectionState}
              </div>
              <div className="mt-1 font-extrabold text-[#102A31]">
                {deviceStatus
                  ? t.status[deviceStatus.status]
                  : t.status.disconnected}
              </div>
            </div>

            <div className="rounded-xl bg-white/80 p-3 border border-slate-200/70">
              <div className="text-slate-500 font-semibold">
                {t.device.fieldActivePort}
              </div>
              <div className="mt-1 font-extrabold text-[#102A31]">
                {deviceStatus?.port ?? "—"}
              </div>
            </div>

            <div className="rounded-xl bg-white/80 p-3 border border-slate-200/70">
              <div className="text-slate-500 font-semibold">
                {t.device.fieldFirmware}
              </div>
              <div className="mt-1 font-extrabold text-[#102A31]">
                {deviceStatus?.firmware_version ?? "—"}
              </div>
            </div>

            <div className="rounded-xl bg-white/80 p-3 border border-slate-200/70">
              <div className="text-slate-500 font-semibold">
                {t.device.fieldUptime}
              </div>
              <div dir="ltr" className="mt-1 font-extrabold text-[#102A31]">
                {formatUptime(deviceStatus?.uptime_ms ?? null)}
              </div>
            </div>

            <div className="rounded-xl bg-white/80 p-3 border border-slate-200/70">
              <div className="text-slate-500 font-semibold">
                {t.device.fieldDhtHealth}
              </div>
              <div className="mt-1 font-extrabold text-[#102A31]">
                {dhtStateLabel}
              </div>
            </div>

            <div className="rounded-xl bg-white/80 p-3 border border-slate-200/70">
              <div className="text-slate-500 font-semibold">
                {t.device.fieldMqState}
              </div>
              <div className="mt-1 font-extrabold text-[#102A31]">
                {mqStateLabel}
              </div>
            </div>

            <div className="rounded-xl bg-white/80 p-3 border border-slate-200/70">
              <div className="text-slate-500 font-semibold">
                {t.device.fieldPacketSeq}
              </div>
              <div className="mt-1 font-extrabold text-[#102A31]">
                {deviceStatus?.last_reading?.seq ?? "—"}
              </div>
            </div>

            <div className="rounded-xl bg-white/80 p-3 border border-slate-200/70">
              <div className="text-slate-500 font-semibold">
                {t.device.fieldErrorCount}
              </div>
              <div className="mt-1 font-extrabold text-[#102A31]">
                {deviceStatus?.error_count ?? 0}
              </div>
            </div>
          </div>

          {deviceStatus?.last_error && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-xs font-medium text-amber-900">
              <span className="font-bold">{t.device.lastErrorLabel}: </span>
              {deviceStatus.last_error}
            </div>
          )}
        </section>
      </div>

      {/* Baseline Calibration Card */}
      <section className="eco-card rounded-3xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
                <SlidersHorizontal className="h-5 w-5" />
              </div>
              <h2 className="text-base font-bold text-[#102A31]">
                {t.device.calibrationTitle}
              </h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              {t.device.calibrationDesc}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-3 text-center">
            <div className="text-[11px] font-semibold text-slate-500">
              {t.device.currentBaseline}
            </div>
            <div className="mt-0.5 text-xl font-extrabold text-[#102A31]">
              {deviceStatus?.baseline.baseline_value !== null &&
              deviceStatus?.baseline.baseline_value !== undefined
                ? deviceStatus.baseline.baseline_value
                : t.status.notCalibrated}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-4">
          <button
            type="button"
            disabled={!connected || isWarmingUp || isCalibrating || actionBusy}
            onClick={() => void calibrateBaseline()}
            className="eco-tactile-btn inline-flex items-center gap-2 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 px-5 py-3 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>
              {isCalibrating
                ? t.device.calibratingNow
                : t.device.startCalibration}
            </span>
          </button>

          <div className="min-w-[200px] flex-1">
            <div className="flex justify-between text-xs font-bold text-slate-600">
              <span>{t.live.calibrationProgress}</span>
              <span dir="ltr">{calPct.toFixed(1)}%</span>
            </div>
            <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-500 transition-all duration-500"
                style={{ width: `${calPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
