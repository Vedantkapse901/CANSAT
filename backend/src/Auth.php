<?php
declare(strict_types=1);

final class Auth
{
    private const ACCESS_TTL = 3600;
    private const REFRESH_TTL = 30 * 86400;
    private const SESSION_IDLE = 3600;

    public static function startSession(Request $req, bool $remember = false): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        ini_set('session.use_strict_mode', '1');
        ini_set('session.gc_maxlifetime', (string) self::REFRESH_TTL);
        $dir = Config::get('session_dir');
        if ($dir && (is_dir($dir) || mkdir($dir, 0700, true))) {
            // Private directory so another site's garbage collector cannot expire our sessions.
            session_save_path($dir);
        }
        session_name('tcc_session');
        session_set_cookie_params([
            'lifetime' => $remember ? self::REFRESH_TTL : 0,
            'path' => '/',
            'secure' => $req->isHttps(),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        session_start();
    }

    public static function csrfToken(Request $req): string
    {
        self::startSession($req);
        return $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    }

    private static function checkCsrf(Request $req): void
    {
        if (in_array($req->method, ['GET', 'HEAD', 'OPTIONS'], true)) {
            return;
        }
        $sent = $req->header('X-CSRF-Token');
        if ($sent === '' || !hash_equals((string) ($_SESSION['csrf'] ?? ''), $sent)) {
            throw new ApiError(403, 'csrf_failed', 'Security token missing or expired. Reload and try again.');
        }
    }

    /** Current user from bearer token or browser session. */
    public static function user(Request $req): array
    {
        $header = $req->header('Authorization');
        if (str_starts_with($header, 'Bearer ')) {
            $row = Db::one(
                "SELECT u.*, t.family FROM auth_tokens t JOIN users u ON u.id = t.user_id
                 WHERE t.token_hash = ? AND t.type = 'access' AND t.revoked_at IS NULL AND t.expires_at > ?",
                [hash('sha256', substr($header, 7)), Util::now()]
            );
            if (!$row || !$row['is_active']) {
                throw new ApiError(401, 'unauthenticated', 'Token is invalid or expired.');
            }
            return $row;
        }
        if (empty($_COOKIE['tcc_session'])) {
            throw new ApiError(401, 'unauthenticated', 'Sign in required.');
        }
        self::startSession($req);
        $uid = $_SESSION['uid'] ?? null;
        $idleOk = !empty($_SESSION['remember']) || time() - ($_SESSION['seen'] ?? 0) < self::SESSION_IDLE;
        $user = $uid && $idleOk ? Db::one('SELECT * FROM users WHERE id = ? AND is_active = 1', [$uid]) : null;
        // A password change invalidates other sessions.
        if (!$user || !hash_equals((string) ($_SESSION['pw'] ?? ''), self::pwStamp($user))) {
            $_SESSION = [];
            throw new ApiError(401, 'unauthenticated', 'Your session has expired. Sign in again.');
        }
        self::checkCsrf($req);
        $_SESSION['seen'] = time();
        return $user;
    }

    public static function admin(Request $req): array
    {
        $u = self::user($req);
        if ($u['role'] !== 'admin') {
            throw new ApiError(403, 'forbidden', 'Administrator access required.');
        }
        return $u;
    }

    private static function pwStamp(array $user): string
    {
        return substr(hash('sha256', $user['password_hash']), 0, 16);
    }

    public static function publicUser(array $u): array
    {
        return [
            'id' => (int) $u['id'],
            'email' => $u['email'],
            'name' => $u['name'],
            'role' => $u['role'],
            'totp_enabled' => (bool) $u['totp_enabled'],
        ];
    }

    public static function login(Request $req): array
    {
        $b = $req->body();
        $email = strtolower(trim((string) ($b['email'] ?? '')));
        $password = (string) ($b['password'] ?? '');
        Util::rateLimit('login-ip|' . $req->ip(), 20, 900);
        Util::rateLimit('login-user|' . $email . '|' . $req->ip(), 6, 900);

        $user = Db::one('SELECT * FROM users WHERE email = ?', [$email]);
        // Verify against a dummy hash for unknown users so timing does not reveal accounts.
        $hash = $user['password_hash'] ?? '$2y$12$usesomesillystringforsalttrnevJ3i8LrFKmNCqlnkqjxdMbK0e5a';
        if (!password_verify($password, $hash) || !$user || !$user['is_active']) {
            Util::audit($user ? (int) $user['id'] : null, 'login_failed', $email);
            throw new ApiError(401, 'unauthenticated', 'Incorrect email or password.');
        }
        if ($user['totp_enabled']) {
            $code = (string) ($b['totp'] ?? '');
            if ($code === '') {
                throw new ApiError(401, 'totp_required', 'Enter the code from your authenticator app.');
            }
            if (!Totp::verify($user['totp_secret'], $code)) {
                Util::audit((int) $user['id'], 'login_failed', 'bad 2FA code');
                throw new ApiError(401, 'totp_required', 'Incorrect authentication code.');
            }
        }
        Db::update('users', ['last_login_at' => Util::now()], 'id = ?', [$user['id']]);
        Util::audit((int) $user['id'], 'login', (string) ($b['client'] ?? 'web'));

        if (($b['client'] ?? 'web') === 'mobile') {
            return ['user' => self::publicUser($user)] + self::issueTokens((int) $user['id'], bin2hex(random_bytes(16)));
        }
        $remember = !empty($b['remember']);
        self::startSession($req, $remember);
        session_regenerate_id(true);
        if ($remember) {
            setcookie(session_name(), session_id(), [
                'expires' => time() + self::REFRESH_TTL,
                'path' => '/',
                'secure' => $req->isHttps(),
                'httponly' => true,
                'samesite' => 'Lax',
            ]);
        }
        $_SESSION = [
            'uid' => (int) $user['id'],
            'pw' => self::pwStamp($user),
            'seen' => time(),
            'remember' => $remember,
            'csrf' => bin2hex(random_bytes(32)),
        ];
        return ['user' => self::publicUser($user), 'csrf_token' => $_SESSION['csrf']];
    }

    private static function newToken(int $userId, string $type, string $family, int $ttl): string
    {
        $token = bin2hex(random_bytes(32));
        Db::insert('auth_tokens', [
            'user_id' => $userId,
            'type' => $type,
            'token_hash' => hash('sha256', $token),
            'family' => $family,
            'expires_at' => Util::now($ttl),
            'created_at' => Util::now(),
        ]);
        return $token;
    }

    private static function issueTokens(int $userId, string $family): array
    {
        return [
            'access_token' => self::newToken($userId, 'access', $family, self::ACCESS_TTL),
            'refresh_token' => self::newToken($userId, 'refresh', $family, self::REFRESH_TTL),
            'expires_in' => self::ACCESS_TTL,
        ];
    }

    public static function refresh(Request $req): array
    {
        Util::rateLimit('refresh|' . $req->ip(), 60, 900);
        $token = (string) ($req->body()['refresh_token'] ?? '');
        $row = Db::one(
            "SELECT t.*, u.is_active FROM auth_tokens t JOIN users u ON u.id = t.user_id
             WHERE t.token_hash = ? AND t.type = 'refresh'",
            [hash('sha256', $token)]
        );
        if (!$row || !$row['is_active'] || $row['expires_at'] <= Util::now()) {
            throw new ApiError(401, 'unauthenticated', 'Session expired. Sign in again.');
        }
        // Rotation: reuse of a spent refresh token revokes the whole family.
        $claimed = Db::run('UPDATE auth_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', [Util::now(), $row['id']])->rowCount();
        if (!$claimed) {
            self::revokeFamily($row['family']);
            throw new ApiError(401, 'unauthenticated', 'Session expired. Sign in again.');
        }
        return self::issueTokens((int) $row['user_id'], $row['family']);
    }

    private static function revokeFamily(string $family): void
    {
        Db::run('UPDATE auth_tokens SET revoked_at = ? WHERE family = ? AND revoked_at IS NULL', [Util::now(), $family]);
    }

    public static function logout(Request $req): void
    {
        $user = self::user($req);
        if (isset($user['family'])) {
            self::revokeFamily($user['family']);
        } else {
            $_SESSION = [];
            session_destroy();
            setcookie(session_name(), '', ['expires' => 1, 'path' => '/']);
        }
        Util::audit((int) $user['id'], 'logout');
    }

    public static function validatePassword(string $password): void
    {
        if (strlen($password) < 10 || strlen($password) > 72) {
            throw new ApiError(422, 'validation_failed', 'Password must be 10 to 72 characters.');
        }
    }

    public static function setPassword(int $userId, string $password): void
    {
        self::validatePassword($password);
        Db::update('users', ['password_hash' => password_hash($password, PASSWORD_DEFAULT)], 'id = ?', [$userId]);
        Db::run('UPDATE auth_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [Util::now(), $userId]);
    }

    public static function changePassword(Request $req): void
    {
        $u = self::user($req);
        Util::rateLimit('pwchange|' . $u['id'], 6, 900);
        $b = $req->body();
        if (!password_verify((string) ($b['current_password'] ?? ''), $u['password_hash'])) {
            throw new ApiError(422, 'validation_failed', 'Current password is incorrect.');
        }
        self::setPassword((int) $u['id'], (string) ($b['new_password'] ?? ''));
        if (!isset($u['family'])) {
            session_regenerate_id(true);
            $_SESSION['pw'] = self::pwStamp(Db::one('SELECT password_hash FROM users WHERE id = ?', [$u['id']]));
        }
        Util::audit((int) $u['id'], 'password_changed');
    }

    public static function forgot(Request $req): void
    {
        Util::rateLimit('forgot|' . $req->ip(), 5, 3600);
        $email = strtolower(trim((string) ($req->body()['email'] ?? '')));
        $user = Db::one('SELECT id, email FROM users WHERE email = ? AND is_active = 1', [$email]);
        // app_url comes from configuration, never from the Host header.
        $base = rtrim((string) Config::get('app_url', ''), '/');
        if ($user && $base !== '' && Mailer::configured()) {
            $token = self::newToken((int) $user['id'], 'reset', bin2hex(random_bytes(16)), 1800);
            Mailer::send(
                $user['email'],
                'Password reset',
                "Open this link within 30 minutes to choose a new password:\n$base/reset?token=$token\n\nIf you did not ask for this, ignore this message."
            );
            Util::audit((int) $user['id'], 'password_reset_requested');
        }
    }

    public static function reset(Request $req): void
    {
        Util::rateLimit('reset|' . $req->ip(), 10, 3600);
        $b = $req->body();
        $row = Db::one(
            "SELECT * FROM auth_tokens WHERE token_hash = ? AND type = 'reset' AND revoked_at IS NULL AND expires_at > ?",
            [hash('sha256', (string) ($b['token'] ?? '')), Util::now()]
        );
        if (!$row) {
            throw new ApiError(422, 'validation_failed', 'This reset link is invalid or has expired.');
        }
        self::setPassword((int) $row['user_id'], (string) ($b['password'] ?? ''));
        Util::audit((int) $row['user_id'], 'password_reset');
    }
}

/** RFC 6238 time-based one-time passwords (SHA-1, 6 digits, 30 s). */
final class Totp
{
    private const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    public static function secret(): string
    {
        $s = '';
        for ($i = 0; $i < 32; $i++) {
            $s .= self::ALPHABET[random_int(0, 31)];
        }
        return $s;
    }

    public static function code(string $secret, int $step): string
    {
        $bits = '';
        foreach (str_split($secret) as $c) {
            $bits .= str_pad(decbin((int) strpos(self::ALPHABET, $c)), 5, '0', STR_PAD_LEFT);
        }
        $key = '';
        foreach (str_split(substr($bits, 0, intdiv(strlen($bits), 8) * 8), 8) as $byte) {
            $key .= chr((int) bindec($byte));
        }
        $h = hash_hmac('sha1', pack('J', $step), $key, true);
        $o = ord($h[19]) & 15;
        $n = (unpack('N', substr($h, $o, 4))[1] & 0x7fffffff) % 1000000;
        return str_pad((string) $n, 6, '0', STR_PAD_LEFT);
    }

    public static function verify(?string $secret, string $code): bool
    {
        if (!$secret) {
            return false;
        }
        $step = intdiv(time(), 30);
        for ($i = -1; $i <= 1; $i++) {
            if (hash_equals(self::code($secret, $step + $i), $code)) {
                return true;
            }
        }
        return false;
    }
}
