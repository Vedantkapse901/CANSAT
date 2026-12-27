<?php
declare(strict_types=1);

/** Read side: devices, latest, history, diagnostics, alerts. All access is scoped per user. */
final class Data
{
    public const SERIES = [
        'temperature_c', 'pressure_hpa', 'baro_altitude_m', 'accel_x', 'accel_y', 'accel_z', 'accel_magnitude',
        'gyro_x', 'gyro_y', 'gyro_z', 'gyro_magnitude', 'mpu_temperature_c', 'roll_deg', 'pitch_deg', 'yaw_deg',
        'gps_altitude_m', 'speed_kmh', 'sats_used', 'hdop', 'rssi_dbm', 'snr_db',
    ];
    private const RANGES = ['15m' => 900, '1h' => 3600, '24h' => 86400, '7d' => 604800, '30d' => 2592000];
    private const BOOLS = ['bmp_ok', 'mpu_ok', 'calibrated', 'moving', 'gps_comm_ok', 'gps_fix'];
    private const TEXT = ['firmware_version', 'measured_at', 'received_at', 'gps_utc'];

    /** SQL fragment restricting devices d to what this user may see. */
    private static function scope(array $user): array
    {
        $demo = Util::setting('demo_mode') === '1' ? '' : ' AND d.is_demo = 0';
        if ($user['role'] === 'admin') {
            return ["1=1$demo", []];
        }
        $sql = '(d.id IN (SELECT device_id FROM user_devices WHERE user_id = ?)'
            . ' OR d.id IN (SELECT t.receiver_id FROM devices t JOIN user_devices ud ON ud.device_id = t.id WHERE ud.user_id = ? AND t.receiver_id IS NOT NULL))';
        return ["$sql$demo", [$user['id'], $user['id']]];
    }

    public static function device(array $user, int $id): array
    {
        [$where, $args] = self::scope($user);
        $d = Db::one("SELECT d.* FROM devices d WHERE d.id = ? AND $where", [$id, ...$args]);
        if (!$d) {
            // Same answer for "missing" and "not yours".
            throw new ApiError(404, 'not_found', 'Device not found.');
        }
        return $d;
    }

    private static function deviceView(array $d, ?array $s): array
    {
        $last = Util::ts($s['last_seen_at'] ?? null);
        $age = $last === null ? null : max(0, time() - $last);
        return [
            'id' => (int) $d['id'],
            'device_uid' => $d['device_uid'],
            'type' => $d['type'],
            'name' => $d['name'],
            'description' => $d['description'],
            'receiver_id' => $d['receiver_id'] === null ? null : (int) $d['receiver_id'],
            'firmware_version' => $d['firmware_version'],
            'is_demo' => (bool) $d['is_demo'],
            'is_active' => (bool) $d['is_active'],
            'history_interval_s' => $d['history_interval_s'] === null ? null : (int) $d['history_interval_s'],
            'last_seen_at' => Util::iso($s['last_seen_at'] ?? null),
            'age_seconds' => $age,
            'online' => $age !== null && $age <= (int) Util::setting('offline_after_s', '30'),
        ];
    }

    public static function devices(array $user, bool $includeHiddenDemo = false): array
    {
        [$where, $args] = $includeHiddenDemo ? ['1=1', []] : self::scope($user);
        $rows = Db::all(
            "SELECT d.*, s.last_seen_at FROM devices d LEFT JOIN device_status s ON s.device_id = d.id
             WHERE $where ORDER BY d.type DESC, d.name",
            $args
        );
        return array_map(fn($r) => self::deviceView($r, $r), $rows);
    }

