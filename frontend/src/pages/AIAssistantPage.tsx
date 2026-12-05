import { useCallback, useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Database,
  MessageSquare,
  Send,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { apiClient } from "../api/client";
import { useI18n } from "../i18n/I18nContext";
import type {
  AiChatMessage,
  AiErrorPayload,
  AnalyticsRange,
  SessionItem,
} from "../types/telemetry";

const RANGES: AnalyticsRange[] = ["1h", "6h", "24h", "7d", "all"];

export function AIAssistantPage() {
  const { t, lang } = useI18n();

  const [scopeMode, setScopeMode] = useState<"range" | "session">("range");
  const [range, setRange] = useState<AnalyticsRange>("24h");
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);

  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [chatError, setChatError] = useState<AiErrorPayload | null>(null);
  const [expandedCtxId, setExpandedCtxId] = useState<number | null>(null);

  const loadInitial = useCallback(async () => {
    const [histRes, sessRes] = await Promise.allSettled([
      apiClient.getAiChatHistory(100, 0),
      apiClient.getSessions(50, 0),
    ]);
    if (histRes.status === "fulfilled") {
      setMessages(histRes.value.messages);
    }
    if (sessRes.status === "fulfilled") {
      setSessions(sessRes.value.sessions);
    }
  }, []);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const submitQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || sending) {
      return;
    }
    setSending(true);
    setChatError(null);

    try {
      const res = await apiClient.sendAiChat(
        scopeMode === "session" && selectedSessionId !== null
          ? { message: trimmed, session_id: selectedSessionId, language: lang }
          : { message: trimmed, range, language: lang }
      );
      if (!res.ok) {
        setChatError(res);
      } else {
        setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
        setInput("");
      }
    } catch (err) {
      setChatError({
        ok: false,
        error_code: "API_ERROR",
        error_detail: err instanceof Error ? err.message : "Request failed",
      });
    } finally {
      setSending(false);
    }
  };

  const handleClearHistory = async () => {
    setClearing(true);
    setChatError(null);
    try {
      await apiClient.clearAiChatHistory();
      setMessages([]);
    } catch (err) {
      setChatError({
        ok: false,
        error_code: "API_ERROR",
        error_detail: err instanceof Error ? err.message : "Failed to clear",
      });
    } finally {
      setClearing(false);
    }
  };

  const quickPrompts = [
    t.aiAssistant.prompt1,
    t.aiAssistant.prompt2,
    t.aiAssistant.prompt3,
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#102A31]">
          {t.aiAssistant.title}
        </h1>
        <p className="text-xs font-medium text-slate-500">
          {t.aiAssistant.subtitle}
        </p>
      </div>

      {/* Context Scope Selector Bar */}
      <section className="eco-card rounded-3xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#102A31]">
              {t.aiAssistant.contextScope}:
            </span>
            <button
              type="button"
              onClick={() => setScopeMode("range")}
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                scopeMode === "range"
                  ? "bg-[#102B31] text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {t.analytics.scopeWindow}
            </button>
            <button
              type="button"
              onClick={() => {
                setScopeMode("session");
                if (selectedSessionId === null && sessions.length > 0) {
                  setSelectedSessionId(sessions[0].id);
                }
              }}
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                scopeMode === "session"
                  ? "bg-[#102B31] text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {t.analytics.scopeSession}
            </button>

            {scopeMode === "range" ? (
              <div className="flex items-center gap-1 rounded-full bg-slate-100 p-1">
                {RANGES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRange(r)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      range === r ? "bg-[#102B31] text-white" : "text-slate-600"
                    }`}
                  >
                    {r === "all" ? t.analytics.rangeAll : r}
                  </button>
                ))}
              </div>
            ) : (
              <select
                value={selectedSessionId ?? ""}
                onChange={(e) =>
                  setSelectedSessionId(
                    e.target.value ? Number(e.target.value) : null
                  )
                }
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#102A31]"
              >
                <option value="">{t.analytics.selectSessionPlaceholder}</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    #{s.id} — {new Date(s.started_at).toLocaleString()} (
                    {s.readings_count})
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="button"
            disabled={clearing || messages.length === 0}
            onClick={() => void handleClearHistory()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>
              {clearing ? t.aiAssistant.clearing : t.aiAssistant.clearHistory}
            </span>
          </button>
        </div>

        {/* Quick Bilingual Prompt Chips */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3">
          <span className="text-[11px] font-bold text-slate-500">
            {t.aiAssistant.quickPromptsLabel}:
          </span>
          {quickPrompts.map((promptText, i) => (
            <button
              key={i}
              type="button"
              disabled={sending}
              onClick={() => void submitQuestion(promptText)}
              className="rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-1 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
            >
              {promptText}
            </button>
          ))}
        </div>
      </section>

      {/* Engineering Chat Interface */}
      <section className="eco-card flex flex-col rounded-3xl p-5">
        <div className="min-h-[320px] max-h-[480px] space-y-3 overflow-y-auto pe-1">
          {messages.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center">
              <MessageSquare className="h-8 w-8 text-slate-400" />
              <div className="mt-2 text-sm font-bold text-[#102A31]">
                {t.aiAssistant.emptyChatTitle}
              </div>
              <div className="mt-1 text-xs font-medium text-slate-500">
                {t.aiAssistant.emptyChatSubtitle}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === "user";
              const ctx = msg.context_window;
              const isExpanded = expandedCtxId === msg.id;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    isUser ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed shadow-sm ${
                      isUser
                        ? "bg-[#102B31] text-white"
                        : "border border-slate-200/80 bg-white/95 text-[#102A31]"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-4 text-[10px] font-bold opacity-75">
                      <span>
                        {isUser
                          ? t.aiAssistant.userLabel
                          : t.aiAssistant.assistantLabel}
                      </span>
                      <span>
                        {new Date(msg.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <div className="whitespace-pre-wrap font-medium">
                      {msg.content}
                    </div>

                    {!isUser && ctx && (
                      <div className="mt-2 border-t border-slate-200/70 pt-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCtxId(isExpanded ? null : msg.id)
                          }
                          className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700"
                        >
                          <Database className="h-3 w-3" />
                          <span>
                            {t.aiAssistant.dataContextBadge}:{" "}
                            {String(ctx.scope ?? "sqlite")} (
                            {String(ctx.readings_count ?? 0)})
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                        {isExpanded && (
                          <pre
                            dir="ltr"
                            className="mt-2 max-h-48 overflow-auto rounded-xl bg-slate-900 p-2.5 text-[10px] text-emerald-200"
                          >
                            {JSON.stringify(ctx, null, 2)}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Explicit Error Card (never inserts fake assistant reply) */}
        {chatError && (
          <div className="mt-3 rounded-2xl border border-rose-300 bg-rose-50/95 p-3.5 text-xs text-rose-900">
            <div className="flex items-center gap-2 font-extrabold text-rose-700">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                {t.aiAssistant.errorTitle} —{" "}
                <span dir="ltr">[{chatError.error_code}]</span>
              </span>
            </div>
            <p className="mt-1 font-medium text-rose-800">
              {chatError.error_detail}
            </p>
          </div>
        )}

        {/* Chat Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(input);
          }}
          className="mt-4 flex items-center gap-2.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
            placeholder={t.aiAssistant.inputPlaceholder}
            className="flex-1 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-semibold text-[#102A31] placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none sm:text-sm"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="eco-tactile-btn inline-flex items-center gap-2 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 px-5 py-3 text-xs font-bold text-white disabled:opacity-50"
          >
            <Send className="h-4 w-4 rtl:rotate-180" />
            <span>{sending ? t.aiAssistant.sending : t.aiAssistant.send}</span>
          </button>
        </form>
      </section>
    </div>
  );
}
