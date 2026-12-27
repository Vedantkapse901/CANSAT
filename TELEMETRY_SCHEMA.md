# Telemetry Schema (protocol version 1)

Single source of truth for firmware, backend, web and mobile. Changing a field means bumping the
protocol version and updating `firmware/shared/telemetry_packet.h`, `backend/src/Telemetry.php`,
`web/src/types.ts` and `mobile/lib/models.dart`.

## 1. LoRa binary packet

Little-endian (native ESP32), `#pragma pack(1)`, fixed length **128 bytes** (LoRa maximum is 255,
so no segmentation is needed). Sent with LoRa hardware CRC *and* a trailing CRC-16/CCITT-FALSE
(poly 0x1021, init 0xFFFF) over all preceding bytes.

Approximate airtime at SF7 / 125 kHz / CR 4/5 / 8-symbol preamble: about 210 ms, i.e. ~4 % duty
cycle at a 5 s interval. Check the limit that applies to your band.

| Offset | Size | Type | Field | Unit / encoding |
|---|---|---|---|---|
| 0 | 1 | u8 | magic | 0xC5 |
| 1 | 1 | u8 | version | 1 |
| 2 | 2 | u16 | tx_id | transmitter number (1–65535) |
| 4 | 4 | u32 | boot_id | random per boot |
| 8 | 4 | u32 | sequence | starts at 1 each boot |
| 12 | 4 | u32 | uptime_s | seconds |
| 16 | 2 | u16 | flags | see below |
| 18 | 3 | u8[3] | firmware | major, minor, patch |
| 21 | 2 | u16 | tx_interval_ms | ms |
| 23 | 2 | i16 | temperature | 0.01 °C |
| 25 | 4 | u32 | pressure | Pa |
| 29 | 4 | i32 | baro_altitude | cm |
| 33 | 2 | u16 | sea_level | 0.1 hPa |
| 35 | 6 | i16×3 | accel x,y,z | 0.001 m/s² |
| 41 | 6 | i16×3 | gyro x,y,z | 0.01 °/s |
| 47 | 2 | i16 | mpu_temperature | 0.01 °C |
| 49 | 2 | i16 | roll | 0.01 ° |
| 51 | 2 | i16 | pitch | 0.01 ° |
| 53 | 2 | i16 | yaw (relative, drifts) | 0.01 ° |
| 55 | 4 | i32 | latitude | 1e-7 ° |
| 59 | 4 | i32 | longitude | 1e-7 ° |
| 63 | 4 | i32 | gps_altitude | cm |
| 67 | 2 | u16 | speed | 0.01 km/h |
| 69 | 2 | u16 | course | 0.01 ° |
| 71 | 1 | u8 | sats_in_view | |
| 72 | 1 | u8 | sats_used | |
| 73 | 1 | u8 | fix_quality | NMEA GGA field 6 |
| 74 | 1 | u8 | fix_type | NMEA GSA: 1 none, 2 2D, 3 3D |
| 75 | 2 | u16 | hdop | 0.01 |
| 77 | 4 | u32 | gps_date | YYYYMMDD (UTC) |
| 81 | 4 | u32 | gps_time | HHMMSS (UTC) |
| 85 | 4 | u32 | gps_age_ms | age of position |
| 89 | 4 | u32 | gps_new_bytes | since previous packet |
| 93 | 4 | u32 | gps_total_bytes | |
| 97 | 4 | u32 | gps_sentences_ok | checksum passed |
| 101 | 4 | u32 | gps_checksum_fail | |
| 105 | 4 | u32 | gps_sentences_fix | |
| 109 | 4 | u32 | gps_ttff_s | 0xFFFFFFFF = no fix yet |
| 113 | 2 | u16 | gps_fix_lost | count |
| 115 | 2 | u16 | bmp_errors | count |
| 117 | 2 | u16 | mpu_errors | count |
| 119 | 4 | u32 | tx_completed | local transmissions finished (not delivery) |
| 123 | 3 | u8[3] | reserved | 0 |
| 126 | 2 | u16 | crc16 | |

### Flags

| Bit | Meaning |
|---|---|
| 0 | BMP280 reading valid |
| 1 | MPU6050 reading valid |
| 2 | GPS UART communicating |
| 3 | GPS position valid (fix) |
| 4 | GPS date/time valid |
| 5 | MPU6050 gyro calibrated |
| 6 | Device moving |
| 7 | GPS altitude valid |
| 8 | Speed and course valid |
| 9 | HDOP valid |

A cleared validity flag means the corresponding values are **null** downstream. Zero is never used
to mean "missing".

## 2. JSON upload (receiver → server)

`POST /api/v1/telemetry/batch` with header `X-Device-Key: <receiver key>`.

```json
{
  "receiver": {
    "receiver_id": "RX-0001",
    "firmware_version": "1.0.0",
    "uptime_ms": 913000,
    "wifi_connected": true,
    "wifi_rssi_dbm": -61,
    "last_http_status": 200,
    "failed_uploads": 0,
    "queue_size": 0,
    "queue_dropped": 0,
    "invalid_packets": 0,
    "duplicate_packets": 0
  },
  "records": [
    {
      "protocol_version": 1,
      "transmitter_id": "TX-0001",
      "boot_id": 2882400001,
      "sequence": 42,
      "tx_uptime_s": 215,
      "tx_firmware_version": "1.0.0",
      "tx_interval_ms": 5000,
      "tx_completed": 41,
      "packet_size": 128,
      "rx_uptime_ms": 912000,
      "rx_time": "2026-12-27T16:30:00Z",
      "rssi_dbm": -87,
      "snr_db": 8.25,
      "bmp": { "ok": true, "temperature_c": 27.41, "pressure_hpa": 1008.32,
               "baro_altitude_m": 41.2, "sea_level_hpa": 1013.25, "errors": 0 },
      "mpu": { "ok": true, "calibrated": true, "moving": false,
               "accel_x": 0.02, "accel_y": -0.11, "accel_z": 9.79,
               "gyro_x": 0.1, "gyro_y": -0.2, "gyro_z": 0.0,
               "temperature_c": 31.2, "roll_deg": -0.64, "pitch_deg": -0.12,
               "yaw_deg": 3.1, "errors": 0 },
      "gps": { "comm_ok": true, "fix": true,
               "latitude": 18.52043, "longitude": 73.85674, "altitude_m": 560.4,
               "speed_kmh": 0.4, "course_deg": 182.5,
               "sats_in_view": 11, "sats_used": 8, "fix_quality": 1, "fix_type": 3,
               "hdop": 1.1, "utc": "2026-12-27T16:29:59Z", "age_ms": 240,
               "new_bytes": 2310, "total_bytes": 99000, "sentences_ok": 1500,
               "checksum_fail": 2, "sentences_fix": 1200, "ttff_s": 48, "fix_lost": 0 }
    }
  ]
}
```

`records` may be empty (receiver heartbeat). Every measurement may be `null`. `rx_time` is null until
NTP has synchronised; the server then derives the reception time from the uptime difference.

`POST /api/v1/telemetry/ingest` accepts the same `receiver` object plus a single `record`.

## 3. Derived by the server

`accel_magnitude`, `gyro_magnitude`, `motion_status` (`stationary`/`moving`/null), `measured_at`,
`received_at`, `maps_url`, distance travelled, packet loss (sequence gaps within a boot),
transmitter restarts (boot_id change), online/offline and stale state.

Humidity is not part of this schema: the BMP280 does not measure it. A BME280 mode would be
protocol version 2.
