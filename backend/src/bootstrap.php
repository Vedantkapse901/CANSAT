<?php
declare(strict_types=1);

date_default_timezone_set('UTC');
ini_set('display_errors', '0');

foreach (['Core', 'Auth', 'Mailer', 'Telemetry', 'Alerts', 'Data', 'Export', 'Admin'] as $f) {
    require_once __DIR__ . "/$f.php";
}

$configFile = getenv('TCC_CONFIG') ?: __DIR__ . '/../config/config.php';
if (!is_file($configFile)) {
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, "Missing config file: $configFile\n");
        exit(1);
    }
    http_response_code(500);
    header('Content-Type: application/json');
    echo '{"ok":false,"error":{"code":"server_error","message":"Server is not configured."}}';
    exit;
}
Config::load(require $configFile);
