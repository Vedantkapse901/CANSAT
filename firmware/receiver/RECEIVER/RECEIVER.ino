// CanSat ground receiver: LoRa -> bounded queue -> HTTPS JSON.
// Core 1 (loop) only services the radio. Core 0 (networkTask) does everything that can block.
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <LoRa.h>
#include <SPI.h>
#include <WebServer.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <esp_timer.h>
#include <time.h>

#include "config.h"
#include "telemetry_packet.h"
#include "link_command.h"
#if __has_include("secrets.h")
#include "secrets.h"
#else
#warning "secrets.h not found: compiling with the example values"
#include "secrets.example.h"
#endif

struct Record {
  TelemetryPacket packet;
  int16_t rssi;
  float snr;
  uint64_t rxMs;
  time_t rxEpoch;  // 0 until NTP has synchronised
};

QueueHandle_t queue;
portMUX_TYPE latestLock = portMUX_INITIALIZER_UNLOCKED;
Record latest = {};
bool haveLatest = false;

volatile uint32_t invalidPackets = 0, duplicatePackets = 0, missedPackets = 0, restarts = 0, received = 0;
volatile uint32_t queueDropped = 0, failedUploads = 0;
volatile int lastHttpStatus = 0;
volatile size_t pendingCount = 0;

uint64_t uptimeMs() { return esp_timer_get_time() / 1000; }

// Restart requests from the server: set on core 0, carried out on core 1 (transmitter) or core 0 (this board).
volatile bool rebootSelf = false;
volatile uint16_t rebootTxId = 0;  // 0 = none
volatile uint32_t rebootTxUntil = 0;
bool clockSynced() { return time(nullptr) > 1700000000; }

// ---------------------------------------------------------------- radio side
struct Source {
  uint16_t txId;
  uint32_t bootId, lastSequence;
} sources[8];

// Returns false for a repeat of the packet just seen.
bool track(const TelemetryPacket &p) {
  Source *slot = nullptr;
  for (auto &s : sources) {
    if (s.txId == p.tx_id) { slot = &s; break; }
    if (!slot && s.txId == 0) slot = &s;
  }
  if (!slot) return true;
  if (slot->txId == p.tx_id && slot->bootId == p.boot_id) {
    if (p.sequence == slot->lastSequence) return false;
    if (p.sequence > slot->lastSequence + 1) missedPackets += p.sequence - slot->lastSequence - 1;
  } else if (slot->txId == p.tx_id) {
    restarts++;
    Serial.println("Transmitter restart detected");
  }
  *slot = {p.tx_id, p.boot_id, p.sequence};
  return true;
}

void printRecord(const Record &r) {
  const TelemetryPacket &p = r.packet;
  Serial.printf("\nTX-%04u boot=%lu seq=%lu uptime=%lus fw=%u.%u.%u RSSI=%d SNR=%.2f\n", p.tx_id, (unsigned long)p.boot_id,
                (unsigned long)p.sequence, (unsigned long)p.uptime_s, p.fw[0], p.fw[1], p.fw[2], r.rssi, r.snr);
  if (p.flags & F_BMP_OK) Serial.printf("  env  %.2f C  %.2f hPa  %.2f m\n", p.temperature / 100.0, p.pressure / 100.0, p.baro_altitude / 100.0);
  else Serial.println("  env  unavailable");
  if (p.flags & F_MPU_OK) Serial.printf("  imu  a=%.3f,%.3f,%.3f g=%.2f,%.2f,%.2f rpy=%.1f,%.1f,%.1f %.1f C\n",
      p.accel[0] / 1000.0, p.accel[1] / 1000.0, p.accel[2] / 1000.0, p.gyro[0] / 100.0, p.gyro[1] / 100.0, p.gyro[2] / 100.0,
      p.roll / 100.0, p.pitch / 100.0, p.yaw / 100.0, p.mpu_temperature / 100.0);
  else Serial.println("  imu  unavailable");
  if (p.flags & F_GPS_FIX) Serial.printf("  gps  %.7f,%.7f alt=%.1f speed=%.2f sats=%u/%u hdop=%.2f\n", p.latitude / 1e7,
      p.longitude / 1e7, p.gps_altitude / 100.0, p.speed / 100.0, p.sats_used, p.sats_in_view, p.hdop / 100.0);
  else Serial.printf("  gps  no fix (%s), sats=%u/%u\n", p.flags & F_GPS_COMM ? "receiving" : "NOT communicating", p.sats_used, p.sats_in_view);
  Serial.printf("  link received=%lu missed=%lu invalid=%lu dup=%lu queue=%u dropped=%lu http=%d\n", (unsigned long)received,
                (unsigned long)missedPackets, (unsigned long)invalidPackets, (unsigned long)duplicatePackets,
                (unsigned)uxQueueMessagesWaiting(queue), (unsigned long)queueDropped, lastHttpStatus);
}

