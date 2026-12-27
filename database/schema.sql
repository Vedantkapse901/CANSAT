-- Telemetry Control Center schema. MySQL 5.7+/8+ or MariaDB 10.4+. All DATETIMEs are UTC.
-- Import into an EMPTY database (phpMyAdmin > Import).
SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  name VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','user') NOT NULL DEFAULT 'user',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  totp_secret VARCHAR(64) NULL,
  totp_enabled TINYINT(1) NOT NULL DEFAULT 0,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE devices (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  device_uid VARCHAR(32) NOT NULL,
  type ENUM('transmitter','receiver') NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(500) NULL,
  receiver_id INT UNSIGNED NULL,
  firmware_version VARCHAR(20) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  is_demo TINYINT(1) NOT NULL DEFAULT 0,
  history_interval_s INT UNSIGNED NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uq_devices_uid (device_uid),
  KEY ix_devices_receiver (receiver_id),
  CONSTRAINT fk_devices_receiver FOREIGN KEY (receiver_id) REFERENCES devices(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE device_api_keys (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  device_id INT UNSIGNED NOT NULL,
  key_hash CHAR(64) NOT NULL,
  key_prefix VARCHAR(12) NOT NULL,
  created_at DATETIME NOT NULL,
  last_used_at DATETIME NULL,
  revoked_at DATETIME NULL,
  UNIQUE KEY uq_key_hash (key_hash),
  KEY ix_key_device (device_id),
  CONSTRAINT fk_key_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE user_devices (
  user_id INT UNSIGNED NOT NULL,
  device_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, device_id),
  KEY ix_ud_device (device_id),
  CONSTRAINT fk_ud_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ud_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE user_preferences (
  user_id INT UNSIGNED NOT NULL PRIMARY KEY,
  theme ENUM('dark','light') NOT NULL DEFAULT 'dark',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  units ENUM('metric','imperial') NOT NULL DEFAULT 'metric',
  refresh_seconds INT UNSIGNED NOT NULL DEFAULT 5,
  default_range VARCHAR(4) NOT NULL DEFAULT '1h',
  email_alerts TINYINT(1) NOT NULL DEFAULT 0,
  CONSTRAINT fk_pref_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE auth_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  type ENUM('access','refresh','reset') NOT NULL,
  token_hash CHAR(64) NOT NULL,
  family CHAR(32) NOT NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uq_token (token_hash),
  KEY ix_token_user (user_id),
  KEY ix_token_family (family),
  KEY ix_token_exp (expires_at),
  CONSTRAINT fk_token_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE telemetry_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  device_id INT UNSIGNED NOT NULL,
  boot_id BIGINT UNSIGNED NOT NULL,
  sequence BIGINT UNSIGNED NOT NULL,
  protocol_version TINYINT UNSIGNED NOT NULL,
  measured_at DATETIME NOT NULL,
  received_at DATETIME NOT NULL,
  firmware_version VARCHAR(20) NULL,
  tx_uptime_s BIGINT UNSIGNED NULL,
  rx_uptime_s BIGINT UNSIGNED NULL,
  tx_interval_ms INT UNSIGNED NULL,
  tx_completed BIGINT UNSIGNED NULL,
  packet_size SMALLINT UNSIGNED NULL,
  rssi_dbm SMALLINT NULL,
  snr_db DECIMAL(5,2) NULL,
  bmp_ok TINYINT(1) NULL,
  temperature_c DECIMAL(6,2) NULL,
  pressure_hpa DECIMAL(7,2) NULL,
  baro_altitude_m DECIMAL(9,2) NULL,
  sea_level_hpa DECIMAL(7,2) NULL,
  bmp_errors INT UNSIGNED NULL,
  mpu_ok TINYINT(1) NULL,
  calibrated TINYINT(1) NULL,
  moving TINYINT(1) NULL,
  accel_x DECIMAL(8,3) NULL,
  accel_y DECIMAL(8,3) NULL,
  accel_z DECIMAL(8,3) NULL,
  accel_magnitude DECIMAL(8,3) NULL,
  gyro_x DECIMAL(8,2) NULL,
  gyro_y DECIMAL(8,2) NULL,
  gyro_z DECIMAL(8,2) NULL,
  gyro_magnitude DECIMAL(8,2) NULL,
  mpu_temperature_c DECIMAL(6,2) NULL,
  roll_deg DECIMAL(6,2) NULL,
  pitch_deg DECIMAL(6,2) NULL,
  yaw_deg DECIMAL(6,2) NULL,
  mpu_errors INT UNSIGNED NULL,
  gps_comm_ok TINYINT(1) NULL,
  gps_fix TINYINT(1) NULL,
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  gps_altitude_m DECIMAL(9,2) NULL,
  speed_kmh DECIMAL(7,2) NULL,
  course_deg DECIMAL(5,2) NULL,
  sats_in_view TINYINT UNSIGNED NULL,
  sats_used TINYINT UNSIGNED NULL,
  fix_quality TINYINT UNSIGNED NULL,
  fix_type TINYINT UNSIGNED NULL,
  hdop DECIMAL(6,2) NULL,
  gps_utc DATETIME NULL,
  gps_age_ms BIGINT UNSIGNED NULL,
  gps_new_bytes BIGINT UNSIGNED NULL,
  gps_total_bytes BIGINT UNSIGNED NULL,
  gps_sentences_ok BIGINT UNSIGNED NULL,
  gps_checksum_fail BIGINT UNSIGNED NULL,
  gps_sentences_fix BIGINT UNSIGNED NULL,
  gps_ttff_s BIGINT UNSIGNED NULL,
  gps_fix_lost INT UNSIGNED NULL,
  UNIQUE KEY uq_hist_packet (device_id, boot_id, sequence),
  KEY ix_hist_time (device_id, measured_at),
  CONSTRAINT fk_hist_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Same columns as history, one row per transmitter.
CREATE TABLE telemetry_latest LIKE telemetry_history;
ALTER TABLE telemetry_latest
  DROP KEY uq_hist_packet,
  DROP KEY ix_hist_time,
  DROP COLUMN id,
  ADD PRIMARY KEY (device_id),
  ADD CONSTRAINT fk_latest_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE;

CREATE TABLE gps_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  device_id INT UNSIGNED NOT NULL,
  boot_id BIGINT UNSIGNED NOT NULL,
  sequence BIGINT UNSIGNED NOT NULL,
  measured_at DATETIME NOT NULL,
  latitude DECIMAL(10,7) NOT NULL,
  longitude DECIMAL(10,7) NOT NULL,
  gps_altitude_m DECIMAL(9,2) NULL,
  speed_kmh DECIMAL(7,2) NULL,
  course_deg DECIMAL(5,2) NULL,
  sats_used TINYINT UNSIGNED NULL,
  hdop DECIMAL(6,2) NULL,
  UNIQUE KEY uq_gps_packet (device_id, boot_id, sequence),
  KEY ix_gps_time (device_id, measured_at),
  CONSTRAINT fk_gps_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE transmission_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  device_id INT UNSIGNED NOT NULL,
  boot_id BIGINT UNSIGNED NOT NULL,
  sequence BIGINT UNSIGNED NOT NULL,
  measured_at DATETIME NOT NULL,
  received_at DATETIME NOT NULL,
  rssi_dbm SMALLINT NULL,
  snr_db DECIMAL(5,2) NULL,
  lost_before INT UNSIGNED NOT NULL DEFAULT 0,
  is_restart TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_tx_packet (device_id, boot_id, sequence),
  KEY ix_tx_time (device_id, measured_at),
  KEY ix_tx_received (received_at),
  CONSTRAINT fk_txlog_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE device_status (
  device_id INT UNSIGNED NOT NULL PRIMARY KEY,
  last_seen_at DATETIME NULL,
  boot_id BIGINT UNSIGNED NULL,
  last_sequence BIGINT UNSIGNED NULL,
  packets_received BIGINT UNSIGNED NOT NULL DEFAULT 0,
  packets_lost BIGINT UNSIGNED NOT NULL DEFAULT 0,
  packets_duplicate BIGINT UNSIGNED NOT NULL DEFAULT 0,
  packets_invalid BIGINT UNSIGNED NOT NULL DEFAULT 0,
  restarts INT UNSIGNED NOT NULL DEFAULT 0,
  last_fix_at DATETIME NULL,
  last_latitude DECIMAL(10,7) NULL,
  last_longitude DECIMAL(10,7) NULL,
  last_gps_altitude_m DECIMAL(9,2) NULL,
  -- receiver rows only
  wifi_connected TINYINT(1) NULL,
  wifi_rssi_dbm SMALLINT NULL,
  rx_uptime_s BIGINT UNSIGNED NULL,
  last_http_status SMALLINT NULL,
  failed_uploads INT UNSIGNED NULL,
  queue_size INT UNSIGNED NULL,
  queue_dropped INT UNSIGNED NULL,
  rx_invalid_packets INT UNSIGNED NULL,
  rx_duplicate_packets INT UNSIGNED NULL,
  CONSTRAINT fk_status_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE alert_rules (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  device_id INT UNSIGNED NULL,
  name VARCHAR(100) NOT NULL,
  type VARCHAR(30) NOT NULL,
  threshold DECIMAL(12,3) NULL,
  hysteresis DECIMAL(12,3) NOT NULL DEFAULT 0,
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  radius_m INT UNSIGNED NULL,
  severity ENUM('info','warning','critical') NOT NULL DEFAULT 'warning',
  cooldown_s INT UNSIGNED NOT NULL DEFAULT 300,
  email TINYINT(1) NOT NULL DEFAULT 0,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  KEY ix_rule_device (device_id),
  CONSTRAINT fk_rule_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE alerts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rule_id INT UNSIGNED NOT NULL,
  device_id INT UNSIGNED NOT NULL,
  severity ENUM('info','warning','critical') NOT NULL,
  message VARCHAR(255) NOT NULL,
  value DECIMAL(14,3) NULL,
  triggered_at DATETIME NOT NULL,
  resolved_at DATETIME NULL,
  acknowledged_at DATETIME NULL,
  acknowledged_by INT UNSIGNED NULL,
  KEY ix_alert_state (rule_id, device_id, resolved_at),
  KEY ix_alert_device (device_id, triggered_at),
  CONSTRAINT fk_alert_rule FOREIGN KEY (rule_id) REFERENCES alert_rules(id) ON DELETE CASCADE,
  CONSTRAINT fk_alert_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
  CONSTRAINT fk_alert_user FOREIGN KEY (acknowledged_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NULL,
  action VARCHAR(60) NOT NULL,
  detail VARCHAR(500) NULL,
  ip VARCHAR(45) NULL,
  created_at DATETIME NOT NULL,
  KEY ix_audit_time (created_at),
  KEY ix_audit_action (action, created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE system_settings (
  setting_key VARCHAR(60) NOT NULL PRIMARY KEY,
  value VARCHAR(2000) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE rate_limits (
  bucket CHAR(64) NOT NULL PRIMARY KEY,
  hits INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  KEY ix_rl_exp (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO system_settings (setting_key, value) VALUES
  ('app_name','Telemetry Control Center'),
  ('logo_url',''),
  ('history_interval_s','30'),
  ('gps_interval_s','10'),
  ('offline_after_s','30'),
  ('stale_after_s','15'),
  ('demo_mode','0'),
  ('retention_history_days','0'),
  ('retention_gps_days','0'),
  ('retention_packet_days','7'),
  ('retention_alert_days','90'),
  ('retention_audit_days','180'),
  ('map_tile_url','https://tile.openstreetmap.org/{z}/{x}/{y}.png'),
  ('map_attribution','© OpenStreetMap contributors');

INSERT INTO alert_rules (name, type, threshold, hysteresis, severity, cooldown_s) VALUES
  ('High temperature','temp_high',45,2,'warning',300),
  ('Low temperature','temp_low',0,2,'warning',300),
  ('High pressure','pressure_high',1050,3,'info',900),
  ('Low pressure','pressure_low',870,3,'info',900),
  ('High acceleration','accel_high',15,2,'warning',60),
  ('Excessive rotation','gyro_high',180,20,'warning',60),
  ('GPS fix lost','gps_fix_lost',NULL,0,'warning',300),
  ('GPS not communicating','gps_comm',NULL,0,'critical',300),
  ('BMP280 failure','bmp_fail',NULL,0,'critical',300),
  ('MPU6050 failure','mpu_fail',NULL,0,'critical',300),
  ('LoRa link lost','lora_lost',30,0,'critical',120),
  ('Weak LoRa signal','rssi_low',-110,5,'warning',300),
  ('High packet loss','loss_high',20,5,'warning',600),
  ('Device offline','offline',30,0,'critical',120),
  ('Server upload failures','upload_fail',5,0,'warning',600);
