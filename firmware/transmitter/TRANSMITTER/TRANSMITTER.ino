// CanSat telemetry transmitter: BMP280 + MPU6050 + NEO-6M -> LoRa (protocol v1).
#include <HardwareSerial.h>
#include <LoRa.h>
#include <SPI.h>
#include <TinyGPS++.h>
#include <Wire.h>
#include <esp_random.h>

#include "config.h"
#include "telemetry_packet.h"
#include "link_command.h"

#if USE_BME280
#include <Adafruit_BME280.h>
Adafruit_BME280 env;
#else
#include <Adafruit_BMP280.h>
Adafruit_BMP280 env;
#endif

const float G = 9.80665f;
const uint8_t MPU_ADDR = 0x68;

HardwareSerial gpsSerial(2);
TinyGPSPlus gps;
TinyGPSCustom satsInView(gps, "GPGSV", 3);
TinyGPSCustom gsaFixType(gps, "GPGSA", 2);
TinyGPSCustom ggaQuality(gps, "GPGGA", 6);

uint32_t bootId, sequence = 0, txCompleted = 0;
bool loraReady = false, txPending = false;

// --- environment sensor ---
bool envReady = false;
uint8_t envAddress = 0;
uint16_t envErrors = 0;
float temperatureC, pressurePa;

// --- IMU ---
bool mpuReady = false, calibrated = false, moving = false;
uint16_t mpuErrors = 0;
float accel[3], gyro[3], gyroBias[3] = {0, 0, 0}, mpuTempC;
float roll = 0, pitch = 0, yaw = 0;
bool orientationSeeded = false;
uint32_t lastImuUs = 0, movingUntil = 0;
// calibration accumulator
uint16_t calCount = 0;
float calSum[3], calMin[3], calMax[3];

// --- GPS ---
uint32_t lastGpsByteMs = 0, bytesAtLastPacket = 0, ttffS = 0xFFFFFFFF;
uint16_t fixLost = 0;
bool hadFix = false;

bool i2cPresent(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}

// ---------------------------------------------------------------- environment sensor
void beginEnv() {
  envReady = false;
  for (uint8_t address : {0x76, 0x77}) {
    if (i2cPresent(address) && env.begin(address)) {
      envAddress = address;
      envReady = true;
      Serial.printf("Environment sensor at 0x%02X\n", address);
      return;
    }
  }
  Serial.println("Environment sensor not found (will retry)");
}

void readEnv() {
  if (!envReady) {
    envErrors++;
    beginEnv();
    if (!envReady) return;
  }
  if (!i2cPresent(envAddress)) {
    envReady = false;
    envErrors++;
    return;
  }
  temperatureC = env.readTemperature();
  pressurePa = env.readPressure();
  if (isnan(temperatureC) || isnan(pressurePa) || pressurePa < 30000 || pressurePa > 110000 || temperatureC < -40 || temperatureC > 85) {
    envReady = false;
    envErrors++;
  }
}