// Sent right after a packet arrives, while the transmitter is listening. Repeated on each
// packet until the transmitter comes back with a new boot id, or a minute passes.
void sendRestart(const TelemetryPacket &p) {
  static uint32_t targetBoot = 0;
  if (!rebootTxId || p.tx_id != rebootTxId) return;
  if ((int32_t)(millis() - rebootTxUntil) > 0 || (targetBoot && p.boot_id != targetBoot)) {
    Serial.println(targetBoot && p.boot_id != targetBoot ? "Transmitter restarted" : "Restart command timed out");
    rebootTxId = 0;
    targetBoot = 0;
    return;
  }
  LinkCommand c = {LINK_CMD_MAGIC, 1, LINK_CMD_REBOOT, p.tx_id, p.boot_id, {0}};
  if (!linkSign(c, c.mac)) {
    Serial.println("No link_key.h: cannot restart the transmitter");
    rebootTxId = 0;
    return;
  }
  targetBoot = p.boot_id;
  delay(30);
  LoRa.beginPacket();
  LoRa.write((const uint8_t *)&c, sizeof(c));
  LoRa.endPacket();
  Serial.println("Restart command sent to transmitter");
}

void readRadio() {
  int size = LoRa.parsePacket();
  if (!size) return;
  Record r = {};
  if (size != sizeof(TelemetryPacket)) {
    invalidPackets++;
    while (LoRa.available()) LoRa.read();
    Serial.printf("Ignored packet of %d bytes\n", size);
    return;
  }
  LoRa.readBytes((uint8_t *)&r.packet, sizeof(r.packet));
  const TelemetryPacket &p = r.packet;
  if (p.magic != TCC_MAGIC || p.version != TCC_VERSION || tccCrc16((const uint8_t *)&p, sizeof(p) - 2) != p.crc16) {
    invalidPackets++;
    Serial.println("Ignored packet: bad magic, version or CRC");
    return;
  }
  if (!track(p)) {
    duplicatePackets++;
    return;
  }
  received++;
  r.rssi = LoRa.packetRssi();
  r.snr = LoRa.packetSnr();
  r.rxMs = uptimeMs();
  r.rxEpoch = clockSynced() ? time(nullptr) : 0;
  sendRestart(p);

  if (xQueueSend(queue, &r, 0) != pdTRUE) {
    Record oldest;  // make room: newest data matters most
    if (xQueueReceive(queue, &oldest, 0) == pdTRUE) queueDropped++;
    if (xQueueSend(queue, &r, 0) != pdTRUE) queueDropped++;
  }
  portENTER_CRITICAL(&latestLock);
  latest = r;
  haveLatest = true;
  portEXIT_CRITICAL(&latestLock);
  printRecord(r);
}

// ---------------------------------------------------------------- JSON
void isoTime(char *out, size_t size, time_t t) {
  struct tm tm;
  gmtime_r(&t, &tm);
  strftime(out, size, "%Y-%m-%dT%H:%M:%SZ", &tm);
}

// Invalid values are sent as null, never as zero.
template <typename T>
void put(JsonObject o, const char *key, bool valid, T value) {
  if (valid) o[key] = value;
  else o[key] = nullptr;
}

