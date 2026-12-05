import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { apiClient } from "../api/client";
import type {
  AlertItem,
  AppSettings,
  CalibrationProgressEvent,
  DeviceStatus,
  Reading,
  SessionItem,
  WebSocketEvent,
} from "../types/telemetry";

const MAX_LIVE_BUFFER = 120;

interface TelemetryContextValue {
  backendOnline: boolean;
  wsConnected: boolean;
  deviceStatus: DeviceStatus | null;
  latestReading: Reading | null;
  liveReadings: Reading[];
  alerts: AlertItem[];
  unacknowledgedAlerts: AlertItem[];
  sessions: SessionItem[];
  activeSession: SessionItem | null;
  settings: AppSettings | null;
  calibrationProgress: CalibrationProgressEvent | null;
  lastUpdateAt: string | null;
  actionBusy: boolean;
  actionError: string | null;
  clearActionError: () => void;
  refreshAll: () => Promise<void>;
  refreshSessions: () => Promise<void>;
  startSession: (notes?: string) => Promise<void>;
  stopSession: () => Promise<void>;
  calibrateBaseline: () => Promise<void>;
  acknowledgeAlert: (alertId: number) => Promise<void>;
  connectSerial: (port: string, baudrate?: number) => Promise<void>;
  disconnectSerial: () => Promise<void>;
  updateAppSettings: (updates: Partial<AppSettings>) => Promise<AppSettings>;
}

const TelemetryContext = createContext<TelemetryContextValue | null>(null);

function buildWsUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/live`;
}

export function TelemetryProvider({ children }: { children: React.ReactNode }) {
  const [backendOnline, setBackendOnline] = useState<boolean>(true);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus | null>(null);
  const [latestReading, setLatestReading] = useState<Reading | null>(null);
  const [liveReadings, setLiveReadings] = useState<Reading[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [calibrationProgress, setCalibrationProgress] =
    useState<CalibrationProgressEvent | null>(null);
  const [lastUpdateAt, setLastUpdateAt] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const mountedRef = useRef(true);

  const refreshSessions = useCallback(async () => {
    try {
      const res = await apiClient.getSessions(20, 0);
      if (mountedRef.current) {
        setSessions(res.sessions);
      }
    } catch {
      // handled by main hydration
    }
  }, []);

  const refreshAll = useCallback(async () => {
    const [statusRes, latestRes, trendRes, alertsRes, sessionsRes, settingsRes] =
      await Promise.allSettled([
        apiClient.getDeviceStatus(),
        apiClient.getLatestReading(),
        apiClient.getReadingsTrend("1h"),
        apiClient.getAlerts({ limit: 50 }),
        apiClient.getSessions(20, 0),
        apiClient.getSettings(),
      ]);

    if (!mountedRef.current) {
      return;
    }

    const anySucceeded = [
      statusRes,
      latestRes,
      alertsRes,
      sessionsRes,
      settingsRes,
    ].some((r) => r.status === "fulfilled");

    setBackendOnline(anySucceeded);

    if (statusRes.status === "fulfilled") {
      setDeviceStatus(statusRes.value);
      if (statusRes.value.last_reading) {
        setLastUpdateAt(statusRes.value.last_reading.timestamp);
      }
    }

    if (latestRes.status === "fulfilled") {
      setLatestReading(latestRes.value.reading);
      if (latestRes.value.reading) {
        setLastUpdateAt((prev) => prev ?? latestRes.value.reading?.timestamp ?? null);
      }
    }

    if (trendRes.status === "fulfilled") {
      setLiveReadings(trendRes.value.points.slice(-MAX_LIVE_BUFFER));
    }

    if (alertsRes.status === "fulfilled") {
      setAlerts(alertsRes.value.alerts);
    }

    if (sessionsRes.status === "fulfilled") {
      setSessions(sessionsRes.value.sessions);
    }

    if (settingsRes.status === "fulfilled") {
      setSettings(settingsRes.value.settings);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void refreshAll();
    return () => {
      mountedRef.current = false;
    };
  }, [refreshAll]);

  // WebSocket /ws/live with automatic backoff reconnect
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;
    let disposed = false;

    const scheduleReconnect = () => {
      if (disposed) {
        return;
      }
      const delays = [2000, 4000, 8000];
      const delay = delays[Math.min(attempt, delays.length - 1)];
      attempt += 1;
      reconnectTimer = window.setTimeout(() => {
        void refreshAll();
        connect();
      }, delay);
    };

    const connect = () => {
      if (disposed) {
        return;
      }
      try {
        ws = new WebSocket(buildWsUrl());
      } catch {
        setWsConnected(false);
        setBackendOnline(false);
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        if (disposed) {
          ws?.close();
          return;
        }
        attempt = 0;
        setWsConnected(true);
        setBackendOnline(true);
      };

      ws.onmessage = (msg) => {
        if (disposed) {
          return;
        }
        try {
          const event = JSON.parse(msg.data) as WebSocketEvent;
          if (event.type === "reading") {
            const r = event.data;
            setLatestReading(r);
            setLastUpdateAt(r.timestamp);
            setLiveReadings((prev) => {
              const next =
                prev.length > 0 && prev[prev.length - 1].id === r.id
                  ? [...prev.slice(0, -1), r]
                  : [...prev, r];
              return next.slice(-MAX_LIVE_BUFFER);
            });
            setDeviceStatus((prev) =>
              prev
                ? {
                    ...prev,
                    uptime_ms: r.uptime_ms,
                    last_reading: r,
                    sensor_health: {
                      dht11_ok: r.dht_ok,
                      mq135_ok: true,
                    },
                    warmup: {
                      ...prev.warmup,
                      is_warming_up: r.is_warming_up,
                    },
                  }
                : prev
            );
          } else if (event.type === "alert") {
            const incoming = event.data;
            setAlerts((prev) => {
              if (prev.some((a) => a.id === incoming.id)) {
                return prev;
              }
              return [incoming, ...prev].slice(0, 100);
            });
          } else if (event.type === "device_status") {
            setDeviceStatus(event.data);
            if (event.data.last_reading) {
              setLatestReading(event.data.last_reading);
              setLastUpdateAt(event.data.last_reading.timestamp);
            }
          } else if (event.type === "calibration_progress") {
            const cal = event.data;
            setCalibrationProgress(cal);
            setDeviceStatus((prev) =>
              prev
                ? {
                    ...prev,
                    baseline: {
                      ...prev.baseline,
                      calibrating: cal.status === "calibrating",
                      calibrated: cal.status === "calibrated",
                      progress_pct: cal.progress_pct,
                      baseline_value: cal.baseline_value,
                    },
                  }
                : prev
            );
            if (cal.status === "calibrated") {
              void refreshSessions();
            }
          }
        } catch {
          // ignore malformed ws message
        }
      };

      ws.onclose = () => {
        if (disposed) {
          return;
        }
        setWsConnected(false);
        scheduleReconnect();
      };

      ws.onerror = () => {
        if (disposed) {
          return;
        }
        setWsConnected(false);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (ws && ws.readyState <= WebSocket.OPEN) {
        ws.close();
      }
    };
  }, [refreshAll, refreshSessions]);

  const runAction = useCallback(async (fn: () => Promise<void>) => {
    setActionBusy(true);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Operation failed");
      throw err;
    } finally {
      if (mountedRef.current) {
        setActionBusy(false);
      }
    }
  }, []);

  const startSession = useCallback(
    async (notes?: string) => {
      await runAction(async () => {
        const res = await apiClient.startSession(notes);
        setSessions((prev) => [res.session, ...prev.filter((s) => s.id !== res.session.id)]);
        const status = await apiClient.getDeviceStatus();
        setDeviceStatus(status);
      });
    },
    [runAction]
  );

  const stopSession = useCallback(async () => {
    await runAction(async () => {
      const res = await apiClient.stopSession();
      setSessions((prev) =>
        prev.map((s) => (s.id === res.session.id ? res.session : s))
      );
      const status = await apiClient.getDeviceStatus();
      setDeviceStatus(status);
    });
  }, [runAction]);

  const calibrateBaseline = useCallback(async () => {
    await runAction(async () => {
      const cal = await apiClient.calibrateBaseline();
      setCalibrationProgress(cal);
      const status = await apiClient.getDeviceStatus();
      setDeviceStatus(status);
    });
  }, [runAction]);

  const acknowledgeAlert = useCallback(async (alertId: number) => {
    try {
      const res = await apiClient.acknowledgeAlert(alertId);
      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? res.alert : a))
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to acknowledge alert");
    }
  }, []);

  const connectSerial = useCallback(
    async (port: string, baudrate = 115200) => {
      await runAction(async () => {
        const status = await apiClient.connectDevice(port, baudrate);
        setDeviceStatus(status);
      });
    },
    [runAction]
  );

  const disconnectSerial = useCallback(async () => {
    await runAction(async () => {
      const status = await apiClient.disconnectDevice();
      setDeviceStatus(status);
      setCalibrationProgress(null);
    });
  }, [runAction]);

  const updateAppSettings = useCallback(
    async (updates: Partial<AppSettings>): Promise<AppSettings> => {
      const res = await apiClient.updateSettings(updates);
      setSettings(res.settings);
      return res.settings;
    },
    []
  );

  const clearActionError = useCallback(() => setActionError(null), []);

  const unacknowledgedAlerts = useMemo(
    () => alerts.filter((a) => !a.acknowledged),
    [alerts]
  );

  const activeSession = useMemo(
    () => sessions.find((s) => s.status === "active") ?? null,
    [sessions]
  );

  const value = useMemo<TelemetryContextValue>(
    () => ({
      backendOnline,
      wsConnected,
      deviceStatus,
      latestReading,
      liveReadings,
      alerts,
      unacknowledgedAlerts,
      sessions,
      activeSession,
      settings,
      calibrationProgress,
      lastUpdateAt,
      actionBusy,
      actionError,
      clearActionError,
      refreshAll,
      refreshSessions,
      startSession,
      stopSession,
      calibrateBaseline,
      acknowledgeAlert,
      connectSerial,
      disconnectSerial,
      updateAppSettings,
    }),
    [
      backendOnline,
      wsConnected,
      deviceStatus,
      latestReading,
      liveReadings,
      alerts,
      unacknowledgedAlerts,
      sessions,
      activeSession,
      settings,
      calibrationProgress,
      lastUpdateAt,
      actionBusy,
      actionError,
      clearActionError,
      refreshAll,
      refreshSessions,
      startSession,
      stopSession,
      calibrateBaseline,
      acknowledgeAlert,
      connectSerial,
      disconnectSerial,
      updateAppSettings,
    ]
  );

  return (
    <TelemetryContext.Provider value={value}>{children}</TelemetryContext.Provider>
  );
}

export function useLiveTelemetry(): TelemetryContextValue {
  const ctx = useContext(TelemetryContext);
  if (!ctx) {
    throw new Error("useLiveTelemetry must be used inside TelemetryProvider");
  }
  return ctx;
}
