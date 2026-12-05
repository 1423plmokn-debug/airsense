# AirSense AI — Real-Time Environmental Monitoring & Grounded AI Platform

- **Institution:** Middle Technical University
- **Department:** Department of Electronic & Artificial Intelligence Engineering Technologies
- **Section:** Section 6
- **Project Team Members:**
  1. Al-Hassan Muhannad Qais
  2. Ibrahim Amer Abdul-Wahid
  3. Basheer Mohammed Ameen
  4. Alaa Ali Jawad
  5. Mustafa Mohammed Ali

---

## 1. System Overview & Engineering Principles

**AirSense AI** is an end-to-end experimental environmental monitoring platform combining low-cost 5V embedded hardware (**Arduino Nano V3 CH340** + **DHT11** + **MQ-135**), a local **Python FastAPI & SQLite (WAL)** telemetry engine, a 9-page bilingual (**Arabic RTL** / **English LTR**) **React + TypeScript** 2.5D Eco-Glass web platform, and grounded **Google Gemini (`gemini-3.5-flash-lite`)** environmental analysis.

### Core Engineering Guarantees

1. **Zero Mock or Fake Data:** Every KPI, chart point, alert, session record, and report comes strictly from live hardware telemetry or persisted SQLite records. Disconnected, warming-up, uncalibrated, or empty states are reported honestly.
2. **100% Offline-First Local Core:** Hardware serial ingestion, signal filtering, baseline calibration, SQLite storage, live WebSocket streaming, historical session inspection, Pearson correlation analytics, and PDF/CSV report generation all operate locally on Windows with zero internet dependency.
3. **Explicit Transparent Error Reporting:** Cloud AI errors (`OFFLINE`, `TIMEOUT`, `INVALID_API_KEY`, `QUOTA_EXCEEDED`, `NO_DATA`, `DAILY_LIMIT_REACHED`, `KEY_NOT_CONFIGURED`) are surfaced verbatim with structured error codes. The platform never substitutes canned or static fallback text.
4. **Strict Scientific Accuracy:** MQ-135 raw ADC counts (`0–1023`), filtered values, and relative baseline ratios are strictly separated from uncalibrated concentration claims.

---

## 2. System Architecture

```mermaid
flowchart LR
    subgraph Hardware["Embedded Sensor Node (5V)"]
        DHT["DHT11 Module (Pin D2)"]
        MQ["MQ-135 Module (Pin A0)"]
        NANO["Arduino Nano V3 CH340\nNDJSON @ 115200 baud"]
        DHT --> NANO
        MQ --> NANO
    end

    subgraph Backend["Python FastAPI Backend (Localhost:8000)"]
        SER["PySerial Daemon Manager\n2.5s DTR Wait + Reconnect"]
        PROC["Data Processing Layer\nBounds, Warm-Up, MA(5), Ratio, Z-Score"]
        DB["SQLite (WAL Mode)\n6 Tables + Indexes"]
        WS["WebSocket Hub (/ws/live)"]
        REP["Offline Report Engine\nMatplotlib PNG + ReportLab PDF + CSV"]

        SER --> PROC
        PROC --> DB
        PROC --> WS
        DB --> REP
    end

    subgraph Cloud["Optional Cloud AI"]
        GEM["Google Gemini 3.5 Flash Lite\nCompact SQLite Summaries Only"]
    end

    subgraph Frontend["React + TypeScript 2.5D Web Platform (Localhost:5173)"]
        UI["9 Live Bilingual Pages (AR RTL / EN LTR)\nDashboard, Live, Analytics, AI, Reports, History, Device, Settings"]
    end

    NANO -->|USB Serial| SER
    DB -->|SQLite Summary JSON| GEM
    GEM -->|Structured Analysis & Chat| DB
    WS -->|Live Events| UI
    Backend <-->|REST API| UI
```

---

## 3. Hardware Bill of Materials & Exact Wiring

| Component | Specification | Connection / Notes |
| :--- | :--- | :--- |
| **MCU** | Arduino Nano V3 (ATmega328P, CH340 USB, 5V logic) | Powered via host Windows USB port |
| **Temperature & Humidity** | DHT11 3-pin breakout module | `S` (Signal) -> **`D2`**, Middle (`VCC`) -> **`5V`**, `-` (`GND`) -> **`GND`** |
| **Air Quality** | MQ-135 4-pin breakout module | `VCC` -> **`5V`**, `GND` -> **`GND`**, `AO` -> **`A0`**, `DO` left **unconnected** |
| **Breadboard** | 400-point solderless breadboard | Shared `+5V` and `GND` power rails |
| **Wiring & Cable** | Male-to-Male / Male-to-Female jumpers + USB Data Cable | Cable must support USB data (not charge-only) |

### Power & Thermal Notes

- **Power Budget:** Total system draw is **~200–220 mA** at `5V` (dominated by the MQ-135 internal $\text{SnO}_2$ heater at ~150–180 mA), safely within standard laptop USB 2.0 (`500 mA`) and USB 3.0 (`900 mA`) port limits.
- **Enclosure Thermal Separation:** Mount the MQ-135 sensor physically separated from the DHT11 module. The MQ-135's internal heater warms surrounding air and will bias DHT11 temperature/humidity readings if placed immediately adjacent.

