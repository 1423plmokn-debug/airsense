export type IndicatorStatus =
  | "warming_up"
  | "uncalibrated"
  | "normal"
  | "elevated"
  | "high_shift";

export type ConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting";

export type TrendRange = "1h" | "6h" | "24h" | "7d";
export type AnalyticsRange = "1h" | "6h" | "24h" | "7d" | "all";
export type SessionStatusFilter = "" | "active" | "completed";

export interface SerialPortInfo {
  device: string;
  description: string;
  hwid: string;
  is_ch340: boolean;
}

export interface Reading {
  id: number;
  session_id: number | null;
  timestamp: string;
  seq: number;
  uptime_ms: number;
  temp_raw: number | null;
  hum_raw: number | null;
  dht_ok: boolean;
  mq_raw: number;
  mq_filtered: number;
  baseline_ratio: number | null;
  indicator_status: IndicatorStatus;
  is_warming_up: boolean;
}

export interface AlertItem {
  id: number;
  session_id: number | null;
  timestamp: string;
  alert_type: string;
  severity: string;
  message: string;
  mq_value: number;
  baseline_ratio: number | null;
  temp_context: number | null;
  hum_context: number | null;
  acknowledged: boolean;
}

export interface SessionItem {
  id: number;
  started_at: string;
  ended_at: string | null;
  status: "active" | "completed" | string;
  baseline_value: number | null;
  readings_count: number;
  avg_temp: number | null;
  avg_hum: number | null;
  avg_mq_raw: number | null;
  notes: string | null;
  alerts_count?: number;
}

export interface SessionDetail extends SessionItem {
  alerts_count: number;
  min_temp: number | null;
  max_temp: number | null;
  min_hum: number | null;
  max_hum: number | null;
  min_mq_raw: number | null;
  max_mq_raw: number | null;
  avg_mq_filtered: number | null;
  min_mq_filtered: number | null;
  max_mq_filtered: number | null;
}

export interface MetricSummary {
  min: number | null;
  max: number | null;
  avg: number | null;
  std?: number | null;
}

export interface CorrelationMetric {
  r: number | null;
  samples: number;
  strength: "weak" | "moderate" | "strong" | "insufficient_data";
}

export interface AnalyticsTrendPoint {
  timestamp: string;
  temp_raw: number | null;
  hum_raw: number | null;
  mq_raw: number;
  mq_filtered: number;
  baseline_ratio: number | null;
}

export interface AnalyticsSummary {
  scope: string;
  session_id: number | null;
  readings_count: number;
  valid_dht_count: number;
  warmup_readings_count: number;
  alerts_count: number;
  temperature: MetricSummary;
  humidity: MetricSummary;
  mq_raw: MetricSummary;
  mq_filtered: MetricSummary;
  baseline_ratio: MetricSummary;
  correlation: {
    mq_vs_temp: CorrelationMetric;
    mq_vs_hum: CorrelationMetric;
  };
  trend_points: AnalyticsTrendPoint[];
}

export interface CompareSeriesPoint extends AnalyticsTrendPoint {
  elapsed_seconds: number;
}

export interface SessionCompareResponse {
  session_a: {
    summary: SessionDetail;
    series: CompareSeriesPoint[];
  };
  session_b: {
    summary: SessionDetail;
    series: CompareSeriesPoint[];
  };
}

export interface WarmupState {
  is_warming_up: boolean;
  warmup_seconds: number;
  remaining_seconds: number;
}

export interface BaselineState {
  calibrated: boolean;
  calibrating: boolean;
  baseline_value: number | null;
  progress_pct: number;
  duration_seconds: number;
}

export interface SensorHealth {
  dht11_ok: boolean | null;
  mq135_ok: boolean | null;
}

export interface DeviceStatus {
  connected: boolean;
  status: ConnectionState;
  port: string | null;
  baudrate: number;
  uptime_ms: number | null;
  firmware_version: string | null;
  device_name: string | null;
  sensor_health: SensorHealth;
  warmup: WarmupState;
  baseline: BaselineState;
  last_reading: Reading | null;
  error_count: number;
  last_error: string | null;
  active_session_id: number | null;
}

export interface CalibrationProgressEvent {
  status: "calibrating" | "calibrated";
  progress_pct: number;
  baseline_value: number | null;
  samples_collected: number;
  duration_seconds: number;
}

export interface AppSettings {
  warmup_seconds: number;
  baseline_duration_seconds: number;
  moving_avg_window: number;
  elevated_ratio_threshold: number;
  high_shift_ratio_threshold: number;
  anomaly_consecutive_count: number;
  ai_daily_limit: number;
  workspace_name: string;
}

export interface SettingsResponse {
  settings: AppSettings;
  gemini_key_configured: boolean;
  gemini_model: string;
  serial_baud_rate: number;
}

export interface SystemHealth {
  status: string;
  db_path: string;
  db_size_bytes: number;
  wal_mode: string;
  wal_enabled: boolean;
  server_uptime_seconds: number;
  gemini_key_configured: boolean;
  serial_connected: boolean;
}

export type WebSocketEvent =
  | { type: "reading"; timestamp: string; data: Reading }
  | { type: "alert"; timestamp: string; data: AlertItem }
  | { type: "device_status"; timestamp: string; data: DeviceStatus }
  | {
      type: "calibration_progress";
      timestamp: string;
      data: CalibrationProgressEvent;
    };

export interface AiStatusResponse {
  key_configured: boolean;
  model: string;
  daily_used: number;
  daily_limit: number;
  saved_analyses_count: number;
}

export interface AiErrorPayload {
  ok: false;
  error_code: string;
  error_detail: string;
}

export type AiTestConnectionResponse =
  | { ok: true; model: string }
  | AiErrorPayload;

export interface AiAnalysisOutput {
  summary: string;
  trend_interpretation: string;
  anomaly_explanation: string;
  temp_humidity_context: string;
  confidence_and_limits: string;
  recommended_checks: string[];
}

export interface AiAnalysisRecord {
  id: number;
  session_id: number | null;
  created_at: string;
  analysis_type: string;
  window_label: string | null;
  input_summary: Record<string, unknown>;
  output: AiAnalysisOutput;
  provider: string;
  model: string;
}

export type AiAnalyzeResponse =
  | { ok: true; analysis: AiAnalysisRecord }
  | AiErrorPayload;

export interface AiChatMessage {
  id: number;
  session_id: number | null;
  created_at: string;
  role: "user" | "assistant" | string;
  content: string;
  context_window: Record<string, unknown> | null;
}

export type AiChatResponse =
  | { ok: true; user_message: AiChatMessage; assistant_message: AiChatMessage }
  | AiErrorPayload;

export interface ReportPreview {
  session_id: number | null;
  window_label: string;
  workspace_name: string;
  baseline_value: number | null;
  readings_count: number;
  valid_dht_count: number;
  temperature: MetricSummary;
  humidity: MetricSummary;
  mq_raw: MetricSummary;
  mq_filtered: MetricSummary;
  baseline_ratio: MetricSummary;
  correlation: {
    mq_vs_temp: CorrelationMetric;
    mq_vs_hum: CorrelationMetric;
  };
  alerts: AlertItem[];
  trend_points: AnalyticsTrendPoint[];
  saved_ai_analysis: AiAnalysisRecord | null;
  disclaimer: string;
}

export interface ReportHistoryRecord {
  id: number;
  created_at: string;
  session_id: number | null;
  window_label: string;
  format: "pdf" | "csv" | string;
  readings_count: number;
  filename: string;
}
