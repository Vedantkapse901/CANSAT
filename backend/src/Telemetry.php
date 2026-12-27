<?php
declare(strict_types=1);

/** Validation and storage of receiver uploads. Field list mirrors TELEMETRY_SCHEMA.md. */
final class Telemetry
{
    private const MAX_BATCH = 20;

    public static function ingest(Request $req, bool $batch): array
    {
        $receiver = self::authenticate($req);
        $b = $req->body();
        $rx = is_array($b['receiver'] ?? null) ? $b['receiver'] : [];
        $records = $batch ? ($b['records'] ?? null) : (isset($b['record']) ? [$b['record']] : null);
        if (!is_array($records) || !array_is_list($records) || count($records) > self::MAX_BATCH) {
            throw new ApiError(422, 'validation_failed', 'records must be a list of at most ' . self::MAX_BATCH . ' items.');
        }

        $demoMode = Util::setting('demo_mode') === '1';
        if ($receiver['is_demo'] && !$demoMode) {
            throw new ApiError(403, 'demo_disabled', 'Demo mode is disabled.');
        }
        self::updateReceiver($receiver, $rx);

        $accepted = 0;
        $duplicate = 0;
        $rejected = [];
        $transmitters = [];
        $newest = null;
        foreach ($records as $i => $raw) {
            $tx = null;
            try {
                if (!is_array($raw)) {
                    throw new InvalidArgumentException('record is not an object');
                }
                $uid = (string) ($raw['transmitter_id'] ?? '');
                $tx = $transmitters[$uid] ??= Db::one(
                    "SELECT * FROM devices WHERE device_uid = ? AND type = 'transmitter' AND receiver_id = ? AND is_active = 1",
                    [$uid, $receiver['id']]
                );
                if (!$tx) {
                    throw new InvalidArgumentException('transmitter is not registered to this receiver');
                }
                if ((bool) $tx['is_demo'] !== (bool) $receiver['is_demo']) {
                    throw new InvalidArgumentException('demo and production devices cannot be mixed');
                }
                $row = self::normalise($raw, $rx);
                $newest = max($newest ?? 0, Util::ts($row['measured_at']));
                if (self::store($tx, $row)) {
                    $accepted++;
                } else {
                    $duplicate++;
                }
            } catch (InvalidArgumentException $e) {
                $rejected[] = ['index' => $i, 'reason' => $e->getMessage()];
                if ($tx) {
                    Db::run(
                        'INSERT INTO device_status (device_id, packets_invalid) VALUES (?, 1)
                         ON DUPLICATE KEY UPDATE packets_invalid = packets_invalid + 1',
                        [$tx['id']]
                    );
                }
            }
        }
        // Heartbeats let us raise "LoRa link lost" while the receiver is still online.
        // While a backlog is being replayed, silence cannot be judged.
        $draining = $newest !== null && time() - $newest > (int) Util::setting('offline_after_s', '30');
        Alerts::evaluateReceiver((int) $receiver['id'], !$draining);
        return ['accepted' => $accepted, 'duplicate' => $duplicate, 'rejected' => $rejected, 'server_time' => gmdate('Y-m-d\TH:i:s\Z'),
            'commands' => self::takeCommands((int) $receiver['id'])];
    }

    /** Restart requests for this receiver and its transmitters. Each is handed out once. */
    private static function takeCommands(int $receiverId): array
    {
        $commands = [];
        foreach (Db::all('SELECT id, device_uid FROM devices WHERE is_active = 1 AND (id = ? OR receiver_id = ?)', [$receiverId, $receiverId]) as $d) {
            $key = 'reboot:' . $d['id'];
            $at = Util::setting($key);
            if ($at !== '' && Db::run('DELETE FROM system_settings WHERE setting_key = ?', [$key])->rowCount() === 1 && time() - (int) $at <= 120) {
                $commands[] = ['device_id' => $d['device_uid'], 'type' => 'reboot'];
            }
        }
        return $commands;
    }

