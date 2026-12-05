import type {
  AiAnalysisRecord,
  AiAnalyzeResponse,
  AiChatMessage,
  AiChatResponse,
  AiStatusResponse,
  AiTestConnectionResponse,
  AlertItem,
  AnalyticsRange,
  AnalyticsSummary,
  AppSettings,
  CalibrationProgressEvent,
  DeviceStatus,
  Reading,
  ReportHistoryRecord,
  ReportPreview,
  SerialPortInfo,
  SessionCompareResponse,
  SessionDetail,
  SessionItem,
  SessionStatusFilter,
  SettingsResponse,
  SystemHealth,
  TrendRange,
} from "../types/telemetry";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as { detail?: string };
      if (payload?.detail) {
        detail = payload.detail;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

export const apiClient = {
  getDevicePorts: () =>
    requestJson<{ ports: SerialPortInfo[] }>("/api/device/ports"),

  getDeviceStatus: () => requestJson<DeviceStatus>("/api/device/status"),

  connectDevice: (port: string, baudrate = 115200) =>
    requestJson<DeviceStatus>("/api/device/connect", {
      method: "POST",
      body: JSON.stringify({ port, baudrate }),
    }),

  disconnectDevice: () =>
    requestJson<DeviceStatus>("/api/device/disconnect", {
      method: "POST",
    }),

  calibrateBaseline: () =>
    requestJson<CalibrationProgressEvent>("/api/device/calibrate-baseline", {
      method: "POST",
    }),

  getLatestReading: () =>
    requestJson<{ reading: Reading | null }>("/api/readings/latest"),

  getReadingsTrend: (range: TrendRange) =>
    requestJson<{ range: TrendRange; count: number; points: Reading[] }>(
      `/api/readings/trend?range=${encodeURIComponent(range)}`
    ),

  getSessions: (
    limit = 20,
    offset = 0,
    filters?: {
      startDate?: string;
      endDate?: string;
      status?: SessionStatusFilter;
    }
  ) => {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    if (filters?.startDate) {
      params.set("start_date", filters.startDate);
    }
    if (filters?.endDate) {
      params.set("end_date", filters.endDate);
    }
    if (filters?.status) {
      params.set("status", filters.status);
    }
    return requestJson<{ sessions: SessionItem[] }>(
      `/api/sessions?${params.toString()}`
    );
  },

  getSessionDetail: (sessionId: number) =>
    requestJson<{ session: SessionDetail }>(`/api/sessions/${sessionId}`),

  getSessionReadings: (sessionId: number, limit = 50, offset = 0) =>
    requestJson<{
      session_id: number;
      total: number;
      limit: number;
      offset: number;
      readings: Reading[];
    }>(`/api/sessions/${sessionId}/readings?limit=${limit}&offset=${offset}`),

  getAnalyticsSummary: (options: {
    sessionId?: number | null;
    range?: AnalyticsRange;
  }) => {
    const params = new URLSearchParams();
    if (options.sessionId !== undefined && options.sessionId !== null) {
      params.set("session_id", String(options.sessionId));
    } else if (options.range) {
      params.set("range", options.range);
    }
    return requestJson<AnalyticsSummary>(
      `/api/analytics/summary?${params.toString()}`
    );
  },

  compareSessions: (sessionA: number, sessionB: number) =>
    requestJson<SessionCompareResponse>(
      `/api/analytics/compare?session_a=${sessionA}&session_b=${sessionB}`
    ),

  startSession: (notes?: string) =>
    requestJson<{ session: SessionItem }>("/api/sessions/start", {
      method: "POST",
      body: JSON.stringify(notes ? { notes } : {}),
    }),

  stopSession: (sessionId?: number) =>
    requestJson<{ session: SessionItem }>("/api/sessions/stop", {
      method: "POST",
      body: JSON.stringify(sessionId ? { session_id: sessionId } : {}),
    }),

  getAlerts: (options?: {
    sessionId?: number;
    unacknowledgedOnly?: boolean;
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    if (options?.sessionId !== undefined) {
      params.set("session_id", String(options.sessionId));
    }
    if (options?.unacknowledgedOnly) {
      params.set("unacknowledged_only", "true");
    }
    if (options?.limit !== undefined) {
      params.set("limit", String(options.limit));
    }
    const qs = params.toString();
    return requestJson<{ alerts: AlertItem[]; total: number }>(
      `/api/alerts${qs ? `?${qs}` : ""}`
    );
  },

  acknowledgeAlert: (alertId: number) =>
    requestJson<{ alert: AlertItem }>(`/api/alerts/${alertId}/acknowledge`, {
      method: "POST",
    }),

  getSettings: () => requestJson<SettingsResponse>("/api/settings"),

  updateSettings: (updates: Partial<AppSettings>) =>
    requestJson<{ settings: AppSettings; gemini_key_configured: boolean }>(
      "/api/settings",
      {
        method: "PUT",
        body: JSON.stringify(updates),
      }
    ),

  getSystemHealth: () => requestJson<SystemHealth>("/api/system/health"),

  getAiStatus: () => requestJson<AiStatusResponse>("/api/ai/status"),

  testAiConnection: () =>
    requestJson<AiTestConnectionResponse>("/api/ai/test-connection", {
      method: "POST",
    }),

  runAiAnalysis: (payload: {
    session_id?: number | null;
    range?: AnalyticsRange;
    language: "en" | "ar";
  }) =>
    requestJson<AiAnalyzeResponse>("/api/ai/analyze", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getAiAnalyses: (limit = 50, offset = 0) =>
    requestJson<{ analyses: AiAnalysisRecord[] }>(
      `/api/ai/analyses?limit=${limit}&offset=${offset}`
    ),

  getLatestAiAnalysis: () =>
    requestJson<{ analysis: AiAnalysisRecord | null }>("/api/ai/analyses/latest"),

  sendAiChat: (payload: {
    message: string;
    session_id?: number | null;
    range?: AnalyticsRange;
    language: "en" | "ar";
  }) =>
    requestJson<AiChatResponse>("/api/ai/chat", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getAiChatHistory: (limit = 100, offset = 0) =>
    requestJson<{ messages: AiChatMessage[] }>(
      `/api/ai/chat/history?limit=${limit}&offset=${offset}`
    ),

  clearAiChatHistory: () =>
    requestJson<{ deleted_count: number }>("/api/ai/chat/history", {
      method: "DELETE",
    }),

  getReportPreview: (options: {
    sessionId?: number | null;
    range?: AnalyticsRange;
  }) => {
    const params = new URLSearchParams();
    if (options.sessionId !== undefined && options.sessionId !== null) {
      params.set("session_id", String(options.sessionId));
    } else if (options.range) {
      params.set("range", options.range);
    }
    return requestJson<ReportPreview>(`/api/reports/preview?${params.toString()}`);
  },

  getReportHistory: (limit = 50, offset = 0) =>
    requestJson<{ reports: ReportHistoryRecord[] }>(
      `/api/reports/history?limit=${limit}&offset=${offset}`
    ),

  downloadReportExport: async (
    format: "pdf" | "csv",
    options: { sessionId?: number | null; range?: AnalyticsRange }
  ): Promise<string> => {
    const params = new URLSearchParams();
    if (options.sessionId !== undefined && options.sessionId !== null) {
      params.set("session_id", String(options.sessionId));
    } else if (options.range) {
      params.set("range", options.range);
    }
    const response = await fetch(
      `/api/reports/export/${format}?${params.toString()}`
    );
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errBody = (await response.json()) as {
          error_code?: string;
          detail?: string;
        };
        if (errBody.error_code && errBody.detail) {
          detail = `[${errBody.error_code}] ${errBody.detail}`;
        } else if (errBody.detail) {
          detail = errBody.detail;
        }
      } catch {
        // ignore non-JSON body
      }
      throw new ApiError(response.status, detail);
    }

    const disposition = response.headers.get("content-disposition") ?? "";
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] ?? `airsense_report.${format}`;

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
    return filename;
  },
};
