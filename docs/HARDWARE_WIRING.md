# AirSense AI — Hardware Wiring & Windows Setup Guide

This guide covers the physical assembly, power budget, Windows driver setup, Arduino IDE compilation, and Serial Monitor verification for the **AirSense AI** Phase 1 sensor node.

---

## 1. Hardware Bill of Materials (Immutable Spec)

| Component | Specification | Notes |
| :--- | :--- | :--- |
| **MCU** | Arduino Nano V3 (ATmega328P, CH340 USB, 5V logic) | Clone/standard V3 with CH340G USB-UART bridge |
| **Temp / Humidity** | DHT11 3-pin breakout module | Built-in pull-up resistor on `DATA` line |
| **Air Quality** | MQ-135 gas sensor module (4-pin breakout) | Uses `AO` (analog output); `DO` is unused |
| **Prototyping** | 400-point solderless breadboard + M-M/M-F jumper wires | Common `+` (5V) and `-` (GND) power rails |
| **Host Connection** | USB-A/C to Mini-B (or Micro-B/USB-C depending on Nano V3 board) data cable | Must support data, not charge-only |

> [!IMPORTANT]
> **DHT11 Module Note:** This guide assumes a 3-pin DHT11 breakout PCB (`VCC`, `DATA`, `GND`) with an onboard pull-up resistor. If using a bare 4-pin blue DHT11 element, place a `10 kΩ` pull-up resistor between `DATA` and `5V`.

---

## 2. 400-Point Breadboard Pin-to-Pin Wiring Table

Seat the Arduino Nano V3 straddling the center trench of the 400-point breadboard (for example, rows `1–15` across columns `E` and `F`). Bridge the Nano's `5V` and `GND` pins to the breadboard's `+` (red) and `-` (blue) power rails.

| Source Component & Pin | Breadboard Rail / Intermediate | Destination (Arduino Nano V3) | Function |
| :--- | :--- | :--- | :--- |
| **Arduino Nano `5V`** | Breadboard `+` (5V) rail | — | Regulated USB 5V supply rail |
| **Arduino Nano `GND`** | Breadboard `-` (GND) rail | — | Common ground reference |
| **DHT11 `VCC` (`+`)** | Breadboard `+` (5V) rail | Nano `5V` | 5V sensor power |
| **DHT11 `GND` (`-`)** | Breadboard `-` (GND) rail | Nano `GND` | Ground |
| **DHT11 `DATA` (`OUT`)** | Direct jumper | Nano **`D2`** | Single-wire digital temperature/humidity |
| **MQ-135 `VCC`** | Breadboard `+` (5V) rail | Nano `5V` | 5V heater + op-amp supply |
| **MQ-135 `GND`** | Breadboard `-` (GND) rail | Nano `GND` | Ground |
| **MQ-135 `AO`** | Direct jumper | Nano **`A0`** | Raw analog gas response (`0–5V` -> `0–1023`) |
| **MQ-135 `DO`** | *Unconnected* | *Leave floating / NC* | Digital threshold output not used |

### Wiring ASCII Diagram

```text
           +-------------------------------+
           |     Arduino Nano V3 (5V)      |
           |  [D2]       [A0]  [5V]  [GND] |
           +---+----------+-----+------+---+
               |          |     |      |
               |          |     +------+--------> Breadboard +5V / GND Rails
               |          |     |      |
       +-------+----+     |     |      |
       | DHT11 Mod  |     |     |      |
       | DATA = D2  |     |     |      |
       | VCC  = +5V |<----+-----+      |
       | GND  = GND |<----+------------+
       +------------+     |     |      |
                          |     |      |
                  +-------+-----+------+--+
                  |     MQ-135 Module     |
                  |  AO  = A0             |
                  |  DO  = (unconnected)  |
                  |  VCC = +5V            |
                  |  GND = GND            |
                  +-----------------------+
```

---

## 3. Power Budget Note

| Load | Typical Current Draw @ 5V |
| :--- | :--- |
| Arduino Nano V3 (ATmega328P + CH340 + onboard LEDs) | ~25–35 mA |
| DHT11 module (idle / active sampling) | ~0.3–2.5 mA |
| MQ-135 internal SnO₂ heater element | ~150–180 mA |
| **Total Estimated System Current** | **~200–220 mA** |