    private static function authenticate(Request $req): array
    {
        $key = $req->header('X-Device-Key');
        Util::rateLimit('device-ip|' . $req->ip(), 600, 60);
        $row = $key === '' ? null : Db::one(
            "SELECT d.*, k.id AS key_id FROM device_api_keys k JOIN devices d ON d.id = k.device_id
             WHERE k.key_hash = ? AND k.revoked_at IS NULL AND d.is_active = 1 AND d.type = 'receiver'",
            [hash('sha256', $key)]
        );
        if (!$row) {
            throw new ApiError(401, 'invalid_device_key', 'Unknown or revoked device key.');
        }
        Util::rateLimit('device|' . $row['id'], (int) Config::get('device_rate_per_minute', 120), 60);
        Db::update('device_api_keys', ['last_used_at' => Util::now()], 'id = ?', [$row['key_id']]);
        return $row;
    }

    private static function updateReceiver(array $receiver, array $rx): void
    {
        $status = [
            'last_seen_at' => Util::now(),
            'wifi_connected' => self::bool($rx['wifi_connected'] ?? null),
            'wifi_rssi_dbm' => self::int($rx['wifi_rssi_dbm'] ?? null, -127, 0),
            'rx_uptime_s' => isset($rx['uptime_ms']) ? self::int(intdiv((int) $rx['uptime_ms'], 1000), 0, PHP_INT_MAX) : null,
            'last_http_status' => self::int($rx['last_http_status'] ?? null, -999, 999),
            'failed_uploads' => self::int($rx['failed_uploads'] ?? null, 0, 4294967295),
            'queue_size' => self::int($rx['queue_size'] ?? null, 0, 100000),
            'queue_dropped' => self::int($rx['queue_dropped'] ?? null, 0, 4294967295),
            'rx_invalid_packets' => self::int($rx['invalid_packets'] ?? null, 0, 4294967295),
            'rx_duplicate_packets' => self::int($rx['duplicate_packets'] ?? null, 0, 4294967295),
        ];
        self::upsertStatus((int) $receiver['id'], $status);
        $fw = self::str($rx['firmware_version'] ?? null, 20);
        if ($fw !== null && $fw !== $receiver['firmware_version']) {
            Db::update('devices', ['firmware_version' => $fw], 'id = ?', [$receiver['id']]);
        }
    }

    private static function upsertStatus(int $deviceId, array $row): void
    {
        Db::run('INSERT IGNORE INTO device_status (device_id) VALUES (?)', [$deviceId]);
        Db::update('device_status', $row, 'device_id = ?', [$deviceId]);
    }

    private static function num(mixed $v, float $min, float $max, int $decimals = 2): ?float
    {
        if ($v === null) {
            return null;
        }
        if (!(is_int($v) || is_float($v)) || !is_finite((float) $v) || $v < $min || $v > $max) {
            throw new InvalidArgumentException('value out of range: ' . substr(json_encode($v) ?: '?', 0, 40));
        }
        return round((float) $v, $decimals);
    }

    private static function int(mixed $v, int $min, int $max): ?int
    {
        if ($v === null) {
            return null;
        }
        if (!is_int($v) || $v < $min || $v > $max) {
            throw new InvalidArgumentException('integer out of range: ' . substr(json_encode($v) ?: '?', 0, 40));
        }
        return $v;
    }

    private static function bool(mixed $v): ?int
    {
        if ($v === null) {
            return null;
        }
        if (!is_bool($v)) {
            throw new InvalidArgumentException('expected true or false');
        }
        return (int) $v;
    }

    private static function str(mixed $v, int $max): ?string
    {
        return is_string($v) && $v !== '' ? substr($v, 0, $max) : null;
    }

    private static function time(mixed $v): ?int
    {
        if (!is_string($v) || !preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/', $v)) {
            return null;
        }
        $t = strtotime($v);
        return $t === false ? null : $t;
    }