---

## 4. Firmware Telemetry Protocol & Signal Processing Pipeline

### Arduino Nano NDJSON Protocol (`115200` baud)

- **Boot Frame (on reset/startup):**
  ```json
  {"event":"boot","device":"airsense_nano","fw":"1.0.0","baud":115200}
  ```
- **Telemetry Frame (non-blocking `millis()` timer every `2000 ms`):**
  ```json
  {"seq":1,"uptime_ms":2000,"temp":26.0,"hum":48.0,"dht_ok":true,"mq_raw":312}
  ```
- **Hardware Noise Reduction & Fault Handling:**
  - **MQ-135:** Reads `analogRead(A0)` 10 times with a `5 ms` pause between samples and outputs the integer average `mq_raw` (`0–1023`).
  - **DHT11:** Validates `isnan()` and physical bounds (`-10` to `60 °C`, `0` to `100 %`). On sensor failure, emits `"dht_ok":false,"temp":null,"hum":null` (never fallback zeros).
  - Uses fixed `char` stack buffers, `dtostrf()`, and `F(...)` flash strings with zero heap-fragmenting `String` allocations.

### Independent Python Data Processing Layer (`backend/app/processing.py`)

1. **Physical Bounds Validation:** Verifies `mq_raw` (`0–1023`) and degrades out-of-range DHT11 values to `dht_ok: false` without discarding valid `mq_raw` frames.
2. **Warm-Up Guard:** Tracks `warmup_seconds` (default `180 s`) after connection/boot, suppressing baseline calibration and alerts until heater stabilization finishes.
3. **Moving Average Filter:** Computes `mq_filtered` over the last `N` valid `mq_raw` samples (`moving_avg_window = 5`).
4. **Baseline Calibration State Machine:** Collects `mq_raw` samples for `baseline_duration_seconds` (default `60 s`) in clean ambient air, computes mean `baseline_value`, persists it to the active session, and streams `0–100%` progress.
5. **Relative Classification & Sustained Anomaly Detection:** Computes `baseline_ratio = mq_filtered / baseline_value`, classifies relative state (`warming_up`, `uncalibrated`, `normal`, `elevated`, `high_shift`), and triggers alerts only when `baseline_ratio >= elevated_ratio_threshold` (`1.20`) or rolling Z-score `> 2.5` persists for `anomaly_consecutive_count` (`3`) consecutive readings with a `60 s` per-type cooldown.
6. **Correlation Engine (`backend/app/routers/analytics.py`):** Computes real Pearson correlation (`r`) between `mq_filtered` and temperature/humidity using `numpy`, returning `insufficient_data` if fewer than 5 paired samples or zero variance exist.

---

## 5. Web Platform (All 9 Live Pages)

Built with React 18, TypeScript, Vite, Tailwind CSS, Recharts, and `lucide-react` vector icons in a Hybrid Eco-Glass 2.5D interface with full **English (LTR)** and **Arabic (RTL)** support:

1. **Dashboard (`/`):** 4 KPI cards with sparklines, dynamic Hero Status Banner with `baseline_ratio` marker, Dual Y-Axis Environmental Trend (`1h | 6h | 24h | 7d`), 3 circular SVG Radial Gauges, latest Gemini AI Insights card, Alerts feed, Recent Sessions table, and Quick Actions.
2. **Live Monitoring (`/live`):** Start/Stop session control bar with live `HH:MM:SS` duration timer, warm-up and calibration progress bars, 6-tile live readout strip, and 3 dedicated real-time Recharts charts.
3. **Air Analytics (`/analytics`):** Time-window or session scope selector, Min/Avg/Max/Std summary cards, Dual Y-Axis trend, Pearson correlation cards (`MQ-135 vs Humidity` and `MQ-135 vs Temperature`), and Session-to-Session normalized `elapsed_seconds` comparison.
4. **AI Center (`/ai-center`):** Gemini status & daily quota bar, live connection tester, structured 6-card environmental analysis, expandable `input_summary` JSON inspector, explicit technical error banner, and offline-readable SQLite analyses archive.
5. **AI Assistant (`/ai-assistant`):** Scope-selectable chat grounded strictly in SQLite telemetry, bilingual quick prompt chips, collapsible `Data Context Used` provenance badge per turn, and explicit inline error reporting.
6. **Reports (`/reports`):** Live report preview, offline A4 PDF export (ReportLab + embedded high-DPI Matplotlib chart + Scientific Accuracy Disclaimer), Windows Excel-friendly `utf-8-sig` CSV export, and export history table.
7. **History (`/history`):** Date-from, date-to, and status filters, full sessions table, and session inspection panel with alerts and paginated raw vs. filtered readings.
8. **Device Center (`/device`):** Windows COM port scanner (`CH340 Detected` highlighting), connect/disconnect controls, live hardware & sensor diagnostics, and 60-second baseline calibration panel.
9. **Settings (`/settings`):** Signal processing thresholds, read-safe Cloud AI configuration (`GEMINI_API_KEY` never exposed to browser), workspace station name, language toggle, and SQLite WAL storage health.

