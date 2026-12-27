<?php
declare(strict_types=1);
// Only web-reachable PHP file. Point TCC_APP_DIR (or edit the path) if src/ lives elsewhere.
$app = getenv('TCC_APP_DIR') ?: dirname(__DIR__);
$path = is_file(__DIR__ . '/app-path.php') ? require __DIR__ . '/app-path.php' : $app;
require $path . '/src/App.php';