    /** Validate one record and flatten it to database columns. */
    public static function normalise(array $r, array $rx): array
    {
        if (($r['protocol_version'] ?? null) !== 1) {
            throw new InvalidArgumentException('unsupported protocol_version');
        }
        foreach (['boot_id', 'sequence'] as $k) {
            if (!isset($r[$k]) || !is_int($r[$k]) || $r[$k] < 0 || $r[$k] > 4294967295) {
                throw new InvalidArgumentException("$k is required");
            }
        }
        $bmp = is_array($r['bmp'] ?? null) ? $r['bmp'] : [];
        $mpu = is_array($r['mpu'] ?? null) ? $r['mpu'] : [];
        $gps = is_array($r['gps'] ?? null) ? $r['gps'] : [];
        $u32 = 4294967295;

        $now = time();
        $measured = self::time($r['rx_time'] ?? null);
        // Without NTP, age the record by how long it waited in the receiver queue.
        if ($measured === null && isset($rx['uptime_ms'], $r['rx_uptime_ms']) && is_int($rx['uptime_ms']) && is_int($r['rx_uptime_ms'])) {
            $measured = $now - max(0, intdiv($rx['uptime_ms'] - $r['rx_uptime_ms'], 1000));
        }
        if ($measured === null || $measured > $now + 60 || $measured < $now - 7 * 86400) {
            $measured = $now;
        }

        $bmpOk = self::bool($bmp['ok'] ?? null);
        $mpuOk = self::bool($mpu['ok'] ?? null);
        $fix = self::bool($gps['fix'] ?? null);
        // Readings from a failed sensor or without a fix are discarded, never stored as zero.
        $b = $bmpOk === 0 ? [] : $bmp;
        $m = $mpuOk === 0 ? [] : $mpu;
        $p = $fix === 1 ? $gps : [];

        $ax = self::num($m['accel_x'] ?? null, -160, 160, 3);
        $ay = self::num($m['accel_y'] ?? null, -160, 160, 3);
        $az = self::num($m['accel_z'] ?? null, -160, 160, 3);
        $gx = self::num($m['gyro_x'] ?? null, -2100, 2100);
        $gy = self::num($m['gyro_y'] ?? null, -2100, 2100);
        $gz = self::num($m['gyro_z'] ?? null, -2100, 2100);
        $lat = self::num($p['latitude'] ?? null, -90, 90, 7);
        $lon = self::num($p['longitude'] ?? null, -180, 180, 7);
        if ($fix === 1 && ($lat === null || $lon === null || ($lat == 0 && $lon == 0))) {
            throw new InvalidArgumentException('fix reported without a usable position');
        }
        $utc = self::time($gps['utc'] ?? null);

        return [
            'boot_id' => $r['boot_id'],
            'sequence' => $r['sequence'],
            'protocol_version' => 1,
            'measured_at' => gmdate('Y-m-d H:i:s', $measured),
            'received_at' => gmdate('Y-m-d H:i:s', $now),
            'firmware_version' => self::str($r['tx_firmware_version'] ?? null, 20),
            'tx_uptime_s' => self::int($r['tx_uptime_s'] ?? null, 0, $u32),
            'rx_uptime_s' => isset($r['rx_uptime_ms']) && is_int($r['rx_uptime_ms']) ? intdiv($r['rx_uptime_ms'], 1000) : null,
            'tx_interval_ms' => self::int($r['tx_interval_ms'] ?? null, 0, 3600000),
            'tx_completed' => self::int($r['tx_completed'] ?? null, 0, $u32),
            'packet_size' => self::int($r['packet_size'] ?? null, 0, 255),
            'rssi_dbm' => self::int($r['rssi_dbm'] ?? null, -200, 20),
            'snr_db' => self::num($r['snr_db'] ?? null, -64, 64),
            'bmp_ok' => $bmpOk,
            'temperature_c' => self::num($b['temperature_c'] ?? null, -40, 85),
            'pressure_hpa' => self::num($b['pressure_hpa'] ?? null, 300, 1100),
            'baro_altitude_m' => self::num($b['baro_altitude_m'] ?? null, -1000, 20000),
            'sea_level_hpa' => self::num($b['sea_level_hpa'] ?? null, 800, 1200),
            'bmp_errors' => self::int($bmp['errors'] ?? null, 0, $u32),
            'mpu_ok' => $mpuOk,
            'calibrated' => self::bool($m['calibrated'] ?? null),
            'moving' => self::bool($m['moving'] ?? null),
            'accel_x' => $ax,
            'accel_y' => $ay,
            'accel_z' => $az,
            'accel_magnitude' => $ax !== null && $ay !== null && $az !== null ? round(sqrt($ax * $ax + $ay * $ay + $az * $az), 3) : null,
            'gyro_x' => $gx,
            'gyro_y' => $gy,
            'gyro_z' => $gz,
            'gyro_magnitude' => $gx !== null && $gy !== null && $gz !== null ? round(sqrt($gx * $gx + $gy * $gy + $gz * $gz), 2) : null,
            'mpu_temperature_c' => self::num($m['temperature_c'] ?? null, -40, 125),
            'roll_deg' => self::num($m['roll_deg'] ?? null, -180, 180),
            'pitch_deg' => self::num($m['pitch_deg'] ?? null, -180, 180),
            'yaw_deg' => self::num($m['yaw_deg'] ?? null, -180, 180),
            'mpu_errors' => self::int($mpu['errors'] ?? null, 0, $u32),
            'gps_comm_ok' => self::bool($gps['comm_ok'] ?? null),
            'gps_fix' => $fix,
            'latitude' => $lat,
            'longitude' => $lon,
            'gps_altitude_m' => self::num($p['altitude_m'] ?? null, -1000, 100000),
            'speed_kmh' => self::num($p['speed_kmh'] ?? null, 0, 2000),
            'course_deg' => self::num($p['course_deg'] ?? null, 0, 360),
            'sats_in_view' => self::int($gps['sats_in_view'] ?? null, 0, 64),
            'sats_used' => self::int($gps['sats_used'] ?? null, 0, 64),
            'fix_quality' => self::int($gps['fix_quality'] ?? null, 0, 8),
            'fix_type' => self::int($gps['fix_type'] ?? null, 0, 3),
            'hdop' => self::num($gps['hdop'] ?? null, 0, 1000),
            'gps_utc' => $utc === null ? null : gmdate('Y-m-d H:i:s', $utc),
            'gps_age_ms' => self::int($p['age_ms'] ?? null, 0, $u32),
            'gps_new_bytes' => self::int($gps['new_bytes'] ?? null, 0, $u32),
            'gps_total_bytes' => self::int($gps['total_bytes'] ?? null, 0, $u32),
            'gps_sentences_ok' => self::int($gps['sentences_ok'] ?? null, 0, $u32),
            'gps_checksum_fail' => self::int($gps['checksum_fail'] ?? null, 0, $u32),
            'gps_sentences_fix' => self::int($gps['sentences_fix'] ?? null, 0, $u32),
            'gps_ttff_s' => self::int($gps['ttff_s'] ?? null, 0, $u32),
            'gps_fix_lost' => self::int($gps['fix_lost'] ?? null, 0, $u32),
        ];
    }

