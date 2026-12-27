<?php
declare(strict_types=1);

/**
 * An unresolved alert row is the state of a rule for a device: while it exists the rule cannot
 * fire again. It resolves only after the value returns past threshold -/+ hysteresis.
 */
final class Alerts
{
    public const TYPES = [
        'temp_high', 'temp_low', 'pressure_high', 'pressure_low', 'accel_high', 'gyro_high',
        'gps_fix_lost', 'gps_comm', 'bmp_fail', 'mpu_fail', 'lora_lost', 'rssi_low', 'loss_high',
        'offline', 'upload_fail', 'geofence_enter', 'geofence_exit',
    ];

    private static function rules(int $deviceId, array $types): array
    {
        $in = implode(',', array_fill(0, count($types), '?'));
        return Db::all(
            "SELECT * FROM alert_rules WHERE enabled = 1 AND (device_id IS NULL OR device_id = ?) AND type IN ($in)",
            [$deviceId, ...$types]
        );
    }

    /** $state: true = raise, false = clear, null = inside hysteresis band or unknown. */
    private static function apply(array $rule, array $device, ?bool $state, ?float $value, string $message): void
    {
        if ($state === null) {
            return;
        }
        $open = Db::one(
            'SELECT id FROM alerts WHERE rule_id = ? AND device_id = ? AND resolved_at IS NULL',
            [$rule['id'], $device['id']]
        );
        if (!$state) {
            if ($open) {
                Db::update('alerts', ['resolved_at' => Util::now()], 'id = ?', [$open['id']]);
            }
            return;
        }
        if ($open) {
            return;
        }
        $recent = Db::val(
            'SELECT 1 FROM alerts WHERE rule_id = ? AND device_id = ? AND triggered_at > ? LIMIT 1',
            [$rule['id'], $device['id'], Util::now(-(int) $rule['cooldown_s'])]
        );
        if ($recent) {
            return;
        }
        $text = substr("{$rule['name']}: {$device['name']}" . ($message ? " ($message)" : ''), 0, 255);
        Db::insert('alerts', [
            'rule_id' => $rule['id'],
            'device_id' => $device['id'],
            'severity' => $rule['severity'],
            'message' => $text,
            'value' => $value,
            'triggered_at' => Util::now(),
        ]);
        if ($rule['email']) {
            $users = Db::all(
                "SELECT u.email FROM users u JOIN user_preferences p ON p.user_id = u.id
                 LEFT JOIN user_devices ud ON ud.user_id = u.id AND ud.device_id = ?
                 WHERE u.is_active = 1 AND p.email_alerts = 1 AND (u.role = 'admin' OR ud.user_id IS NOT NULL)",
                [$device['id']]
            );
            foreach ($users as $u) {
                Mailer::send($u['email'], "[{$rule['severity']}] $text", "$text\nTime (UTC): " . Util::now());
            }
        }
    }

    private static function above(?float $v, float $limit, float $h): ?bool
    {
        return $v === null ? null : ($v > $limit ? true : ($v <= $limit - $h ? false : null));
    }

    private static function below(?float $v, float $limit, float $h): ?bool
    {
        return $v === null ? null : ($v < $limit ? true : ($v >= $limit + $h ? false : null));
    }

    private static function f(mixed $v): ?float
    {
        return $v === null ? null : (float) $v;
    }

