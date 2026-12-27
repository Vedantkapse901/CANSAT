export interface Device {
  id: number; device_uid: string; type: 'transmitter' | 'receiver'; name: string; description: string | null;
  receiver_id: number | null; firmware_version: string | null; is_demo: boolean; is_active: boolean;
  history_interval_s: number | null; last_seen_at: string | null; age_seconds: number | null; online: boolean;
}
export interface Receiver extends Device {
  wifi_connected: boolean | null; wifi_rssi_dbm: number | null; rx_uptime_s: number | null; last_http_status: number | null;
  failed_uploads: number | null; queue_size: number | null; queue_dropped: number | null;
  rx_invalid_packets: number | null; rx_duplicate_packets: number | null;
}
export interface Fix { latitude: number; longitude: number; altitude_m: number | null; at: string; maps_url: string }
export interface Status extends Device {
  packets_received: number | null; packets_lost: number | null; packets_duplicate: number | null; packets_invalid: number | null;
  restarts: number | null; boot_id: number | null; last_sequence: number | null; reception_percent: number | null;
  last_valid_location: Fix | null; receiver: Receiver | null;
}
type N = number | null;
type B = boolean | null;
export interface Telemetry {
  measured_at: string; received_at: string; sequence: number; boot_id: number; protocol_version: number;
  firmware_version: string | null; tx_uptime_s: N; rx_uptime_s: N; tx_interval_ms: N; tx_completed: N; packet_size: N;
  rssi_dbm: N; snr_db: N; bmp_ok: B; temperature_c: N; pressure_hpa: N; baro_altitude_m: N; sea_level_hpa: N; bmp_errors: N;
  mpu_ok: B; calibrated: B; moving: B; accel_x: N; accel_y: N; accel_z: N; accel_magnitude: N; gyro_x: N; gyro_y: N; gyro_z: N;
  gyro_magnitude: N; mpu_temperature_c: N; roll_deg: N; pitch_deg: N; yaw_deg: N; mpu_errors: N; motion_status: string | null;
  gps_comm_ok: B; gps_fix: B; latitude: N; longitude: N; gps_altitude_m: N; speed_kmh: N; course_deg: N; sats_in_view: N;
  sats_used: N; fix_quality: N; fix_type: N; hdop: N; gps_utc: string | null; gps_age_ms: N; gps_new_bytes: N; gps_total_bytes: N;
  gps_sentences_ok: N; gps_checksum_fail: N; gps_sentences_fix: N; gps_ttff_s: N; gps_fix_lost: N; maps_url: string | null;
}
export interface Latest { device: Status; telemetry: Telemetry | null; stale: boolean }
export interface History { bucket_seconds: number; fields: string[]; points: ({ t: string } & Record<string, number | null | string>)[] }
export interface Stats { samples: number; stats: Record<string, { min: number; max: number; avg: number } | null> }
export interface Alert {
  id: number; device_id: number; device_name: string; severity: 'info' | 'warning' | 'critical'; message: string;
  value: number | null; triggered_at: string; resolved_at: string | null; acknowledged_at: string | null;
}
export interface Route { points: { at: string; latitude: number; longitude: number; speed_kmh: number | null }[]; total_points: number; distance_m: number }
export interface Prefs { theme: 'dark' | 'light'; timezone: string; units: 'metric' | 'imperial'; refresh_seconds: number; default_range: string; email_alerts: boolean }
export interface Me {
  user: { id: number; email: string; name: string; role: 'admin' | 'user'; totp_enabled: boolean };
  preferences: Prefs;
  settings: { app_name: string; logo_url: string; map_tile_url: string; map_attribution: string; demo_mode: string };
  csrf_token: string;
}