// ---------------------------------------------------------------- MPU6050 (raw registers)
bool mpuWrite(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

void beginMpu() {
  mpuReady = i2cPresent(MPU_ADDR) && mpuWrite(0x6B, 0x01)  // wake, gyro clock
             && mpuWrite(0x1A, 0x03)                        // 44 Hz low-pass
             && mpuWrite(0x1B, 0x00)                        // +/-250 deg/s
             && mpuWrite(0x1C, 0x00);                       // +/-2 g
  calCount = 0;
  orientationSeeded = false;
  if (!mpuReady) Serial.println("MPU6050 not found (will retry)");
}

// Gyro bias is learned from 200 consecutive still samples (2 s). Movement restarts the window.
void calibrate(const float raw[3]) {
  if (calibrated) return;
  for (int i = 0; i < 3; i++) {
    if (calCount == 0) {
      calSum[i] = 0;
      calMin[i] = calMax[i] = raw[i];
    }
    calSum[i] += raw[i];
    calMin[i] = min(calMin[i], raw[i]);
    calMax[i] = max(calMax[i], raw[i]);
    if (calMax[i] - calMin[i] > 3.0f) {
      calCount = 0;
      return;
    }
  }
  if (++calCount >= 200) {
    for (int i = 0; i < 3; i++) gyroBias[i] = calSum[i] / calCount;
    calibrated = true;
    yaw = 0;
    Serial.println("Gyroscope calibrated");
  }
}

void sampleImu() {
  uint32_t now = micros();
  if (now - lastImuUs < 10000) return;  // 100 Hz
  float dt = (now - lastImuUs) * 1e-6f;
  lastImuUs = now;
  if (!mpuReady) return;

  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom((int)MPU_ADDR, 14) != 14) {
    mpuReady = false;
    mpuErrors++;
    return;
  }
  int16_t v[7];
  for (int i = 0; i < 7; i++) {
    uint8_t hi = Wire.read();
    v[i] = (int16_t)((hi << 8) | Wire.read());
  }
  float rawGyro[3];
  for (int i = 0; i < 3; i++) {
    accel[i] = v[i] / 16384.0f * G;
    rawGyro[i] = v[4 + i] / 131.0f;
  }
  mpuTempC = v[3] / 340.0f + 36.53f;
  calibrate(rawGyro);
  for (int i = 0; i < 3; i++) gyro[i] = rawGyro[i] - gyroBias[i];

  float magnitude = sqrtf(accel[0] * accel[0] + accel[1] * accel[1] + accel[2] * accel[2]);
  float rotation = sqrtf(gyro[0] * gyro[0] + gyro[1] * gyro[1] + gyro[2] * gyro[2]);
  if (fabsf(magnitude - G) > 0.8f || rotation > 10) movingUntil = millis() + 1000;
  moving = (int32_t)(movingUntil - millis()) > 0;

  // Complementary filter on Euler angles; yaw is gyro-only (relative, drifts).
  float accRoll = atan2f(accel[1], accel[2]) * RAD_TO_DEG;
  float accPitch = atan2f(-accel[0], sqrtf(accel[1] * accel[1] + accel[2] * accel[2])) * RAD_TO_DEG;
  if (!orientationSeeded || dt > 0.5f) {
    roll = accRoll;
    pitch = accPitch;
    orientationSeeded = true;
    return;
  }
  float r = roll * DEG_TO_RAD, p = constrain(pitch, -85.0f, 85.0f) * DEG_TO_RAD;
  roll += (gyro[0] + sinf(r) * tanf(p) * gyro[1] + cosf(r) * tanf(p) * gyro[2]) * dt;
  pitch += (cosf(r) * gyro[1] - sinf(r) * gyro[2]) * dt;
  yaw += (sinf(r) * gyro[1] + cosf(r) * gyro[2]) / cosf(p) * dt;
  // Trust the accelerometer only when it is measuring mostly gravity.
  if (fabsf(magnitude - G) < 1.5f) {
    float dr = accRoll - roll;
    if (dr > 180) dr -= 360;
    if (dr < -180) dr += 360;
    roll += 0.02f * dr;
    pitch += 0.02f * (accPitch - pitch);
  }
  while (roll > 180) roll -= 360;
  while (roll < -180) roll += 360;
  while (yaw > 180) yaw -= 360;
  while (yaw < -180) yaw += 360;
}

// ---------------------------------------------------------------- GPS
bool hasFix() { return gps.location.isValid() && gps.location.age() < 3000 && atoi(ggaQuality.value()) > 0; }

void readGps() {
  while (gpsSerial.available()) {
    gps.encode(gpsSerial.read());
    lastGpsByteMs = millis();
  }
  bool fix = hasFix();
  if (fix && ttffS == 0xFFFFFFFF) ttffS = millis() / 1000;
  if (hadFix && !fix) fixLost++;
  hadFix = fix;
}