    public static function evaluate(array $device, array $row, ?array $previous): void
    {
        $id = (int) $device['id'];
        $types = ['temp_high', 'temp_low', 'pressure_high', 'pressure_low', 'accel_high', 'gyro_high', 'gps_fix_lost',
            'gps_comm', 'bmp_fail', 'mpu_fail', 'rssi_low', 'loss_high', 'geofence_enter', 'geofence_exit', 'lora_lost', 'offline'];
        $loss = null;
        foreach (self::rules($id, $types) as $rule) {
            $t = (float) $rule['threshold'];
            $h = (float) $rule['hysteresis'];
            $value = null;
            $state = null;
            $unit = '';
            switch ($rule['type']) {
                case 'temp_high': $value = self::f($row['temperature_c']); $state = self::above($value, $t, $h); $unit = '°C'; break;
                case 'temp_low': $value = self::f($row['temperature_c']); $state = self::below($value, $t, $h); $unit = '°C'; break;
                case 'pressure_high': $value = self::f($row['pressure_hpa']); $state = self::above($value, $t, $h); $unit = 'hPa'; break;
                case 'pressure_low': $value = self::f($row['pressure_hpa']); $state = self::below($value, $t, $h); $unit = 'hPa'; break;
                case 'accel_high': $value = self::f($row['accel_magnitude']); $state = self::above($value, $t, $h); $unit = 'm/s²'; break;
                case 'gyro_high': $value = self::f($row['gyro_magnitude']); $state = self::above($value, $t, $h); $unit = '°/s'; break;
                case 'rssi_low': $value = self::f($row['rssi_dbm']); $state = self::below($value, $t, $h); $unit = 'dBm'; break;
                case 'gps_fix_lost':
                    // "Lost" means there was a fix before; a cold start is not an alert.
                    if ($row['gps_fix'] === 1) {
                        $state = false;
                    } elseif ($row['gps_fix'] === 0 && (int) ($previous['gps_fix'] ?? 0) === 1) {
                        $state = true;
                    }
                    break;
                case 'gps_comm': $state = $row['gps_comm_ok'] === null ? null : !$row['gps_comm_ok']; break;
                case 'bmp_fail': $state = $row['bmp_ok'] === null ? null : !$row['bmp_ok']; break;
                case 'mpu_fail': $state = $row['mpu_ok'] === null ? null : !$row['mpu_ok']; break;
                case 'loss_high':
                    $loss ??= Db::one(
                        'SELECT COUNT(*) AS got, COALESCE(SUM(lost_before),0) AS lost FROM transmission_logs WHERE device_id = ? AND measured_at > ?',
                        [$id, Util::now(-300)]
                    );
                    $total = $loss['got'] + $loss['lost'];
                    if ($total >= 10) {
                        $value = round(100 * $loss['lost'] / $total, 1);
                        $state = self::above($value, $t, $h);
                        $unit = '%';
                    }
                    break;
                case 'geofence_enter':
                case 'geofence_exit':
                    if ($row['gps_fix'] === 1 && $rule['latitude'] !== null) {
                        $value = round(Util::haversine((float) $rule['latitude'], (float) $rule['longitude'], $row['latitude'], $row['longitude']));
                        $inside = $value <= (int) $rule['radius_m'];
                        $outside = $value > (int) $rule['radius_m'] + $h;
                        $state = $rule['type'] === 'geofence_enter'
                            ? ($inside ? true : ($outside ? false : null))
                            : ($outside ? true : ($inside ? false : null));
                        $unit = 'm from centre';
                    }
                    break;
                case 'lora_lost':
                case 'offline':
                    $state = false; // a fresh packet clears these
                    break;
            }
            self::apply($rule, $device, $state, $value, $value !== null ? "$value $unit" : '');
        }
    }

    /** Receiver-level checks, plus silence checks for its transmitters. */
    public static function evaluateReceiver(int $receiverId, bool $checkSilence = true): void
    {
        $receiver = Db::one('SELECT * FROM devices WHERE id = ?', [$receiverId]);
        $status = Db::one('SELECT * FROM device_status WHERE device_id = ?', [$receiverId]);
        foreach (self::rules($receiverId, ['upload_fail']) as $rule) {
            // Fires while the receiver still holds a backlog after repeated failures.
            $failed = (int) ($status['failed_uploads'] ?? 0);
            $backlog = (int) ($status['queue_size'] ?? 0);
            $state = $failed >= $rule['threshold'] && $backlog > 1 ? true : ($backlog <= 1 ? false : null);
            self::apply($rule, $receiver, $state, (float) $failed, "$failed failed uploads");
        }
        $transmitters = $checkSilence ? Db::all("SELECT * FROM devices WHERE receiver_id = ? AND type = 'transmitter' AND is_active = 1", [$receiverId]) : [];
        foreach ($transmitters as $tx) {
            self::checkSilence($tx, true);
        }
    }

    private static function checkSilence(array $tx, bool $receiverOnline): void
    {
        $last = Util::ts(Db::val('SELECT last_seen_at FROM device_status WHERE device_id = ?', [$tx['id']]));
        if ($last === null) {
            return;
        }
        $silent = time() - $last;
        foreach (self::rules((int) $tx['id'], ['lora_lost', 'offline']) as $rule) {
            if ($rule['type'] === 'lora_lost' && !$receiverOnline) {
                continue; // cannot tell LoRa loss from an internet outage
            }
            $state = $silent > (float) $rule['threshold'];
            self::apply($rule, $tx, $state, (float) $silent, "silent for {$silent}s");
        }
    }

    /** Called by cron: detects silence when nothing at all is arriving. */
    public static function evaluateOffline(): void
    {
        $limit = (int) Util::setting('offline_after_s', '30');
        foreach (Db::all('SELECT * FROM devices WHERE is_active = 1 AND is_demo = 0') as $d) {
            if ($d['type'] === 'transmitter') {
                $rx = Util::ts(Db::val('SELECT last_seen_at FROM device_status WHERE device_id = ?', [$d['receiver_id']]));
                self::checkSilence($d, $rx !== null && time() - $rx <= $limit);
                continue;
            }
            $last = Util::ts(Db::val('SELECT last_seen_at FROM device_status WHERE device_id = ?', [$d['id']]));
            if ($last === null) {
                continue;
            }
            foreach (self::rules((int) $d['id'], ['offline']) as $rule) {
                $silent = time() - $last;
                self::apply($rule, $d, $silent > (float) $rule['threshold'], (float) $silent, "silent for {$silent}s");
            }
        }
    }
}