void toJson(const Record &r, JsonObject o) {
  const TelemetryPacket &p = r.packet;
  char text[32];
  o["protocol_version"] = p.version;
  snprintf(text, sizeof(text), "TX-%04u", p.tx_id);
  o["transmitter_id"] = String(text);
  o["boot_id"] = p.boot_id;
  o["sequence"] = p.sequence;
  o["tx_uptime_s"] = p.uptime_s;
  snprintf(text, sizeof(text), "%u.%u.%u", p.fw[0], p.fw[1], p.fw[2]);
  o["tx_firmware_version"] = String(text);
  o["tx_interval_ms"] = p.tx_interval_ms;
  o["tx_completed"] = p.tx_completed;
  o["packet_size"] = sizeof(TelemetryPacket);
  o["rx_uptime_ms"] = r.rxMs;
  if (r.rxEpoch) {
    isoTime(text, sizeof(text), r.rxEpoch);
    o["rx_time"] = String(text);
  } else {
    o["rx_time"] = nullptr;
  }
  o["rssi_dbm"] = r.rssi;
  o["snr_db"] = r.snr;

  bool env = p.flags & F_BMP_OK, imu = p.flags & F_MPU_OK, fix = p.flags & F_GPS_FIX;
  JsonObject b = o["bmp"].to<JsonObject>();
  b["ok"] = env;
  put(b, "temperature_c", env, p.temperature / 100.0);
  put(b, "pressure_hpa", env, p.pressure / 100.0);
  put(b, "baro_altitude_m", env, p.baro_altitude / 100.0);
  b["sea_level_hpa"] = p.sea_level / 10.0;
  b["errors"] = p.bmp_errors;

  JsonObject m = o["mpu"].to<JsonObject>();
  m["ok"] = imu;
  put(m, "calibrated", imu, (bool)(p.flags & F_CALIBRATED));
  put(m, "moving", imu, (bool)(p.flags & F_MOVING));
  const char *a[] = {"accel_x", "accel_y", "accel_z"}, *g[] = {"gyro_x", "gyro_y", "gyro_z"};
  for (int i = 0; i < 3; i++) {
    put(m, a[i], imu, p.accel[i] / 1000.0);
    put(m, g[i], imu, p.gyro[i] / 100.0);
  }
  put(m, "temperature_c", imu, p.mpu_temperature / 100.0);
  put(m, "roll_deg", imu, p.roll / 100.0);
  put(m, "pitch_deg", imu, p.pitch / 100.0);
  put(m, "yaw_deg", imu, p.yaw / 100.0);
  m["errors"] = p.mpu_errors;

  JsonObject s = o["gps"].to<JsonObject>();
  s["comm_ok"] = (bool)(p.flags & F_GPS_COMM);
  s["fix"] = fix;
  put(s, "latitude", fix, p.latitude / 1e7);
  put(s, "longitude", fix, p.longitude / 1e7);
  put(s, "altitude_m", (p.flags & F_GPS_ALT) != 0, p.gps_altitude / 100.0);
  put(s, "speed_kmh", (p.flags & F_GPS_MOTION) != 0, p.speed / 100.0);
  put(s, "course_deg", (p.flags & F_GPS_MOTION) != 0, p.course / 100.0);
  s["sats_in_view"] = min((int)p.sats_in_view, 64);
  s["sats_used"] = min((int)p.sats_used, 64);
  put(s, "fix_quality", p.fix_quality <= 8, p.fix_quality);
  put(s, "fix_type", p.fix_type >= 1 && p.fix_type <= 3, p.fix_type);
  put(s, "hdop", (p.flags & F_GPS_HDOP) != 0, p.hdop / 100.0);
  if (p.flags & F_GPS_TIME) {
    snprintf(text, sizeof(text), "%04lu-%02lu-%02luT%02lu:%02lu:%02luZ", (unsigned long)(p.gps_date / 10000),
             (unsigned long)(p.gps_date / 100 % 100), (unsigned long)(p.gps_date % 100), (unsigned long)(p.gps_time / 10000),
             (unsigned long)(p.gps_time / 100 % 100), (unsigned long)(p.gps_time % 100));
    s["utc"] = String(text);
  } else {
    s["utc"] = nullptr;
  }
  put(s, "age_ms", fix, p.gps_age_ms);
  s["new_bytes"] = p.gps_new_bytes;
  s["total_bytes"] = p.gps_total_bytes;
  s["sentences_ok"] = p.gps_sentences_ok;
  s["checksum_fail"] = p.gps_checksum_fail;
  s["sentences_fix"] = p.gps_sentences_fix;
  put(s, "ttff_s", p.gps_ttff_s != 0xFFFFFFFF, p.gps_ttff_s);
  s["fix_lost"] = p.gps_fix_lost;
}

