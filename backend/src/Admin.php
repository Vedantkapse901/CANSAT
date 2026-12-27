<?php
declare(strict_types=1);

final class Admin
{
    private const SETTINGS = [
        'app_name' => '/^[^<>]{1,60}$/u',
        'logo_url' => '#^(|https://[^\s"<>]{1,500})$#',
        'history_interval_s' => '/^([5-9]|[1-9]\d{1,3})$/',
        'gps_interval_s' => '/^([5-9]|[1-9]\d{1,3})$/',
        'offline_after_s' => '/^([1-9]\d{1,3})$/',
        'stale_after_s' => '/^([1-9]\d{0,3})$/',
        'demo_mode' => '/^[01]$/',
        'retention_history_days' => '/^\d{1,4}$/',
        'retention_gps_days' => '/^\d{1,4}$/',
        'retention_packet_days' => '/^\d{1,4}$/',
        'retention_alert_days' => '/^\d{1,4}$/',
        'retention_audit_days' => '/^\d{1,4}$/',
        'map_tile_url' => '#^https://[^\s"<>]{1,500}$#',
        'map_attribution' => '/^[^<>]{1,200}$/u',
    ];

    public static function settings(): array
    {
        // "reboot:<id>" rows are pending device commands, not settings.
        return array_column(Db::all("SELECT setting_key, value FROM system_settings WHERE setting_key NOT LIKE 'reboot:%'"), 'value', 'setting_key');
    }

    public static function saveSettings(array $actor, array $body): array
    {
        foreach ($body as $k => $v) {
            if (!isset(self::SETTINGS[$k]) || !is_scalar($v) || !preg_match(self::SETTINGS[$k], (string) $v)) {
                throw new ApiError(422, 'validation_failed', "Invalid value for setting '$k'.");
            }
        }
        foreach ($body as $k => $v) {
            Db::run('INSERT INTO system_settings (setting_key, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = ?', [$k, (string) $v, (string) $v]);
        }
        Util::audit((int) $actor['id'], 'settings_updated', implode(',', array_keys($body)));
        return self::settings();
    }

    private static function confirm(Request $req): void
    {
        if (($req->body()['confirm'] ?? false) !== true) {
            throw new ApiError(422, 'validation_failed', 'This action needs {"confirm": true}.');
        }
    }

    // ---- remote restart ----

    /** Queued until the device's receiver next contacts the server; ignored after 2 minutes. */
    public static function requestReboot(array $actor, Request $req, int $deviceId): array
    {
        self::confirm($req);
        $d = Db::one('SELECT id, device_uid, type, receiver_id, is_active, is_demo FROM devices WHERE id = ?', [$deviceId]);
        if (!$d) {
            throw new ApiError(404, 'not_found', 'Device not found.');
        }
        if (!$d['is_active'] || $d['is_demo'] || ($d['type'] === 'transmitter' && !$d['receiver_id'])) {
            throw new ApiError(409, 'conflict', 'This device cannot be restarted: it is disabled, simulated or has no receiver.');
        }
        $now = (string) time();
        Db::run('INSERT INTO system_settings (setting_key, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = ?', ["reboot:$deviceId", $now, $now]);
        Util::audit((int) $actor['id'], 'device_reboot_requested', $d['device_uid']);
        return ['device_uid' => $d['device_uid'], 'expires_in_s' => 120];
    }

    // ---- users ----

    public static function users(): array
    {
        $links = [];
        foreach (Db::all('SELECT * FROM user_devices') as $l) {
            $links[$l['user_id']][] = (int) $l['device_id'];
        }
        return array_map(fn($u) => [
            'id' => (int) $u['id'],
            'email' => $u['email'],
            'name' => $u['name'],
            'role' => $u['role'],
            'is_active' => (bool) $u['is_active'],
            'last_login_at' => Util::iso($u['last_login_at']),
            'device_ids' => $links[$u['id']] ?? [],
        ], Db::all('SELECT * FROM users ORDER BY name'));
    }