// ---------------------------------------------------------------- LoRa
uint8_t loraRegister(uint8_t address, int value = -1) {
  SPI.beginTransaction(SPISettings(8000000, MSBFIRST, SPI_MODE0));
  digitalWrite(PIN_LORA_NSS, LOW);
  SPI.transfer(value < 0 ? address & 0x7F : address | 0x80);
  uint8_t result = SPI.transfer(value < 0 ? 0 : value);
  digitalWrite(PIN_LORA_NSS, HIGH);
  SPI.endTransaction();
  return result;
}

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
  LoRa.setTxPower(LORA_TX_POWER_DBM);
  LoRa.enableCrc();
  Serial.println("LoRa ready");
}

// TxDone is read from the IRQ register so that DIO0 is not needed.
void checkTxDone() {
  if (txPending && (loraRegister(0x12) & 0x08)) {
    loraRegister(0x12, 0x08);
    txPending = false;
    txCompleted++;
  }
}

// Between transmissions the radio listens for a signed restart command.
void listenForCommand() {
  if (!loraReady || txPending) return;
  if (LoRa.parsePacket() != sizeof(LinkCommand)) return;
  LinkCommand c;
  LoRa.readBytes((uint8_t *)&c, sizeof(c));
  uint8_t expected[8], difference = 0;
  if (c.magic != LINK_CMD_MAGIC || c.version != 1 || c.type != LINK_CMD_REBOOT || c.tx_id != TX_ID || c.boot_id != bootId) return;
  if (!linkSign(c, expected)) return;
  for (int i = 0; i < 8; i++) difference |= expected[i] ^ c.mac[i];
  if (difference) return;
  Serial.println("Restart command received, restarting");
  delay(100);
  ESP.restart();
}

int16_t s16(float v) { return (int16_t)constrain(lroundf(v), -32767L, 32767L); }

