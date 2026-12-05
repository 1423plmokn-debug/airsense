/*
 * AirSense AI — Arduino Nano V3 Sensor Firmware
 *
 * Hardware (Immutable Spec):
 *   - MCU:    Arduino Nano V3 (ATmega328P, CH340 USB, 5V logic)
 *   - DHT11:  DATA -> D2, VCC -> 5V, GND -> GND
 *   - MQ-135: AO   -> A0, VCC -> 5V, GND -> GND (DO left unconnected)
 *
 * Output Protocol:
 *   - UART Serial at 115200 baud, strictly valid single-line NDJSON.
 *   - Emits a single boot frame on startup, then one telemetry frame every 2000 ms.
 *   - MQ-135 is reported strictly as raw averaged ADC counts (0-1023), never ppm/CO2/PM2.5.
 *   - Invalid/missing DHT11 readings emit null with "dht_ok":false, never fallback zeros.
 */

#include <DHT.h>

// Pin and sensor definitions
#define DHTPIN 2
#define DHTTYPE DHT11
#define MQ135_PIN A0

// Timing, serial, and sampling constants
static const unsigned long SERIAL_BAUD = 115200UL;
static const unsigned long SAMPLE_INTERVAL_MS = 2000UL;
static const uint8_t MQ_SAMPLE_COUNT = 10;
static const unsigned long MQ_SAMPLE_DELAY_MS = 5UL;

// Physical validity bounds for DHT11
static const float DHT_TEMP_MIN_C = -10.0f;
static const float DHT_TEMP_MAX_C = 60.0f;
static const float DHT_HUM_MIN_PCT = 0.0f;
static const float DHT_HUM_MAX_PCT = 100.0f;

DHT dht(DHTPIN, DHTTYPE);

unsigned long lastSampleMs = 0;
uint32_t seq = 0;

/**
 * Sample MQ-135 analog output 10 times with a 5 ms pause between reads
 * and return the integer average (0-1023) to reduce ADC noise.
 */
static int readMq135Average() {
  uint32_t sum = 0;
  for (uint8_t i = 0; i < MQ_SAMPLE_COUNT; i++) {
    sum += (uint32_t)analogRead(MQ135_PIN);
    if (i < (MQ_SAMPLE_COUNT - 1)) {
      delay(MQ_SAMPLE_DELAY_MS);
    }
  }
  return (int)(sum / MQ_SAMPLE_COUNT);
}

/**
 * Validate DHT11 readings against NaN and physical sensor bounds.
 */
static bool isDhtReadingValid(float temp, float hum) {
  if (isnan(temp) || isnan(hum)) {
    return false;
  }
  if (temp < DHT_TEMP_MIN_C || temp > DHT_TEMP_MAX_C) {
    return false;
  }
  if (hum < DHT_HUM_MIN_PCT || hum > DHT_HUM_MAX_PCT) {
    return false;
  }
  return true;
}

/**
 * Emit single-line JSON boot frame on startup.
 */
static void emitBootFrame() {
  Serial.println(F("{\"event\":\"boot\",\"device\":\"airsense_nano\",\"fw\":\"1.0.0\",\"baud\":115200}"));
}

/**
 * Emit single-line NDJSON telemetry frame using fixed char buffers (no String heap allocations).
 */
static void emitTelemetryFrame(uint32_t frameSeq, unsigned long uptimeMs,
                               float temp, float hum, bool dhtOk, int mqRaw) {
  char tempBuf[12];
  char humBuf[12];

  if (dhtOk) {
    if (temp > -0.05f && temp < 0.0f) {
      temp = 0.0f;
    }
    dtostrf(temp, 1, 1, tempBuf);
    dtostrf(hum, 1, 1, humBuf);
  }

  Serial.print(F("{\"seq\":"));
  Serial.print(frameSeq);
  Serial.print(F(",\"uptime_ms\":"));
  Serial.print(uptimeMs);
  Serial.print(F(",\"temp\":"));
  Serial.print(dhtOk ? tempBuf : "null");
  Serial.print(F(",\"hum\":"));
  Serial.print(dhtOk ? humBuf : "null");
  Serial.print(F(",\"dht_ok\":"));
  Serial.print(dhtOk ? F("true") : F("false"));
  Serial.print(F(",\"mq_raw\":"));
  Serial.print(mqRaw);
  Serial.println('}');
}

void setup() {
  Serial.begin(SERIAL_BAUD);
  delay(50);

  pinMode(MQ135_PIN, INPUT);
  dht.begin();

  emitBootFrame();
  lastSampleMs = millis();
}

void loop() {
  unsigned long now = millis();
  if ((unsigned long)(now - lastSampleMs) >= SAMPLE_INTERVAL_MS) {
    seq++;

    float temp = dht.readTemperature();
    float hum = dht.readHumidity();
    // Anchor timer after DHT read so Adafruit DHT's 2000 ms cache expires before next cycle.
    lastSampleMs = millis();

    bool dhtOk = isDhtReadingValid(temp, hum);
    int mqRaw = readMq135Average();

    emitTelemetryFrame(seq, now, temp, hum, dhtOk, mqRaw);
  }
}