    /** Returns false for a duplicate packet. */
    private static function store(array $tx, array $row): bool
    {
        $id = (int) $tx['id'];
        $result = Db::tx(function () use ($id, $tx, $row): ?array {
            Db::run('INSERT IGNORE INTO device_status (device_id) VALUES (?)', [$id]);
            // Row lock serialises concurrent uploads for one transmitter.
            $st = Db::one('SELECT * FROM device_status WHERE device_id = ? FOR UPDATE', [$id]);

            $seen = Db::val(
                'SELECT 1 FROM transmission_logs WHERE device_id = ? AND boot_id = ? AND sequence = ?',
                [$id, $row['boot_id'], $row['sequence']]
            );
            if ($seen) {
                Db::run('UPDATE device_status SET packets_duplicate = packets_duplicate + 1 WHERE device_id = ?', [$id]);
                return null;
            }

            $sameBoot = $st['boot_id'] !== null && (int) $st['boot_id'] === $row['boot_id'];
            $latest = Db::one('SELECT boot_id, sequence, measured_at FROM telemetry_latest WHERE device_id = ?', [$id]);
            $newer = !$latest || ((int) $latest['boot_id'] === $row['boot_id']
                ? $row['sequence'] > (int) $latest['sequence']
                : $row['measured_at'] >= $latest['measured_at']);

            $restart = !$sameBoot && $st['boot_id'] !== null && $newer;
            $lost = 0;
            $lostDelta = 0;
            if ($sameBoot) {
                $gap = $row['sequence'] - (int) $st['last_sequence'] - 1;
                if ($gap >= 0) {
                    $lost = $lostDelta = min($gap, 100000);
                } else {
                    $lostDelta = -1; // a late packet fills a gap counted earlier
                }
            }
            Db::insert('transmission_logs', [
                'device_id' => $id,
                'boot_id' => $row['boot_id'],
                'sequence' => $row['sequence'],
                'measured_at' => $row['measured_at'],
                'received_at' => $row['received_at'],
                'rssi_dbm' => $row['rssi_dbm'],
                'snr_db' => $row['snr_db'],
                'lost_before' => $lost,
                'is_restart' => (int) $restart,
            ]);

            $status = [
                'last_seen_at' => $st['last_seen_at'] === null || $row['measured_at'] > $st['last_seen_at'] ? $row['measured_at'] : $st['last_seen_at'],
                'packets_received' => (int) $st['packets_received'] + 1,
                'packets_lost' => max(0, (int) $st['packets_lost'] + $lostDelta),
                'restarts' => (int) $st['restarts'] + (int) $restart,
            ];
            if ($newer) {
                $status['boot_id'] = $row['boot_id'];
                $status['last_sequence'] = $row['sequence'];
            }
            if ($row['gps_fix'] === 1 && ($st['last_fix_at'] === null || $row['measured_at'] >= $st['last_fix_at'])) {
                $status += [
                    'last_fix_at' => $row['measured_at'],
                    'last_latitude' => $row['latitude'],
                    'last_longitude' => $row['longitude'],
                    'last_gps_altitude_m' => $row['gps_altitude_m'],
                ];
            }
            Db::update('device_status', $status, 'device_id = ?', [$id]);

            $previous = null;
            if ($newer) {
                $previous = Db::one('SELECT * FROM telemetry_latest WHERE device_id = ?', [$id]);
                Db::run('DELETE FROM telemetry_latest WHERE device_id = ?', [$id]);
                Db::insert('telemetry_latest', ['device_id' => $id] + $row);
            }

            $interval = (int) ($tx['history_interval_s'] ?? 0) ?: (int) Util::setting('history_interval_s', '30');
            if (self::due('telemetry_history', $id, $row['measured_at'], $interval)) {
                Db::insert('telemetry_history', ['device_id' => $id] + $row);
            }
            if ($row['gps_fix'] === 1 && self::due('gps_history', $id, $row['measured_at'], (int) Util::setting('gps_interval_s', '10'))) {
                $keys = ['boot_id', 'sequence', 'measured_at', 'latitude', 'longitude', 'gps_altitude_m', 'speed_kmh', 'course_deg', 'sats_used', 'hdop'];
                Db::insert('gps_history', ['device_id' => $id] + array_intersect_key($row, array_flip($keys)));
            }
            if (($row['firmware_version'] ?? null) !== null && $newer && $row['firmware_version'] !== $tx['firmware_version']) {
                Db::update('devices', ['firmware_version' => $row['firmware_version']], 'id = ?', [$id]);
            }
            return ['newer' => $newer, 'previous' => $previous];
        });

        if ($result === null) {
            return false;
        }
        // Old queued packets must not raise alerts about the present.
        if ($result['newer'] && time() - Util::ts($row['measured_at']) < 120) {
            Alerts::evaluate($tx, $row, $result['previous']);
        }
        return true;
    }

    private static function due(string $table, int $deviceId, string $at, int $interval): bool
    {
        $t = Util::ts($at);
        return !Db::val(
            "SELECT 1 FROM $table WHERE device_id = ? AND measured_at > ? AND measured_at < ? LIMIT 1",
            [$deviceId, gmdate('Y-m-d H:i:s', $t - $interval), gmdate('Y-m-d H:i:s', $t + $interval)]
        );
    }
}