void transmit() {
  readEnv();
  if (!mpuReady) {
    mpuErrors++;
    beginMpu();
  }

  TelemetryPacket p = {};
  p.magic = TCC_MAGIC;
  p.version = TCC_VERSION;
  p.tx_id = TX_ID;
  p.boot_id = bootId;
  p.sequence = ++sequence;
  p.uptime_s = millis() / 1000;
  p.fw[0] = FW_MAJOR;
  p.fw[1] = FW_MINOR;
  p.fw[2] = FW_PATCH;
  p.tx_interval_ms = TX_INTERVAL_MS;
  p.sea_level = (uint16_t)lroundf(SEA_LEVEL_HPA * 10);

  if (envReady) {
    p.flags |= F_BMP_OK;
    p.temperature = s16(temperatureC * 100);
    p.pressure = (uint32_t)lroundf(pressurePa);
    float altitude = 44330.0f * (1.0f - powf(pressurePa / (SEA_LEVEL_HPA * 100.0f), 0.1903f));
    p.baro_altitude = (int32_t)lroundf(altitude * 100);
  }
  if (mpuReady && orientationSeeded) {
    p.flags |= F_MPU_OK;
    if (calibrated) p.flags |= F_CALIBRATED;
    if (moving) p.flags |= F_MOVING;
    for (int i = 0; i < 3; i++) {
      p.accel[i] = s16(accel[i] * 1000);
      p.gyro[i] = s16(gyro[i] * 100);
    }
    p.mpu_temperature = s16(mpuTempC * 100);
    p.roll = s16(roll * 100);
    p.pitch = s16(pitch * 100);
    p.yaw = s16(yaw * 100);
  }

  uint32_t totalBytes = gps.charsProcessed();
  if (lastGpsByteMs && millis() - lastGpsByteMs < 3000) p.flags |= F_GPS_COMM;
  p.sats_in_view = satsInView.isValid() && satsInView.age() < 10000 ? atoi(satsInView.value()) : 0;
  p.sats_used = gps.satellites.isValid() && gps.satellites.age() < 3000 ? gps.satellites.value() : 0;
  p.fix_quality = atoi(ggaQuality.value());
  p.fix_type = atoi(gsaFixType.value());
  if (hasFix()) {
    p.flags |= F_GPS_FIX;
    p.latitude = (int32_t)llround(gps.location.lat() * 1e7);
    p.longitude = (int32_t)llround(gps.location.lng() * 1e7);
    p.gps_age_ms = gps.location.age();
    if (gps.altitude.isValid()) {
      p.flags |= F_GPS_ALT;
      p.gps_altitude = (int32_t)llround(gps.altitude.meters() * 100);
    }
    if (gps.speed.isValid() && gps.course.isValid()) {
      p.flags |= F_GPS_MOTION;
      p.speed = (uint16_t)min(65535.0, gps.speed.kmph() * 100);
      p.course = (uint16_t)min(36000.0, gps.course.deg() * 100);
    }
  }
  if (gps.hdop.isValid() && gps.hdop.age() < 3000) {
    p.flags |= F_GPS_HDOP;
    p.hdop = (uint16_t)min(65535L, (long)gps.hdop.value());
  }
  if (gps.date.isValid() && gps.time.isValid() && gps.date.year() >= 2024 && gps.time.age() < 3000) {
    p.flags |= F_GPS_TIME;
    p.gps_date = gps.date.year() * 10000UL + gps.date.month() * 100UL + gps.date.day();
    p.gps_time = gps.time.hour() * 10000UL + gps.time.minute() * 100UL + gps.time.second();
  }
  p.gps_new_bytes = totalBytes - bytesAtLastPacket;
  bytesAtLastPacket = totalBytes;
  p.gps_total_bytes = totalBytes;
  p.gps_sentences_ok = gps.passedChecksum();
  p.gps_checksum_fail = gps.failedChecksum();
  p.gps_sentences_fix = gps.sentencesWithFix();
  p.gps_ttff_s = ttffS;
  p.gps_fix_lost = fixLost;
  p.bmp_errors = envErrors;
  p.mpu_errors = mpuErrors;
  p.tx_completed = txCompleted;
  p.crc16 = tccCrc16((const uint8_t *)&p, sizeof(p) - 2);

  Serial.printf("#%lu T=%s%.2fC P=%.2fhPa roll=%.1f pitch=%.1f GPS %s sats=%u bytes+%lu ok=%lu bad=%lu\n",
                (unsigned long)p.sequence, envReady ? "" : "(invalid) ", p.temperature / 100.0f, p.pressure / 100.0f,
                p.roll / 100.0f, p.pitch / 100.0f, p.flags & F_GPS_FIX ? "FIX" : (p.flags & F_GPS_COMM ? "no fix" : "NO DATA"),
                p.sats_used, (unsigned long)p.gps_new_bytes, (unsigned long)p.gps_sentences_ok, (unsigned long)p.gps_checksum_fail);

  if (!loraReady) beginLora();
  if (!loraReady) return;
  if (!LoRa.beginPacket()) {
    Serial.println("Radio still busy, packet skipped");
    return;
  }
  LoRa.write((const uint8_t *)&p, sizeof(p));
  LoRa.endPacket(true);  // asynchronous: sensors keep being read while it sends
  txPending = true;
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_SD_CS, OUTPUT);
  digitalWrite(PIN_SD_CS, HIGH);
  bootId = esp_random();

  Wire.begin(PIN_SDA, PIN_SCL, 100000);
  Wire.setTimeOut(20);
  gpsSerial.setRxBufferSize(4096);  // must precede begin()
  gpsSerial.begin(9600, SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);
  SPI.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI, PIN_LORA_NSS);

  Serial.printf("CanSat transmitter TX-%04u, boot %lu. Keep still for 2 s to calibrate.\n", TX_ID, (unsigned long)bootId);
  beginEnv();
  beginMpu();
  beginLora();
}

void loop() {
  static uint32_t lastTx = 0;
  readGps();
  sampleImu();
  checkTxDone();
  listenForCommand();
  if (millis() - lastTx >= TX_INTERVAL_MS) {
    lastTx = millis();
    transmit();
  }
}