    public static function status(array $user, int $id): array
    {
        $d = self::device($user, $id);
        $s = Db::one('SELECT * FROM device_status WHERE device_id = ?', [$id]) ?? [];
        $out = self::deviceView($d, $s);
        foreach (['packets_received', 'packets_lost', 'packets_duplicate', 'packets_invalid', 'restarts', 'boot_id', 'last_sequence'] as $k) {
            $out[$k] = isset($s[$k]) ? (int) $s[$k] : null;
        }
        $total = ($out['packets_received'] ?? 0) + ($out['packets_lost'] ?? 0);
        $out['reception_percent'] = $total ? round(100 * $out['packets_received'] / $total, 1) : null;
        $out['last_valid_location'] = isset($s['last_fix_at']) ? [
            'latitude' => (float) $s['last_latitude'],
            'longitude' => (float) $s['last_longitude'],
            'altitude_m' => $s['last_gps_altitude_m'] === null ? null : (float) $s['last_gps_altitude_m'],
            'at' => Util::iso($s['last_fix_at']),
            'maps_url' => self::mapsUrl($s['last_latitude'], $s['last_longitude']),
        ] : null;
        $out['receiver'] = $d['type'] === 'transmitter' && $d['receiver_id'] ? self::receiver((int) $d['receiver_id']) : null;
        if ($d['type'] === 'receiver') {
            $out['receiver'] = self::receiver($id);
        }
        return $out;
    }

    private static function receiver(int $id): ?array
    {
        $d = Db::one('SELECT * FROM devices WHERE id = ?', [$id]);
        if (!$d) {
            return null;
        }
        $s = Db::one('SELECT * FROM device_status WHERE device_id = ?', [$id]) ?? [];
        $out = self::deviceView($d, $s);
        $out['wifi_connected'] = isset($s['wifi_connected']) ? (bool) $s['wifi_connected'] : null;
        foreach (['wifi_rssi_dbm', 'rx_uptime_s', 'last_http_status', 'failed_uploads', 'queue_size', 'queue_dropped', 'rx_invalid_packets', 'rx_duplicate_packets'] as $k) {
            $out[$k] = isset($s[$k]) ? (int) $s[$k] : null;
        }
        return $out;
    }

    private static function mapsUrl(mixed $lat, mixed $lon): string
    {
        return 'https://www.google.com/maps?q=' . (float) $lat . ',' . (float) $lon;
    }

    private static function cast(array $row): array
    {
        foreach ($row as $k => $v) {
            if ($v === null) {
                continue;
            }
            if (in_array($k, self::BOOLS, true)) {
                $row[$k] = (bool) $v;
            } elseif (in_array($k, ['measured_at', 'received_at', 'gps_utc'], true)) {
                $row[$k] = Util::iso($v);
            } elseif (!in_array($k, self::TEXT, true)) {
                $row[$k] = $v + 0;
            }
        }
        return $row;
    }

    public static function latest(array $user, int $id): array
    {
        $status = self::status($user, $id);
        $row = Db::one('SELECT * FROM telemetry_latest WHERE device_id = ?', [$id]);
        if (!$row) {
            return ['device' => $status, 'telemetry' => null, 'stale' => true];
        }
        $t = self::cast($row);
        $t['maps_url'] = $t['latitude'] !== null ? self::mapsUrl($t['latitude'], $t['longitude']) : null;
        $t['motion_status'] = $t['moving'] === null ? null : ($t['moving'] ? 'moving' : 'stationary');
        $age = time() - Util::ts($row['measured_at']);
        return ['device' => $status, 'telemetry' => $t, 'stale' => $age > (int) Util::setting('stale_after_s', '15')];
    }

    /** @return array{0:int,1:int} unix from/to */
    public static function window(Request $req): array
    {
        $from = $req->query('from');
        $to = $req->query('to');
        if ($from !== '') {
            $a = strtotime($from);
            $b = $to === '' ? time() : strtotime($to);
            if ($a === false || $b === false || $a >= $b) {
                throw new ApiError(422, 'validation_failed', 'Invalid date range.');
            }
            return [$a, $b];
        }
        $seconds = self::RANGES[$req->query('range', '1h')] ?? null;
        if (!$seconds) {
            throw new ApiError(422, 'validation_failed', 'range must be one of ' . implode(', ', array_keys(self::RANGES)));
        }
        return [time() - $seconds, time()];
    }

    private static function between(int $from, int $to): array
    {
        return [gmdate('Y-m-d H:i:s', $from), gmdate('Y-m-d H:i:s', $to)];
    }

    private static function fields(Request $req): array
    {
        $asked = array_filter(explode(',', $req->query('fields')));
        $fields = $asked ? array_values(array_intersect($asked, self::SERIES)) : ['temperature_c', 'pressure_hpa', 'accel_magnitude', 'rssi_dbm'];
        if (!$fields) {
            throw new ApiError(422, 'validation_failed', 'No known fields requested.');
        }
        return $fields;
    }

