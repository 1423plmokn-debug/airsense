import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Database,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
} from "lucide-react";
import { apiClient } from "../api/client";
import { useLiveTelemetry } from "../context/TelemetryContext";
import { useI18n } from "../i18n/I18nContext";
import type { AppSettings, SystemHealth } from "../types/telemetry";

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function SettingsPage() {
  const { t, lang, setLang } = useI18n();
  const { updateAppSettings } = useLiveTelemetry();

  const [initialForm, setInitialForm] = useState<AppSettings | null>(null);
  const [form, setForm] = useState<AppSettings | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [geminiModel, setGeminiModel] = useState("gemini-3.5-flash-lite");
  const [health, setHealth] = useState<SystemHealth | null>(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [settingsRes, healthRes] = await Promise.all([
        apiClient.getSettings(),
        apiClient.getSystemHealth(),
      ]);
      setForm(settingsRes.settings);
      setInitialForm(settingsRes.settings);
      setGeminiConfigured(settingsRes.gemini_key_configured);
      setGeminiModel(settingsRes.gemini_model);
      setHealth(healthRes);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to load settings",
      });
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) {
      return;
    }
    setFeedback(null);

    if (form.elevated_ratio_threshold >= form.high_shift_ratio_threshold) {
      setFeedback({
        type: "error",
        text: "elevated_ratio_threshold must be less than high_shift_ratio_threshold.",
      });
      return;
    }

    setSaving(true);
    try {
      const updated = await updateAppSettings({
        ...form,
        workspace_name: form.workspace_name.trim(),
      });
      setForm(updated);
      setInitialForm(updated);
      setFeedback({ type: "success", text: t.settingsPage.savedSuccess });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to save settings",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (initialForm) {
      setForm(initialForm);
      setFeedback(null);
    }
  };

  if (!form) {
    return (
      <div className="eco-card rounded-3xl p-8 text-center text-xs font-semibold text-slate-500">
        ...
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#102A31]">
            {t.settingsPage.title}
          </h1>
          <p className="text-xs font-medium text-slate-500">
            {t.settingsPage.subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleReset}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t.settingsPage.reset}</span>
          </button>

          <button
            type="submit"
            disabled={saving}
            className="eco-tactile-btn inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 px-5 py-2.5 text-xs font-bold text-white disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            <span>
              {saving ? t.settingsPage.saving : t.settingsPage.saveChanges}
            </span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`eco-card flex items-center gap-2 rounded-2xl px-4 py-3 text-xs font-bold ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50/90 text-emerald-800"
              : "border-rose-200 bg-rose-50/90 text-rose-700"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Card 1: Monitoring & Signal Processing */}
      <section className="eco-card rounded-3xl p-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
            <Sliders className="h-5 w-5" />
          </div>
          <h2 className="text-base font-bold text-[#102A31]">
            {t.settingsPage.cardProcessingTitle}
          </h2>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-bold text-slate-600">
              {t.settingsPage.warmupSeconds}
            </label>
            <input
              type="number"
              min={0}
              max={1800}
              value={form.warmup_seconds}
              onChange={(e) =>
                setForm({ ...form, warmup_seconds: Number(e.target.value) })
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#102A31]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600">
              {t.settingsPage.baselineDurationSeconds}
            </label>
            <input
              type="number"
              min={10}
              max={300}
              value={form.baseline_duration_seconds}
              onChange={(e) =>
                setForm({
                  ...form,
                  baseline_duration_seconds: Number(e.target.value),
                })
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#102A31]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600">
              {t.settingsPage.movingAvgWindow}
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={form.moving_avg_window}
              onChange={(e) =>
                setForm({ ...form, moving_avg_window: Number(e.target.value) })
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#102A31]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600">
              {t.settingsPage.elevatedRatioThreshold}
            </label>
            <input
              type="number"
              step="0.05"
              min={1.05}
              max={3.0}
              value={form.elevated_ratio_threshold}
              onChange={(e) =>
                setForm({
                  ...form,
                  elevated_ratio_threshold: Number(e.target.value),
                })
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#102A31]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600">
              {t.settingsPage.highShiftRatioThreshold}
            </label>
            <input
              type="number"
              step="0.05"
              min={1.1}
              max={10.0}
              value={form.high_shift_ratio_threshold}
              onChange={(e) =>
                setForm({
                  ...form,
                  high_shift_ratio_threshold: Number(e.target.value),
                })
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#102A31]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600">
              {t.settingsPage.anomalyConsecutiveCount}
            </label>
            <input
              type="number"
              min={1}
              max={20}
              value={form.anomaly_consecutive_count}
              onChange={(e) =>
                setForm({
                  ...form,
                  anomaly_consecutive_count: Number(e.target.value),
                })
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#102A31]"
            />
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Card 2: Cloud AI Configuration (Read-Safe) */}
        <section className="eco-card rounded-3xl p-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
              <BrainCircuit className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-[#102A31]">
              {t.settingsPage.cardAiTitle}
            </h2>
          </div>

          <div className="mt-4 space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-slate-200/70 bg-white/80 px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-slate-600">
                {t.settingsPage.apiKeyStatus}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-bold ${
                  geminiConfigured
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {geminiConfigured
                  ? t.settingsPage.keyConfigured
                  : t.settingsPage.keyNotConfigured}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200/70 bg-white/80 px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-slate-600">
                {t.settingsPage.activeModel}
              </span>
              <span dir="ltr" className="font-extrabold text-[#102A31]">
                {geminiModel}
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600">
                {t.settingsPage.aiDailyLimit}
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={form.ai_daily_limit}
                onChange={(e) =>
                  setForm({ ...form, ai_daily_limit: Number(e.target.value) })
                }
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#102A31]"
              />
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-indigo-200/70 bg-indigo-50/70 p-3 text-xs font-medium text-indigo-900">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <span>{t.settingsPage.securityNotice}</span>
            </div>
          </div>
        </section>

        {/* Card 3: Workspace, Language & Storage Info */}
        <section className="eco-card rounded-3xl p-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
              <Database className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-[#102A31]">
              {t.settingsPage.cardWorkspaceTitle}
            </h2>
          </div>

          <div className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-600">
                {t.settingsPage.workspaceName}
              </label>
              <input
                type="text"
                maxLength={50}
                required
                value={form.workspace_name}
                onChange={(e) =>
                  setForm({ ...form, workspace_name: e.target.value })
                }
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#102A31]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600">
                {t.settingsPage.languageLabel}
              </label>
              <div className="mt-1.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setLang("en")}
                  className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition ${
                    lang === "en"
                      ? "bg-[#102B31] text-white"
                      : "border border-slate-200 bg-white text-slate-700"
                  }`}
                >
                  {t.settingsPage.langEnglish}
                </button>
                <button
                  type="button"
                  onClick={() => setLang("ar")}
                  className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition ${
                    lang === "ar"
                      ? "bg-[#102B31] text-white"
                      : "border border-slate-200 bg-white text-slate-700"
                  }`}
                >
                  {t.settingsPage.langArabic}
                </button>
              </div>
            </div>

            {health && (
              <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-white/80 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-500">
                    {t.settingsPage.walMode}
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-emerald-700">
                    {health.wal_enabled
                      ? `${t.settingsPage.walEnabled} (${health.wal_mode})`
                      : t.settingsPage.walDisabled}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-500">
                    {t.settingsPage.dbSize}
                  </span>
                  <span dir="ltr" className="font-bold text-[#102A31]">
                    {formatBytes(health.db_size_bytes)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-500">
                    {t.settingsPage.serverUptime}
                  </span>
                  <span dir="ltr" className="font-bold text-[#102A31]">
                    {health.server_uptime_seconds.toFixed(0)}s
                  </span>
                </div>
                <div className="border-t border-slate-100 pt-2">
                  <div className="font-semibold text-slate-500">
                    {t.settingsPage.dbPath}
                  </div>
                  <div
                    dir="ltr"
                    className="mt-0.5 break-all text-[11px] font-medium text-slate-700"
                  >
                    {health.db_path}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </form>
  );
}