// ---------------------------------------------------------------- network side
Record batch[BATCH_SIZE];

int upload(size_t count) {
  JsonDocument doc;
  JsonObject rx = doc["receiver"].to<JsonObject>();
  rx["receiver_id"] = RECEIVER_ID;
  rx["firmware_version"] = FW_VERSION;
  rx["uptime_ms"] = uptimeMs();
  rx["wifi_connected"] = true;
  rx["wifi_rssi_dbm"] = WiFi.RSSI();
  rx["last_http_status"] = lastHttpStatus;
  rx["failed_uploads"] = failedUploads;
  rx["queue_size"] = uxQueueMessagesWaiting(queue) + count;
  rx["queue_dropped"] = queueDropped;
  rx["invalid_packets"] = invalidPackets;
  rx["duplicate_packets"] = duplicatePackets;
  JsonArray records = doc["records"].to<JsonArray>();
  for (size_t i = 0; i < count; i++) toJson(batch[i], records.add<JsonObject>());
  String body;
  serializeJson(doc, body);

  String url = API_URL;
  WiFiClientSecure tls;
  WiFiClient plain;
  HTTPClient http;
  http.setConnectTimeout(8000);
  http.setTimeout(10000);
  bool begun;
  if (url.startsWith("https://")) {
#ifdef SERVER_CA_PEM
    tls.setCACert(SERVER_CA_PEM);
#else
    tls.useBuiltinCACertBundle();
#endif
    tls.setHandshakeTimeout(10);
    begun = http.begin(tls, url);
  } else {
#ifdef ALLOW_PLAIN_HTTP
    begun = http.begin(plain, url);
#else
    Serial.println("API_URL must start with https://");
    return -100;
#endif
  }
  if (!begun) return -101;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_API_KEY);
  int status = http.POST(body);
  if (status == 200) {
    JsonDocument reply;
    if (!deserializeJson(reply, http.getString())) {
      for (JsonObject item : reply["data"]["rejected"].as<JsonArray>())
        Serial.printf("Server rejected record %d: %s\n", item["index"].as<int>(), item["reason"].as<const char *>());
      for (JsonObject command : reply["data"]["commands"].as<JsonArray>()) {
        String type = command["type"] | "", device = command["device_id"] | "";
        if (type != "reboot") continue;
        if (device == RECEIVER_ID) {
          rebootSelf = true;
        } else if (device.startsWith("TX-")) {
          rebootTxUntil = millis() + 60000;
          rebootTxId = device.substring(3).toInt();
          Serial.println("Restart requested for " + device);
        }
      }
    }
  }
  http.end();
  return status;
}

#if ENABLE_LOCAL_AP
WebServer server(80);

void startLocalPage() {
  server.on("/", [] {
    server.send(200, "text/html",
      "<!doctype html><meta name=viewport content='width=device-width'><title>CanSat ground</title>"
      "<style>body{font:16px system-ui;background:#080e1b;color:#e6edf7;padding:16px}pre{white-space:pre-wrap}</style>"
      "<h2>CanSat ground station (local)</h2><pre id=o>Waiting...</pre>"
      "<script>setInterval(async()=>{const r=await fetch('/latest');o.textContent=JSON.stringify(await r.json(),null,2)},2000)</script>");
  });
  server.on("/latest", [] {
    Record copy;
    bool have;
    portENTER_CRITICAL(&latestLock);
    copy = latest;
    have = haveLatest;
    portEXIT_CRITICAL(&latestLock);
    JsonDocument doc;
    if (have) {
      toJson(copy, doc.to<JsonObject>());
      doc["seconds_ago"] = (uptimeMs() - copy.rxMs) / 1000;
    }
    String out;
    serializeJson(doc, out);
    server.send(200, "application/json", out);
  });
  server.begin();
}
#endif

