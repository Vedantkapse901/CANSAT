# Database Design

Definition: [database/schema.sql](database/schema.sql). InnoDB, utf8mb4, all `DATETIME` values UTC.

| Table | Purpose | Key / uniqueness | Retention |
|---|---|---|---|
| users | accounts, role `admin`/`user`, TOTP secret | email unique | — |
| devices | transmitters and receivers | device_uid unique; `receiver_id` self-FK | — |
| device_api_keys | hashed receiver keys, revocable | key_hash unique | — |
| user_devices | which user sees which transmitter | (user_id, device_id) | — |
| user_preferences | theme, timezone, units, refresh | user_id | — |
| auth_tokens | mobile access/refresh and reset tokens | token_hash unique | expired rows purged |
| telemetry_latest | newest reading per transmitter | device_id PK | — |
| telemetry_history | sampled readings (default 30 s) | (device_id, boot_id, sequence) unique | `retention_history_days` |
| gps_history | valid positions only | (device_id, boot_id, sequence) unique | `retention_gps_days` |
| transmission_logs | one row per received packet: dedup, RSSI/SNR, loss | (device_id, boot_id, sequence) unique | `retention_packet_days` |
| device_status | counters, last seen, last valid fix, receiver diagnostics | device_id PK | — |
| alert_rules | thresholds, hysteresis, cooldown, geofences | id | — |
| alerts | raised alerts; an unresolved row is the hysteresis state | index (rule_id, device_id, resolved_at) | `retention_alert_days` |
| audit_logs | security and admin actions | index created_at | `retention_audit_days` |
| system_settings | key/value configuration | setting_key | — |
| rate_limits | fixed-window counters (extra table; no Redis available) | bucket | purged by cron |

A retention value of **0 means keep forever**, which is the shipped default for history and GPS.

## Write path (one transaction per packet)
1. `INSERT` into `transmission_logs`; a duplicate-key error means duplicate → stop.
2. Lock the `device_status` row, update restart/loss counters.
3. Update `telemetry_latest` only if the packet is newer (same boot: higher sequence; otherwise
   later `measured_at`).
4. Insert into `telemetry_history` if no row exists within the sampling interval.
5. Same for `gps_history` when there is a fix.
6. Evaluate alert rules (newest packets only).
