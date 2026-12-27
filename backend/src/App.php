<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$req = new Request();

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Frame-Options: DENY');
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
header('Cache-Control: no-store');

// CORS: only explicitly listed origins. The same-origin website and the mobile app need none.
$origin = $req->header('Origin');
if ($origin !== '' && in_array($origin, (array) Config::get('cors_origins', []), true)) {
    header("Access-Control-Allow-Origin: $origin");
    header('Vary: Origin');
    header('Access-Control-Allow-Credentials: true');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-CSRF-Token');
    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
}

try {
    if ($req->method === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
    if (Config::get('require_https', true) && !$req->isHttps()) {
        throw new ApiError(403, 'https_required', 'HTTPS is required.');
    }

    $ok = fn(mixed $d = null, array $meta = []) => Response::json($d, $meta);
    $routes = [
        ['GET', '/health', function () use ($ok) {
            try {
                Db::val('SELECT 1');
            } catch (Throwable) {
                throw new ApiError(500, 'server_error', 'Database unavailable.');
            }
            $ok(['status' => 'ok', 'time' => gmdate('Y-m-d\TH:i:s\Z'), 'app_name' => Util::setting('app_name'), 'logo_url' => Util::setting('logo_url')]);
        }],
        ['POST', '/telemetry/ingest', fn() => $ok(Telemetry::ingest($req, false))],
        ['POST', '/telemetry/batch', fn() => $ok(Telemetry::ingest($req, true))],

        ['GET', '/auth/csrf', fn() => $ok(['csrf_token' => Auth::csrfToken($req)])],
        ['POST', '/auth/login', function () use ($req, $ok) {
            // Browser logins must carry the CSRF token too, to stop login CSRF.
            if (($req->body()['client'] ?? 'web') !== 'mobile') {
                Auth::startSession($req);
                if (!hash_equals((string) ($_SESSION['csrf'] ?? ''), $req->header('X-CSRF-Token') ?: '-')) {
                    throw new ApiError(403, 'csrf_failed', 'Security token missing or expired. Reload and try again.');
                }
            }
            $ok(Auth::login($req));
        }],
        ['POST', '/auth/refresh', fn() => $ok(Auth::refresh($req))],
        ['POST', '/auth/logout', function () use ($req, $ok) { Auth::logout($req); $ok(); }],
        ['GET', '/auth/me', function () use ($req, $ok) {
            $u = Auth::user($req);
            Db::run('INSERT IGNORE INTO user_preferences (user_id) VALUES (?)', [$u['id']]);
            $p = Db::one('SELECT theme, timezone, units, refresh_seconds, default_range, email_alerts FROM user_preferences WHERE user_id = ?', [$u['id']]);
            $p['email_alerts'] = (bool) $p['email_alerts'];
            $s = Admin::settings();
            $ok([
                'user' => Auth::publicUser($u),
                'preferences' => $p,
                'settings' => array_intersect_key($s, array_flip(['app_name', 'logo_url', 'map_tile_url', 'map_attribution', 'demo_mode'])),
                'csrf_token' => isset($u['family']) ? null : $_SESSION['csrf'],
            ]);
        }],
        ['PUT', '/auth/profile', function () use ($req, $ok) {
            $u = Auth::user($req);
            $b = $req->body();
            if (isset($b['name'])) {
                $name = trim((string) $b['name']);
                if ($name === '' || strlen($name) > 100) {
                    throw new ApiError(422, 'validation_failed', 'Name is required.');
                }
                Db::update('users', ['name' => $name], 'id = ?', [$u['id']]);
            }
            $p = $b['preferences'] ?? [];
            $valid = [
                'theme' => fn($v) => in_array($v, ['dark', 'light'], true),
                'timezone' => fn($v) => is_string($v) && in_array($v, DateTimeZone::listIdentifiers(DateTimeZone::ALL_WITH_BC), true),
                'units' => fn($v) => in_array($v, ['metric', 'imperial'], true),
                'refresh_seconds' => fn($v) => is_int($v) && $v >= 2 && $v <= 300,
                'default_range' => fn($v) => in_array($v, ['15m', '1h', '24h', '7d', '30d'], true),
                'email_alerts' => fn($v) => is_bool($v),
            ];
            $row = [];
            foreach ((array) $p as $k => $v) {
                if (!isset($valid[$k]) || !$valid[$k]($v)) {
                    throw new ApiError(422, 'validation_failed', "Invalid preference '$k'.");
                }
                $row[$k] = is_bool($v) ? (int) $v : $v;
            }
            if ($row) {
                Db::run('INSERT IGNORE INTO user_preferences (user_id) VALUES (?)', [$u['id']]);
                Db::update('user_preferences', $row, 'user_id = ?', [$u['id']]);
            }
            $ok();
        }],
        ['POST', '/auth/password', function () use ($req, $ok) { Auth::changePassword($req); $ok(); }],
        ['POST', '/auth/forgot', function () use ($req, $ok) { Auth::forgot($req); $ok(); }],
        ['POST', '/auth/reset', function () use ($req, $ok) { Auth::reset($req); $ok(); }],
        ['POST', '/auth/totp/setup', function () use ($req, $ok) {
            $u = Auth::admin($req);
            if ($u['totp_enabled']) {
                throw new ApiError(409, 'conflict', 'Two-factor authentication is already on.');
            }
            $secret = Totp::secret();
            Db::update('users', ['totp_secret' => $secret], 'id = ?', [$u['id']]);
            $label = rawurlencode(Util::setting('app_name') . ':' . $u['email']);
            $ok(['secret' => $secret, 'otpauth_url' => "otpauth://totp/$label?secret=$secret"]);
        }],
        ['POST', '/auth/totp/enable', function () use ($req, $ok) {
            $u = Auth::admin($req);
            Util::rateLimit('totp|' . $u['id'], 8, 900);
            if (!Totp::verify($u['totp_secret'], (string) ($req->body()['code'] ?? ''))) {
                throw new ApiError(422, 'validation_failed', 'Incorrect code.');
            }
            Db::update('users', ['totp_enabled' => 1], 'id = ?', [$u['id']]);
            Util::audit((int) $u['id'], 'totp_enabled');
            $ok();
        }],
        ['POST', '/auth/totp/disable', function () use ($req, $ok) {
            $u = Auth::admin($req);
            Util::rateLimit('totp|' . $u['id'], 8, 900);
            if (!password_verify((string) ($req->body()['password'] ?? ''), $u['password_hash'])) {
                throw new ApiError(422, 'validation_failed', 'Incorrect password.');
            }
            Db::update('users', ['totp_enabled' => 0, 'totp_secret' => null], 'id = ?', [$u['id']]);
            Util::audit((int) $u['id'], 'totp_disabled');
            $ok();
        }],

        ['GET', '/devices', fn() => $ok(Data::devices(Auth::user($req)))],
        ['GET', '/devices/(\d+)', fn($id) => $ok(Data::status(Auth::user($req), $id))],
        ['GET', '/devices/(\d+)/status', fn($id) => $ok(Data::status(Auth::user($req), $id))],
        ['GET', '/devices/(\d+)/gps/history', fn($id) => $ok(Data::gpsHistory(Auth::user($req), $id, $req))],
        ['GET', '/devices/(\d+)/diagnostics', fn($id) => $ok(Data::diagnostics(Auth::user($req), $id, $req))],
        ['GET', '/telemetry/latest', fn() => $ok(Data::latest(Auth::user($req), (int) $req->query('device_id')))],
        ['GET', '/telemetry/history', fn() => $ok(Data::history(Auth::user($req), $req))],
        ['GET', '/telemetry/statistics', fn() => $ok(Data::statistics(Auth::user($req), $req))],
        ['GET', '/alerts', fn() => $ok(...Data::alerts(Auth::user($req), $req))],
        ['POST', '/alerts/(\d+)/acknowledge', function ($id) use ($req, $ok) { Data::acknowledge(Auth::user($req), $id); $ok(); }],
        ['GET', '/export/csv', fn() => Export::run(Auth::user($req), $req, 'csv')],
        ['GET', '/export/excel', fn() => Export::run(Auth::user($req), $req, 'xlsx')],
        ['GET', '/export/pdf', fn() => Export::run(Auth::user($req), $req, 'pdf')],

        ['GET', '/admin/users', function () use ($req, $ok) { Auth::admin($req); $ok(Admin::users()); }],
        ['POST', '/admin/users', fn() => $ok(Admin::saveUser(Auth::admin($req), $req, null))],
        ['PUT', '/admin/users/(\d+)', fn($id) => $ok(Admin::saveUser(Auth::admin($req), $req, $id))],
        ['DELETE', '/admin/users/(\d+)', function ($id) use ($req, $ok) { Admin::deleteUser(Auth::admin($req), $req, $id); $ok(); }],
        ['GET', '/admin/devices', fn() => $ok(Data::devices(Auth::admin($req), true))],
        ['POST', '/admin/devices', fn() => $ok(Admin::saveDevice(Auth::admin($req), $req, null))],
        ['PUT', '/admin/devices/(\d+)', fn($id) => $ok(Admin::saveDevice(Auth::admin($req), $req, $id))],
        ['DELETE', '/admin/devices/(\d+)', function ($id) use ($req, $ok) { Admin::deleteDevice(Auth::admin($req), $req, $id); $ok(); }],
        ['POST', '/admin/devices/(\d+)/reboot', fn($id) => $ok(Admin::requestReboot(Auth::admin($req), $req, $id))],
        ['GET', '/admin/devices/(\d+)/keys', function ($id) use ($req, $ok) { Auth::admin($req); $ok(Admin::keys($id)); }],
        ['POST', '/admin/devices/(\d+)/keys', fn($id) => $ok(Admin::createKey(Auth::admin($req), $req, $id))],
        ['DELETE', '/admin/keys/(\d+)', function ($id) use ($req, $ok) { Admin::revokeKey(Auth::admin($req), $req, $id); $ok(); }],
        ['GET', '/admin/alert-rules', function () use ($req, $ok) { Auth::admin($req); $ok(Admin::rules()); }],
        ['POST', '/admin/alert-rules', fn() => $ok(Admin::saveRule(Auth::admin($req), $req, null))],
        ['PUT', '/admin/alert-rules/(\d+)', fn($id) => $ok(Admin::saveRule(Auth::admin($req), $req, $id))],
        ['DELETE', '/admin/alert-rules/(\d+)', function ($id) use ($req, $ok) { Admin::deleteRule(Auth::admin($req), $req, $id); $ok(); }],
        ['GET', '/admin/settings', function () use ($req, $ok) { Auth::admin($req); $ok(Admin::settings()); }],
        ['PUT', '/admin/settings', fn() => $ok(Admin::saveSettings(Auth::admin($req), $req->body()))],
        ['GET', '/admin/stats', function () use ($req, $ok) { Auth::admin($req); $ok(Admin::stats()); }],
        ['GET', '/admin/audit', function () use ($req, $ok) { Auth::admin($req); $ok(...Admin::audit($req)); }],
        ['POST', '/admin/demo/purge', fn() => $ok(Admin::purgeDemo(Auth::admin($req), $req))],
    ];

    foreach ($routes as [$method, $pattern, $handler]) {
        if ($method === $req->method && preg_match("#^$pattern$#", $req->path, $m)) {
            $handler(...array_map('intval', array_slice($m, 1)));
            exit;
        }
    }
    throw new ApiError(404, 'not_found', 'Unknown endpoint.');
} catch (ApiError $e) {
    Response::error($e);
} catch (Throwable $e) {
    error_log('TCC: ' . $e);
    $detail = Config::get('debug') ? $e->getMessage() : 'Something went wrong on the server.';
    Response::error(new ApiError(500, 'server_error', $detail));
}