void networkTask(void *) {
  const bool station = strlen(WIFI_SSID) > 0;
#if ENABLE_LOCAL_AP
  WiFi.mode(station ? WIFI_AP_STA : WIFI_AP);
  WiFi.softAP(AP_SSID, AP_PASSWORD);
  Serial.printf("Local page: http://%s\n", WiFi.softAPIP().toString().c_str());
  startLocalPage();
#else
  WiFi.mode(WIFI_STA);
#endif
  if (station) {
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    configTime(0, 0, "pool.ntp.org", "time.google.com");
  }

  size_t count = 0;
  uint64_t nextAttempt = 0, lastSuccess = 0, lastReconnect = 0;
  uint32_t backoff = 2000;
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(20));
#if ENABLE_LOCAL_AP
    server.handleClient();
#endif
    if (!station) continue;
    if (WiFi.status() != WL_CONNECTED) {
      if (uptimeMs() - lastReconnect > 15000) {
        lastReconnect = uptimeMs();
        Serial.println("Wi-Fi disconnected, reconnecting");
        WiFi.reconnect();
      }
      continue;
    }
    // Certificate validity cannot be checked before the clock is set.
    if (!clockSynced() || uptimeMs() < nextAttempt) continue;

    while (count < BATCH_SIZE && xQueueReceive(queue, &batch[count], 0) == pdTRUE) count++;
    pendingCount = count;
    if (count == 0 && uptimeMs() - lastSuccess < HEARTBEAT_MS) continue;

    int status = upload(count);
    // A transmitter restart must be passed on first, or restarting here would forget it.
    if (rebootSelf && (!rebootTxId || (int32_t)(millis() - rebootTxUntil) > 0)) {
      Serial.println("Restart requested from the website, restarting");
      delay(200);
      ESP.restart();
    }
    lastHttpStatus = status;
    if (status == 200) {
      count = 0;
      lastSuccess = uptimeMs();
      backoff = 2000;
      nextAttempt = uptimeMs() + 500;  // pace backlog replay below the server rate limit
    } else {
      failedUploads++;
      if (status == 400 || status == 413 || status == 422) {
        // The server will never accept this batch; drop it and report it as dropped.
        queueDropped += count;
        Serial.printf("Batch of %u refused (HTTP %d), dropped\n", (unsigned)count, status);
        count = 0;
      }
      Serial.printf("Upload failed (%d), retry in %lu s\n", status, (unsigned long)(backoff / 1000));
      nextAttempt = uptimeMs() + backoff;
      backoff = min(backoff * 2, (uint32_t)MAX_BACKOFF_MS);
    }
    pendingCount = count;
  }
}

// ---------------------------------------------------------------- setup
bool loraReady = false;

void beginLora() {
  LoRa.setPins(PIN_LORA_NSS, PIN_LORA_RST, PIN_LORA_DIO0);
  loraReady = LoRa.begin(LORA_FREQUENCY_HZ);
  if (!loraReady) {
    Serial.println("LoRa radio not responding (will retry)");
    return;
  }
  LoRa.setSpreadingFactor(LORA_SPREADING);
  LoRa.setSignalBandwidth(LORA_BANDWIDTH);
  LoRa.setCodingRate4(LORA_CODING_RATE);
  LoRa.setSyncWord(LORA_SYNC_WORD);
  LoRa.enableCrc();
  Serial.println("LoRa listening");
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_SD_CS, OUTPUT);
  digitalWrite(PIN_SD_CS, HIGH);
  queue = xQueueCreate(QUEUE_LENGTH, sizeof(Record));
  if (!queue) {
    Serial.println("Not enough memory for the queue");
    ESP.restart();
  }
  SPI.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI, PIN_LORA_NSS);
  beginLora();
  xTaskCreatePinnedToCore(networkTask, "network", 12288, nullptr, 1, nullptr, 0);
}

void loop() {
  static uint32_t lastRetry = 0;
  if (!loraReady && millis() - lastRetry > 5000) {
    lastRetry = millis();
    beginLora();
  }
  if (loraReady) readRadio();
  delay(1);
}