- Standard laptop USB 2.0/3.0 ports supply up to **500 mA** (USB 2.0) or **900 mA** (USB 3.0), which comfortably covers the **~200–220 mA** load.
- Avoid powering multiple high-draw heaters or unpowered passive USB hubs on long/thin cables, as voltage sag below `4.75 V` can skew MQ-135 analog readings and destabilize the CH340 USB bridge.

---

## 4. Windows Setup Instructions

### Step 1: Install & Verify the CH340 USB-to-Serial Driver
1. Connect the Arduino Nano V3 to your Windows PC using a known-good USB data cable.
2. Open **Device Manager** (`Win + X` -> **Device Manager**) and expand **Ports (COM & LPT)**.
3. Look for **`USB-SERIAL CH340 (COMx)`** (e.g., `COM3` or `COM4`).
4. If the device appears under **Other devices** with a yellow warning icon (`USB2.0-Serial`):
   - Download the official WCH **CH341SER.EXE** Windows driver from WCH (`wch-ic.com`) and run **INSTALL**.
   - Unplug and reconnect the Arduino Nano, then verify `USB-SERIAL CH340 (COMx)` appears cleanly under **Ports (COM & LPT)**.
5. Note the assigned `COMx` port number (you will need it for Arduino IDE and later `.env` configuration).

### Step 2: Install Required Libraries in Arduino IDE
1. Open **Arduino IDE** (v2.x recommended).
2. Open **Library Manager** (`Ctrl + Shift + I` or **Tools -> Manage Libraries...**).
3. Search for **`DHT sensor library`** by **Adafruit** and click **Install**.
4. When prompted to install dependencies (specifically **`Adafruit Unified Sensor`**), click **Install All**.

### Step 3: Board Selection & Firmware Upload
1. Open [`firmware/airsense_nano/airsense_nano.ino`](../firmware/airsense_nano/airsense_nano.ino) in Arduino IDE.
2. Configure the board settings under **Tools**:
   - **Board:** `Arduino AVR Boards` -> **`Arduino Nano`**
   - **Port:** Select your CH340 port (`COMx` from Device Manager)
   - **Processor:** Try **`ATmega328P`** first; if upload fails with `avrdude: stk500_recv(): programmer is not responding` or sync timeout, switch to **`ATmega328P (Old Bootloader)`**.
3. Click **Verify** (`Ctrl + R`) to confirm clean compilation, then click **Upload** (`Ctrl + U`).

---

## 5. Serial Monitor Verification (`115200` Baud)

1. Open **Serial Monitor** in Arduino IDE (`Ctrl + Shift + M`).
2. Set the line ending to **Newline** (or **Both NL & CR**) and set the baud rate dropdown to **`115200 baud`**.
3. Press the **RESET** button on the Arduino Nano (or reopen Serial Monitor).
4. Verify that the Nano immediately emits a single JSON boot frame followed by one NDJSON telemetry frame every **2000 ms**:

```json
{"event":"boot","device":"airsense_nano","fw":"1.0.0","baud":115200}
{"seq":1,"uptime_ms":2050,"temp":26.0,"hum":48.0,"dht_ok":true,"mq_raw":312}
{"seq":2,"uptime_ms":4072,"temp":26.0,"hum":48.0,"dht_ok":true,"mq_raw":310}
```

- If the DHT11 is disconnected or fails a read, verify that the firmware outputs `null` (never `0`):
  ```json
  {"seq":3,"uptime_ms":6095,"temp":null,"hum":null,"dht_ok":false,"mq_raw":308}
  ```

### MQ-135 Warm-Up Period (3–5 Minutes)
- The MQ-135 uses a heated tin-dioxide ($\text{SnO}_2$) sensing element. On cold power-up, `mq_raw` will start elevated or drift noticeably as the heater reaches thermal equilibrium.
- Allow **3–5 minutes** of continuous powered warm-up before treating `mq_raw` as a stable relative baseline (and up to 24 hours of burn-in for a brand-new sensor module out of packaging).
- Because the MQ-135 is uncalibrated and responds broadly to multiple reducing/oxidizing gases (ammonia, $\text{NO}_x$, alcohol, benzene, smoke), `mq_raw` represents **relative ADC response (`0–1023`)** rather than calibrated ppm, $\text{CO}_2$, or $\text{PM}_{2.5}$.