    /** Server-side aggregation: at most $points buckets whatever the range. */
    public static function history(array $user, Request $req): array
    {
        $id = (int) $req->query('device_id');
        self::device($user, $id);
        [$from, $to] = self::window($req);
        $fields = self::fields($req);
        $points = max(10, min(1000, (int) $req->query('points', '300')));
        $bucket = max(1, (int) ceil(($to - $from) / $points));
        $select = implode(',', array_map(fn($f) => "AVG($f) AS $f", $fields));
        // $bucket is an integer computed above, safe to inline.
        $rows = Db::all(
            "SELECT FLOOR(UNIX_TIMESTAMP(measured_at) / $bucket) * $bucket AS t, $select
             FROM telemetry_history WHERE device_id = ? AND measured_at BETWEEN ? AND ?
             GROUP BY t ORDER BY t",
            [$id, ...self::between($from, $to)]
        );
        $series = array_map(function ($r) use ($fields) {
            $out = ['t' => gmdate('Y-m-d\TH:i:s\Z', (int) $r['t'])];
            foreach ($fields as $f) {
                $out[$f] = $r[$f] === null ? null : round((float) $r[$f], 3);
            }
            return $out;
        }, $rows);
        return ['bucket_seconds' => $bucket, 'fields' => $fields, 'points' => $series];
    }

    public static function statistics(array $user, Request $req): array
    {
        $id = (int) $req->query('device_id');
        self::device($user, $id);
        [$from, $to] = self::window($req);
        $fields = $req->query('fields') !== '' ? self::fields($req) : self::SERIES;
        $select = implode(',', array_map(fn($f) => "MIN($f) AS min_$f, MAX($f) AS max_$f, AVG($f) AS avg_$f", $fields));
        $r = Db::one(
            "SELECT COUNT(*) AS n, $select FROM telemetry_history WHERE device_id = ? AND measured_at BETWEEN ? AND ?",
            [$id, ...self::between($from, $to)]
        );
        $stats = [];
        foreach ($fields as $f) {
            $stats[$f] = $r["min_$f"] === null ? null : [
                'min' => round((float) $r["min_$f"], 3),
                'max' => round((float) $r["max_$f"], 3),
                'avg' => round((float) $r["avg_$f"], 3),
            ];
        }
        return ['samples' => (int) $r['n'], 'stats' => $stats];
    }

    public static function gpsHistory(array $user, int $id, Request $req): array
    {
        self::device($user, $id);
        [$from, $to] = self::window($req);
        [$a, $b] = self::between($from, $to);
        $total = (int) Db::val('SELECT COUNT(*) FROM gps_history WHERE device_id = ? AND measured_at BETWEEN ? AND ?', [$id, $a, $b]);
        $stride = max(1, (int) ceil($total / 1000));
        $points = [];
        $distance = 0.0;
        $prev = null;
        $n = 0;
        $afterTime = $a;
        $afterId = 0;
        // Keyset pages keep memory flat however long the range is.
        do {
            $rows = Db::all(
                'SELECT id, measured_at, latitude, longitude, gps_altitude_m, speed_kmh FROM gps_history
                 WHERE device_id = ? AND measured_at <= ? AND (measured_at > ? OR (measured_at = ? AND id > ?))
                 ORDER BY measured_at, id LIMIT 5000',
                [$id, $b, $afterTime, $afterTime, $afterId]
            );
            foreach ($rows as $r) {
                $afterTime = $r['measured_at'];
                $afterId = (int) $r['id'];
                $lat = (float) $r['latitude'];
                $lon = (float) $r['longitude'];
                if ($prev === null) {
                    $prev = [$lat, $lon];
                } else {
                    $step = Util::haversine($prev[0], $prev[1], $lat, $lon);
                    // Ignore GPS jitter while standing still.
                    if ($step >= 5) {
                        $distance += $step;
                        $prev = [$lat, $lon];
                    }
                }
                if ($n % $stride === 0 || $n === $total - 1) {
                    $points[] = [
                        'at' => Util::iso($r['measured_at']),
                        'latitude' => $lat,
                        'longitude' => $lon,
                        'altitude_m' => $r['gps_altitude_m'] === null ? null : (float) $r['gps_altitude_m'],
                        'speed_kmh' => $r['speed_kmh'] === null ? null : (float) $r['speed_kmh'],
                    ];
                }
                $n++;
            }
        } while (count($rows) === 5000);
        return ['points' => $points, 'total_points' => $total, 'distance_m' => round($distance)];
    }