    public static function saveUser(array $actor, Request $req, ?int $id): array
    {
        $b = $req->body();
        $row = [];
        if (array_key_exists('email', $b) || !$id) {
            $email = strtolower(trim((string) ($b['email'] ?? '')));
            if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 190) {
                throw new ApiError(422, 'validation_failed', 'A valid email is required.');
            }
            if (Db::val('SELECT 1 FROM users WHERE email = ? AND id <> ?', [$email, $id ?? 0])) {
                throw new ApiError(409, 'conflict', 'That email is already in use.');
            }
            $row['email'] = $email;
        }
        if (array_key_exists('name', $b) || !$id) {
            $name = trim((string) ($b['name'] ?? ''));
            if ($name === '' || strlen($name) > 100) {
                throw new ApiError(422, 'validation_failed', 'Name is required.');
            }
            $row['name'] = $name;
        }
        if (isset($b['role'])) {
            if (!in_array($b['role'], ['admin', 'user'], true)) {
                throw new ApiError(422, 'validation_failed', 'Unknown role.');
            }
            $row['role'] = $b['role'];
        }
        if (isset($b['is_active'])) {
            $row['is_active'] = (int) (bool) $b['is_active'];
        }
        if ($id === (int) $actor['id'] && (($row['role'] ?? 'admin') !== 'admin' || ($row['is_active'] ?? 1) === 0)) {
            throw new ApiError(422, 'validation_failed', 'You cannot demote or disable your own account.');
        }
        $password = (string) ($b['password'] ?? '');
        if (!$id || $password !== '') {
            Auth::validatePassword($password);
        }
        if ($id) {
            if (!Db::val('SELECT 1 FROM users WHERE id = ?', [$id])) {
                throw new ApiError(404, 'not_found', 'User not found.');
            }
            if ($row) {
                Db::update('users', $row, 'id = ?', [$id]);
            }
            if ($password !== '') {
                Auth::setPassword($id, $password);
            }
        } else {
            $id = Db::insert('users', $row + ['password_hash' => password_hash($password, PASSWORD_DEFAULT), 'created_at' => Util::now()]);
            Db::run('INSERT INTO user_preferences (user_id) VALUES (?)', [$id]);
        }
        if (isset($b['device_ids']) && is_array($b['device_ids'])) {
            Db::run('DELETE FROM user_devices WHERE user_id = ?', [$id]);
            foreach (array_unique(array_map('intval', $b['device_ids'])) as $d) {
                Db::run("INSERT INTO user_devices (user_id, device_id) SELECT ?, id FROM devices WHERE id = ? AND type = 'transmitter'", [$id, $d]);
            }
        }
        Util::audit((int) $actor['id'], 'user_saved', "user=$id");
        return ['id' => $id];
    }

    public static function deleteUser(array $actor, Request $req, int $id): void
    {
        self::confirm($req);
        if ($id === (int) $actor['id']) {
            throw new ApiError(422, 'validation_failed', 'You cannot delete your own account.');
        }
        Db::run('DELETE FROM users WHERE id = ?', [$id]);
        Util::audit((int) $actor['id'], 'user_deleted', "user=$id");
    }

    // ---- devices and keys ----

    public static function saveDevice(array $actor, Request $req, ?int $id): array
    {
        $b = $req->body();
        $existing = $id ? Db::one('SELECT * FROM devices WHERE id = ?', [$id]) : null;
        if ($id && !$existing) {
            throw new ApiError(404, 'not_found', 'Device not found.');
        }
        $row = [];
        if (!$id) {
            $uid = strtoupper(trim((string) ($b['device_uid'] ?? '')));
            if (!preg_match('/^[A-Z0-9_-]{3,32}$/', $uid)) {
                throw new ApiError(422, 'validation_failed', 'Device ID: 3-32 letters, digits, - or _.');
            }
            if (Db::val('SELECT 1 FROM devices WHERE device_uid = ?', [$uid])) {
                throw new ApiError(409, 'conflict', 'That device ID already exists.');
            }
            if (!in_array($b['type'] ?? '', ['transmitter', 'receiver'], true)) {
                throw new ApiError(422, 'validation_failed', 'type must be transmitter or receiver.');
            }
            $row = ['device_uid' => $uid, 'type' => $b['type'], 'is_demo' => (int) !empty($b['is_demo']), 'created_at' => Util::now()];
        }
        $type = $existing['type'] ?? $row['type'];
        if (array_key_exists('name', $b) || !$id) {
            $name = trim((string) ($b['name'] ?? ''));
            if ($name === '' || strlen($name) > 100) {
                throw new ApiError(422, 'validation_failed', 'Name is required.');
            }
            $row['name'] = $name;
        }
        if (array_key_exists('description', $b)) {
            $row['description'] = substr((string) $b['description'], 0, 500) ?: null;
        }
        if (array_key_exists('receiver_id', $b)) {
            $rid = $b['receiver_id'] ? (int) $b['receiver_id'] : null;
            if ($rid !== null && ($type !== 'transmitter' || !Db::val("SELECT 1 FROM devices WHERE id = ? AND type = 'receiver'", [$rid]))) {
                throw new ApiError(422, 'validation_failed', 'receiver_id must be a receiver, set on a transmitter.');
            }
            $row['receiver_id'] = $rid;
        }
        if (array_key_exists('history_interval_s', $b)) {
            $v = $b['history_interval_s'] ? (int) $b['history_interval_s'] : null;
            if ($v !== null && ($v < 5 || $v > 86400)) {
                throw new ApiError(422, 'validation_failed', 'History interval must be 5 to 86400 seconds.');
            }
            $row['history_interval_s'] = $v;
        }
        if (isset($b['is_active'])) {
            $row['is_active'] = (int) (bool) $b['is_active'];
        }
        if ($id) {
            if ($row) {
                Db::update('devices', $row, 'id = ?', [$id]);
            }
        } else {
            $id = Db::insert('devices', $row);
        }
        Util::audit((int) $actor['id'], 'device_saved', "device=$id");
        return ['id' => $id];
    }

    public static function deleteDevice(array $actor, Request $req, int $id): void
    {
        self::confirm($req);
        Db::run('DELETE FROM devices WHERE id = ?', [$id]);
        Util::audit((int) $actor['id'], 'device_deleted', "device=$id");
    }

    public static function keys(int $deviceId): array
    {
        return array_map(fn($k) => [
            'id' => (int) $k['id'],
            'prefix' => $k['key_prefix'],
            'created_at' => Util::iso($k['created_at']),
            'last_used_at' => Util::iso($k['last_used_at']),
            'revoked_at' => Util::iso($k['revoked_at']),
        ], Db::all('SELECT * FROM device_api_keys WHERE device_id = ? ORDER BY id DESC', [$deviceId]));
    }

    /** The plaintext key is returned exactly once. {"rotate": true} revokes older keys. */
    public static function createKey(array $actor, Request $req, int $deviceId): array
    {
        if (!Db::val("SELECT 1 FROM devices WHERE id = ? AND type = 'receiver'", [$deviceId])) {
            throw new ApiError(422, 'validation_failed', 'API keys belong to receivers.');
        }
        if (!empty($req->body()['rotate'])) {
            Db::run('UPDATE device_api_keys SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL', [Util::now(), $deviceId]);
        }
        $key = 'tcc_' . bin2hex(random_bytes(24));
        Db::insert('device_api_keys', [
            'device_id' => $deviceId,
            'key_hash' => hash('sha256', $key),
            'key_prefix' => substr($key, 0, 10),
            'created_at' => Util::now(),
        ]);
        Util::audit((int) $actor['id'], 'api_key_created', "device=$deviceId");
        return ['api_key' => $key];
    }

    public static function revokeKey(array $actor, Request $req, int $keyId): void
    {
        self::confirm($req);
        Db::run('UPDATE device_api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', [Util::now(), $keyId]);
        Util::audit((int) $actor['id'], 'api_key_revoked', "key=$keyId");
    }

    // ---- alert rules ----

    public static function rules(): array
    {
        return array_map(function ($r) {
            foreach (['id', 'device_id', 'radius_m', 'cooldown_s', 'threshold', 'hysteresis', 'latitude', 'longitude'] as $k) {
                $r[$k] = $r[$k] === null ? null : $r[$k] + 0;
            }
            $r['email'] = (bool) $r['email'];
            $r['enabled'] = (bool) $r['enabled'];
            return $r;
        }, Db::all('SELECT * FROM alert_rules ORDER BY type, id'));
    }

    public static function saveRule(array $actor, Request $req, ?int $id): array
    {
        $b = $req->body();
        $old = $id ? Db::one('SELECT * FROM alert_rules WHERE id = ?', [$id]) : null;
        if ($id && !$old) {
            throw new ApiError(404, 'not_found', 'Rule not found.');
        }
        $m = $b + ($old ?? ['hysteresis' => 0, 'severity' => 'warning', 'cooldown_s' => 300, 'email' => false, 'enabled' => true]);
        $num = fn($k) => isset($m[$k]) && $m[$k] !== '' && is_numeric($m[$k]) ? $m[$k] + 0 : null;
        $row = [
            'device_id' => !empty($m['device_id']) ? (int) $m['device_id'] : null,
            'name' => substr(trim((string) ($m['name'] ?? '')), 0, 100),
            'type' => (string) ($m['type'] ?? ''),
            'threshold' => $num('threshold'),
            'hysteresis' => max(0, $num('hysteresis') ?? 0),
            'latitude' => $num('latitude'),
            'longitude' => $num('longitude'),
            'radius_m' => $num('radius_m') === null ? null : (int) $num('radius_m'),
            'severity' => (string) $m['severity'],
            'cooldown_s' => max(0, (int) $m['cooldown_s']),
            'email' => (int) (bool) $m['email'],
            'enabled' => (int) (bool) $m['enabled'],
        ];
        $geo = str_starts_with($row['type'], 'geofence_');
        $stateOnly = in_array($row['type'], ['gps_fix_lost', 'gps_comm', 'bmp_fail', 'mpu_fail'], true);
        if ($row['name'] === '' || !in_array($row['type'], Alerts::TYPES, true) || !in_array($row['severity'], ['info', 'warning', 'critical'], true)) {
            throw new ApiError(422, 'validation_failed', 'Name, a known type and a severity are required.');
        }
        if ($geo && ($row['latitude'] === null || $row['longitude'] === null || abs($row['latitude']) > 90 || abs($row['longitude']) > 180 || (int) $row['radius_m'] <= 0)) {
            throw new ApiError(422, 'validation_failed', 'Geofences need latitude, longitude and radius.');
        }
        if (!$geo && !$stateOnly && $row['threshold'] === null) {
            throw new ApiError(422, 'validation_failed', 'This rule type needs a threshold.');
        }
        if ($id) {
            Db::update('alert_rules', $row, 'id = ?', [$id]);
            if (!$row['enabled']) {
                Db::run('UPDATE alerts SET resolved_at = ? WHERE rule_id = ? AND resolved_at IS NULL', [Util::now(), $id]);
            }
        } else {
            $id = Db::insert('alert_rules', $row);
        }
        Util::audit((int) $actor['id'], 'alert_rule_saved', "rule=$id");
        return ['id' => $id];
    }

    public static function deleteRule(array $actor, Request $req, int $id): void
    {
        self::confirm($req);
        Db::run('DELETE FROM alert_rules WHERE id = ?', [$id]);
        Util::audit((int) $actor['id'], 'alert_rule_deleted', "rule=$id");
    }

    // ---- server ----

    public static function stats(): array
    {
        $tables = Db::all(
            'SELECT table_name AS name, table_rows AS approx_rows, ROUND((data_length + index_length) / 1024) AS size_kb
             FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name'
        );
        return [
            'tables' => $tables,
            'php_version' => PHP_VERSION,
            'database_version' => Db::val('SELECT VERSION()'),
            'server_time' => gmdate('Y-m-d\TH:i:s\Z'),
            'smtp_configured' => Mailer::configured(),
            'last_cron_at' => Util::iso(Util::setting('last_cron_at') ?: null),
            'disk_free_mb' => function_exists('disk_free_space') ? (int) (@disk_free_space(__DIR__) / 1048576) : null,
        ];
    }

    public static function audit(Request $req): array
    {
        $page = max(1, (int) $req->query('page', '1'));
        $offset = ($page - 1) * 50;
        $where = $req->query('filter') === 'auth' ? "WHERE a.action IN ('login','login_failed','logout','password_changed','password_reset','password_reset_requested')" : '';
        $rows = Db::all(
            "SELECT a.id, a.action, a.detail, a.ip, a.created_at, u.email FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
             $where ORDER BY a.id DESC LIMIT 50 OFFSET $offset"
        );
        $total = (int) Db::val("SELECT COUNT(*) FROM audit_logs a $where");
        return [array_map(function ($r) {
            $r['created_at'] = Util::iso($r['created_at']);
            return $r;
        }, $rows), ['page' => $page, 'per_page' => 50, 'total' => $total]];
    }

    public static function purgeDemo(array $actor, Request $req): array
    {
        self::confirm($req);
        $ids = array_column(Db::all('SELECT id FROM devices WHERE is_demo = 1'), 'id');
        foreach ($ids as $id) {
            foreach (['telemetry_latest', 'telemetry_history', 'gps_history', 'transmission_logs', 'alerts', 'device_status'] as $t) {
                Db::run("DELETE FROM $t WHERE device_id = ?", [$id]);
            }
        }
        Util::audit((int) $actor['id'], 'demo_purged', count($ids) . ' devices');
        return ['devices' => count($ids)];
    }
}
