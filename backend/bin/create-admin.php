<?php
// Usage: php bin/create-admin.php email@example.com "Full Name"
// The password is read from the TCC_ADMIN_PASSWORD variable or typed at the prompt.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__ . '/../src/bootstrap.php';

[$email, $name] = [strtolower($argv[1] ?? ''), $argv[2] ?? 'Administrator'];
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    fwrite(STDERR, "Usage: php bin/create-admin.php email@example.com \"Full Name\"\n");
    exit(1);
}
$password = getenv('TCC_ADMIN_PASSWORD') ?: '';
if ($password === '') {
    echo 'Password (10+ characters, visible while typing): ';
    $password = trim((string) fgets(STDIN));
}
try {
    Auth::validatePassword($password);
} catch (ApiError $e) {
    fwrite(STDERR, $e->getMessage() . "\n");
    exit(1);
}
if (Db::val('SELECT 1 FROM users WHERE email = ?', [$email])) {
    fwrite(STDERR, "That email already exists.\n");
    exit(1);
}
$id = Db::insert('users', ['email' => $email, 'name' => $name, 'role' => 'admin',
    'password_hash' => password_hash($password, PASSWORD_DEFAULT), 'created_at' => Util::now()]);
Db::run('INSERT INTO user_preferences (user_id) VALUES (?)', [$id]);
Util::audit($id, 'admin_created', 'cli');
echo "Administrator created.\n";