    public static function diagnostics(array $user, int $id, Request $req): array
    {
        self::device($user, $id);
        [$from, $to] = self::window($req);
        $args = [$id, ...self::between($from, $to)];
        $bucket = max(5, (int) ceil(($to - $from) / 300));
        $link = Db::all(
            "SELECT FLOOR(UNIX_TIMESTAMP(measured_at) / $bucket) * $bucket AS t, AVG(rssi_dbm) AS rssi, AVG(snr_db) AS snr,
                    COUNT(*) AS received, SUM(lost_before) AS lost
             FROM transmission_logs WHERE device_id = ? AND measured_at BETWEEN ? AND ? GROUP BY t ORDER BY t",
            $args
        );
        $restarts = Db::all(
            'SELECT measured_at, boot_id FROM transmission_logs WHERE device_id = ? AND measured_at BETWEEN ? AND ? AND is_restart = 1
             ORDER BY measured_at DESC LIMIT 50',
            $args
        );
        return [
            'status' => self::status($user, $id),
            'latest' => self::latest($user, $id)['telemetry'],
            'link' => array_map(fn($r) => [
                't' => gmdate('Y-m-d\TH:i:s\Z', (int) $r['t']),
                'rssi_dbm' => $r['rssi'] === null ? null : round((float) $r['rssi'], 1),
                'snr_db' => $r['snr'] === null ? null : round((float) $r['snr'], 2),
                'received' => (int) $r['received'],
                'lost' => (int) $r['lost'],
            ], $link),
            'restarts' => array_map(fn($r) => ['at' => Util::iso($r['measured_at']), 'boot_id' => (int) $r['boot_id']], $restarts),
        ];
    }

    public static function alerts(array $user, Request $req): array
    {
        [$where, $args] = self::scope($user);
        if ($req->query('device_id') !== '') {
            $d = self::device($user, (int) $req->query('device_id'));
            $where .= ' AND (d.id = ? OR d.id = ?)';
            array_push($args, $d['id'], $d['receiver_id'] ?? $d['id']);
        }
        if ($req->query('status', 'all') === 'open') {
            $where .= ' AND a.resolved_at IS NULL';
        }
        $page = max(1, (int) $req->query('page', '1'));
        $per = max(1, min(100, (int) $req->query('per_page', '25')));
        $offset = ($page - 1) * $per;
        $total = (int) Db::val("SELECT COUNT(*) FROM alerts a JOIN devices d ON d.id = a.device_id WHERE $where", $args);
        $rows = Db::all(
            "SELECT a.*, d.name AS device_name FROM alerts a JOIN devices d ON d.id = a.device_id
             WHERE $where ORDER BY a.triggered_at DESC, a.id DESC LIMIT $per OFFSET $offset",
            $args
        );
        $items = array_map(fn($r) => [
            'id' => (int) $r['id'],
            'device_id' => (int) $r['device_id'],
            'device_name' => $r['device_name'],
            'severity' => $r['severity'],
            'message' => $r['message'],
            'value' => $r['value'] === null ? null : (float) $r['value'],
            'triggered_at' => Util::iso($r['triggered_at']),
            'resolved_at' => Util::iso($r['resolved_at']),
            'acknowledged_at' => Util::iso($r['acknowledged_at']),
        ], $rows);
        return [$items, ['page' => $page, 'per_page' => $per, 'total' => $total]];
    }

    public static function acknowledge(array $user, int $alertId): void
    {
        $a = Db::one('SELECT * FROM alerts WHERE id = ?', [$alertId]);
        if (!$a) {
            throw new ApiError(404, 'not_found', 'Alert not found.');
        }
        self::device($user, (int) $a['device_id']);
        Db::run('UPDATE alerts SET acknowledged_at = ?, acknowledged_by = ? WHERE id = ? AND acknowledged_at IS NULL', [Util::now(), $user['id'], $alertId]);
    }
}
