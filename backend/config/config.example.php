<?php
// Copy to config.php (kept out of Git). In production keep this folder outside public_html.
return [
    'db' => ['host' => 'localhost', 'port' => 3306, 'name' => 'cpaneluser_telemetry', 'user' => 'cpaneluser_tcc', 'password' => 'CHANGE_ME'],
    'app_url' => 'https://telemetry.example.com', // used in password-reset links
    'require_https' => true,
    'trust_proxy' => false,          // true only behind a proxy that sets X-Forwarded-Proto
    'cors_origins' => [],            // e.g. ['http://localhost:5173'] for local development only
    'session_dir' => __DIR__ . '/../storage/sessions',
    'max_body_bytes' => 65536,
    'device_rate_per_minute' => 120,
    'debug' => false,
    'smtp' => ['host' => '', 'port' => 587, 'user' => '', 'password' => '', 'from' => 'alerts@example.com'],
];
