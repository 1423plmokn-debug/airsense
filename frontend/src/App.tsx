import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { TelemetryProvider } from "./context/TelemetryContext";
import { I18nProvider } from "./i18n/I18nContext";
import { AIAssistantPage } from "./pages/AIAssistantPage";
import { AICenterPage } from "./pages/AICenterPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DeviceCenterPage } from "./pages/DeviceCenterPage";
import { HistoryPage } from "./pages/HistoryPage";
import { LiveMonitoringPage } from "./pages/LiveMonitoringPage";
import { ReportsPage } from "./pages/ReportsPage";
import { SettingsPage } from "./pages/SettingsPage";

export default function App() {
  return (
    <I18nProvider>
      <TelemetryProvider>
        <BrowserRouter>
          <AppShell>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/live" element={<LiveMonitoringPage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
              <Route path="/ai-center" element={<AICenterPage />} />
              <Route path="/ai-assistant" element={<AIAssistantPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/device" element={<DeviceCenterPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </AppShell>
        </BrowserRouter>
      </TelemetryProvider>
    </I18nProvider>
  );
}
