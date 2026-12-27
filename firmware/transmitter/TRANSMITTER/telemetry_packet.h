// Telemetry protocol v1. Layout is documented in TELEMETRY_SCHEMA.md.
// Arduino cannot include files from outside a sketch folder, so identical copies live in
// TRANSMITTER/ and RECEIVER/. Edit this one and copy it; tests/firmware.test.mjs checks them.
#pragma once
#include <stddef.h>
#include <stdint.h>

#define TCC_MAGIC 0xC5
#define TCC_VERSION 1

enum TccFlags : uint16_t {
  F_BMP_OK = 1 << 0,
  F_MPU_OK = 1 << 1,
  F_GPS_COMM = 1 << 2,
  F_GPS_FIX = 1 << 3,
  F_GPS_TIME = 1 << 4,
  F_CALIBRATED = 1 << 5,
  F_MOVING = 1 << 6,
  F_GPS_ALT = 1 << 7,
  F_GPS_MOTION = 1 << 8,  // speed and course
  F_GPS_HDOP = 1 << 9,
};

#pragma pack(push, 1)
struct TelemetryPacket {
  uint8_t magic, version;
  uint16_t tx_id;
  uint32_t boot_id, sequence, uptime_s;
  uint16_t flags;
  uint8_t fw[3];
  uint16_t tx_interval_ms;
  int16_t temperature;    // 0.01 C
  uint32_t pressure;      // Pa
  int32_t baro_altitude;  // cm
  uint16_t sea_level;     // 0.1 hPa
  int16_t accel[3];       // 0.001 m/s^2
  int16_t gyro[3];        // 0.01 deg/s
  int16_t mpu_temperature, roll, pitch, yaw;  // 0.01
  int32_t latitude, longitude;                // 1e-7 deg
  int32_t gps_altitude;                       // cm
  uint16_t speed, course;                     // 0.01 km/h, 0.01 deg
  uint8_t sats_in_view, sats_used, fix_quality, fix_type;
  uint16_t hdop;  // 0.01
  uint32_t gps_date, gps_time, gps_age_ms;
  uint32_t gps_new_bytes, gps_total_bytes, gps_sentences_ok, gps_checksum_fail, gps_sentences_fix, gps_ttff_s;
  uint16_t gps_fix_lost, bmp_errors, mpu_errors;
  uint32_t tx_completed;
  uint8_t reserved[3];
  uint16_t crc16;
};
#pragma pack(pop)

static_assert(sizeof(TelemetryPacket) == 128, "packet layout changed: bump TCC_VERSION and the schema");
static_assert(offsetof(TelemetryPacket, latitude) == 55, "layout mismatch with TELEMETRY_SCHEMA.md");

// CRC-16/CCITT-FALSE
inline uint16_t tccCrc16(const uint8_t *data, size_t len) {
  uint16_t crc = 0xFFFF;
  while (len--) {
    crc ^= (uint16_t)(*data++) << 8;
    for (int i = 0; i < 8; i++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
  }
  return crc;
}