---

## 6. Cloud AI Integration & Offline Resilience

- Uses the official **`google-genai`** Python SDK configured with **`gemini-3.5-flash-lite`** via root `.env` (`GEMINI_API_KEY` is never exposed in API responses or logs).
- Sends only compact, pre-aggregated SQLite JSON summaries (never raw row dumps) with system guardrails forbidding fabricated `ppm`, $\text{CO}_2$, $\text{PM}_{2.5}$, or medical claims.
- Enforces local daily request limits (`AI_DAILY_LIMIT`) tracked in SQLite.
- Maps failures transparently to explicit error codes: `KEY_NOT_CONFIGURED`, `NO_DATA`, `DAILY_LIMIT_REACHED`, `OFFLINE`, `TIMEOUT`, `INVALID_API_KEY`, `QUOTA_EXCEEDED`, and `API_ERROR`.

---

## 7. Setup & Quick Start Guide (Windows)

### Step 1: Flash the Arduino Nano Firmware

1. Connect the Arduino Nano V3 (CH340) via USB and verify its `COMx` port in Windows **Device Manager** (see [Hardware Wiring & Windows Setup Guide](docs/HARDWARE_WIRING.md)).
2. Open [`firmware/airsense_nano/airsense_nano.ino`](firmware/airsense_nano/airsense_nano.ino) in Arduino IDE with **DHT sensor library** (by Adafruit) installed.
3. Select **Board:** `Arduino Nano`, **Processor:** `ATmega328P` (or `ATmega328P (Old Bootloader)`), and **Upload**.

### Step 2: Configure Environment Variables

Copy `.env.example` to `.env` in the repository root and add your Gemini API key (optional for offline-only operation):

```powershell
Copy-Item .env.example .env
```

### Step 3: Install Backend & Frontend Dependencies

```powershell
# Backend (from repository root)
python -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install --upgrade pip
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt

# Frontend
cd frontend
npm install
cd ..
```

### Step 4: Launch AirSense AI

Double-click [`start_airsense.bat`](start_airsense.bat) (or run `.\start_airsense.bat` from PowerShell/CMD). It starts FastAPI (`http://127.0.0.1:8000`) and Vite (`http://127.0.0.1:5173`) and opens the dashboard automatically. Navigate to **Device Center**, select your `COM` port, and click **Connect**.

---

## 8. Project Directory Structure

```text
airsense/
├── firmware/
│   └── airsense_nano/
│       └── airsense_nano.ino       # ATmega328P NDJSON firmware (115200 baud)
├── backend/
│   ├── app/
│   │   ├── db/database.py          # Thread-safe SQLite WAL manager & repositories
│   │   ├── routers/                # device, sessions, readings, alerts, analytics, ai, reports, settings
│   │   ├── ai_service.py           # Official google-genai service & error taxonomy
│   │   ├── config.py               # Root .env settings loader
│   │   ├── main.py                 # FastAPI app, CORS, lifespan, /ws/live
│   │   ├── processing.py           # Independent Data Processing Layer
│   │   ├── report_service.py       # Offline Matplotlib + ReportLab PDF & CSV engine
│   │   ├── serial_manager.py       # Windows PySerial thread + DTR + backoff reconnect
│   │   ├── stats_utils.py          # Shared statistical & Pearson correlation helpers
│   │   └── ws_manager.py           # Async WebSocket hub
│   ├── tests/                      # Automated pytest suites (18 tests)
│   ├── pytest.ini
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/client.ts           # Typed REST & file export client
│   │   ├── components/             # Eco-Glass 2.5D UI shell, gauges, charts, brand SVGs
│   │   ├── context/TelemetryContext.tsx
│   │   ├── i18n/                   # English (LTR) & Arabic (RTL) dictionaries
│   │   ├── pages/                  # All 9 live application pages
│   │   └── types/telemetry.ts
│   ├── package.json
│   ├── tailwind.config.ts
│   └── vite.config.ts
├── docs/
│   └── HARDWARE_WIRING.md          # Breadboard wiring, CH340 driver, & IDE guide
├── .env.example                    # Safe environment configuration template
├── .gitignore
├── start_airsense.bat              # Windows one-click launcher
└── README.md
```

---

## 9. Scientific Accuracy Disclaimer

AirSense AI is an educational and experimental engineering platform. The **MQ-135** is an uncalibrated tin-dioxide ($\text{SnO}_2$) metal-oxide sensor sensitive to multiple volatile compounds, smoke, ammonia, and ambient humidity/temperature drift. **AirSense AI does NOT measure or report certified $\text{CO}_2$, $\text{PM}_{2.5}$, or calibrated `ppm` gas concentrations.** All gas indicators represent relative ADC responses against a local clean-air baseline and must not be used for medical, life-safety, or regulatory compliance decisions.
