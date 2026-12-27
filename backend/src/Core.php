<?php
declare(strict_types=1);

final class ApiError extends Exception
{
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly array $details = []
    ) {
        parent::__construct($message);
    }
}

final class Config
{
    private static array $c = [];

    public static function load(array $c): void
    {
        self::$c = $c;
    }

    public static function get(string $key, mixed $default = null): mixed
    {
        return self::$c[$key] ?? $default;
    }
}

final class Db
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        if (!self::$pdo) {
            $d = Config::get('db');
            self::$pdo = new PDO(
                "mysql:host={$d['host']};port=" . ($d['port'] ?? 3306) . ";dbname={$d['name']};charset=utf8mb4",
                $d['user'],
                $d['password'],
                [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES => false,
                ]
            );
            self::$pdo->exec("SET time_zone = '+00:00'");
            self::$pdo->exec('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
        }
        return self::$pdo;
    }

    public static function run(string $sql, array $args = []): PDOStatement
    {
        $st = self::pdo()->prepare($sql);
        foreach (array_values($args) as $i => $v) {
            if (is_bool($v)) {
                $v = (int) $v;
            }
            $st->bindValue($i + 1, $v, $v === null ? PDO::PARAM_NULL : (is_int($v) ? PDO::PARAM_INT : PDO::PARAM_STR));
        }
        $st->execute();
        return $st;
    }

    public static function all(string $sql, array $args = []): array
    {
        return self::run($sql, $args)->fetchAll();
    }

    public static function one(string $sql, array $args = []): ?array
    {
        return self::run($sql, $args)->fetch() ?: null;
    }

    public static function val(string $sql, array $args = []): mixed
    {
        $v = self::run($sql, $args)->fetchColumn();
        return $v === false ? null : $v;
    }

    /** Column names come from code only, never from request input. */
    public static function insert(string $table, array $row): int
    {
        $cols = implode(',', array_keys($row));
        $marks = implode(',', array_fill(0, count($row), '?'));
        self::run("INSERT INTO $table ($cols) VALUES ($marks)", array_values($row));
        return (int) self::pdo()->lastInsertId();
    }

    public static function update(string $table, array $row, string $where, array $args): int
    {
        $set = implode(',', array_map(fn($c) => "$c = ?", array_keys($row)));
        return self::run("UPDATE $table SET $set WHERE $where", [...array_values($row), ...$args])->rowCount();
    }

    public static function tx(callable $fn): mixed
    {
        for ($attempt = 1; ; $attempt++) {
            self::pdo()->beginTransaction();
            try {
                $result = $fn();
                self::pdo()->commit();
                return $result;
            } catch (Throwable $e) {
                if (self::pdo()->inTransaction()) {
                    self::pdo()->rollBack();
                }
                // Retry once on deadlock.
                if ($attempt < 2 && $e instanceof PDOException && ($e->errorInfo[1] ?? 0) === 1213) {
                    continue;
                }
                throw $e;
            }
        }
    }
}

final class Request
{
    private ?array $body = null;
    public readonly string $method;
    public readonly string $path;

    public function __construct()
    {
        $this->method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        $uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
        // Works at the domain root, in a subfolder, and with ?route= when rewriting is unavailable.
        $pos = strpos($uri, '/api/v1');
        $path = $pos === false ? $uri : substr($uri, $pos + 7);
        if (isset($_GET['route'])) {
            $path = (string) $_GET['route'];
        }
        $this->path = '/' . trim($path, '/');
    }

    public function body(): array
    {
        if ($this->body !== null) {
            return $this->body;
        }
        $max = (int) Config::get('max_body_bytes', 65536);
        if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > $max) {
            throw new ApiError(413, 'payload_too_large', 'Request body is too large.');
        }
        $raw = (string) file_get_contents('php://input', false, null, 0, $max + 1);
        if (strlen($raw) > $max) {
            throw new ApiError(413, 'payload_too_large', 'Request body is too large.');
        }
        if ($raw === '') {
            return $this->body = [];
        }
        $data = json_decode($raw, true, 16);
        if (!is_array($data)) {
            throw new ApiError(400, 'bad_request', 'Body must be a JSON object.');
        }
        return $this->body = $data;
    }

    public function query(string $key, string $default = ''): string
    {
        $v = $_GET[$key] ?? $default;
        return is_string($v) ? $v : $default;
    }

    public function header(string $name): string
    {
        $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
        return (string) ($_SERVER[$key] ?? $_SERVER['REDIRECT_' . $key] ?? '');
    }

    public function ip(): string
    {
        return (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
    }

    public function isHttps(): bool
    {
        return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (Config::get('trust_proxy') && $this->header('X-Forwarded-Proto') === 'https');
    }
}

final class Response
{
    public static function json(mixed $data, array $meta = [], int $status = 200): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        $out = ['ok' => true, 'data' => $data];
        if ($meta) {
            $out['meta'] = $meta;
        }
        echo json_encode($out, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }

    public static function error(ApiError $e): never
    {
        http_response_code($e->status);
        header('Content-Type: application/json; charset=utf-8');
        $err = ['code' => $e->errorCode, 'message' => $e->getMessage()];
        if ($e->details) {
            $err['details'] = $e->details;
        }
        echo json_encode(['ok' => false, 'error' => $err], JSON_UNESCAPED_SLASHES);
        exit;
    }

    public static function file(string $name, string $mime, string $content): never
    {
        header("Content-Type: $mime");
        header("Content-Disposition: attachment; filename=\"$name\"");
        header('Content-Length: ' . strlen($content));
        echo $content;
        exit;
    }
}

final class Util
{
    public static function now(int $offset = 0): string
    {
        return gmdate('Y-m-d H:i:s', time() + $offset);
    }

    /** DB UTC datetime to ISO-8601. */
    public static function iso(?string $db): ?string
    {
        return $db === null ? null : str_replace(' ', 'T', $db) . 'Z';
    }

    public static function ts(?string $db): ?int
    {
        return $db === null ? null : (int) strtotime($db . ' UTC');
    }

    public static function setting(string $key, string $default = ''): string
    {
        $v = Db::val('SELECT value FROM system_settings WHERE setting_key = ?', [$key]);
        return $v === null ? $default : (string) $v;
    }

    public static function audit(?int $userId, string $action, string $detail = ''): void
    {
        Db::insert('audit_logs', [
            'user_id' => $userId,
            'action' => $action,
            'detail' => substr($detail, 0, 500),
            'ip' => $_SERVER['REMOTE_ADDR'] ?? null,
            'created_at' => self::now(),
        ]);
    }

    public static function rateLimit(string $key, int $max, int $windowSeconds): void
    {
        $bucket = hash('sha256', $key . '|' . intdiv(time(), $windowSeconds));
        Db::run(
            'INSERT INTO rate_limits (bucket, hits, expires_at) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE hits = hits + 1',
            [$bucket, self::now($windowSeconds)]
        );
        if ((int) Db::val('SELECT hits FROM rate_limits WHERE bucket = ?', [$bucket]) > $max) {
            header("Retry-After: $windowSeconds");
            throw new ApiError(429, 'rate_limited', 'Too many requests. Try again later.');
        }
    }

    public static function haversine(float $lat1, float $lon1, float $lat2, float $lon2): float
    {
        $dLat = deg2rad($lat2 - $lat1);
        $dLon = deg2rad($lon2 - $lon1);
        $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLon / 2) ** 2;
        return 6371000 * 2 * asin(min(1.0, sqrt($a)));
    }
}
