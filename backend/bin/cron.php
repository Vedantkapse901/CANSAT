<?php
// Run every minute from cPanel Cron Jobs: php /home/USER/tcc/bin/cron.php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__ . '/../src/bootstrap.php';

Alerts::evaluateOffline();

function purge(string $table, string $column, string $setting): void
{
    $days = (int) Util::setting($setting, '0');
    if ($days <= 0) {
        return; // 0 = keep forever
    }
    // Small batches so shared hosting limits are not hit.
    for ($i = 0; $i < 20; $i++) {
        $n = Db::run("DELETE FROM $table WHERE $column < ? LIMIT 2000", [Util::now(-$days * 86400)])->rowCount();
        if ($n < 2000) {
            break;
        }
    }
}
purge('telemetry_history', 'measured_at', 'retention_history_days');
purge('gps_history', 'measured_at', 'retention_gps_days');
purge('transmission_logs', 'received_at', 'retention_packet_days');
purge('alerts', 'triggered_at', 'retention_alert_days');
purge('audit_logs', 'created_at', 'retention_audit_days');
Db::run('DELETE FROM rate_limits WHERE expires_at < ?', [Util::now()]);
Db::run('DELETE FROM auth_tokens WHERE expires_at < ?', [Util::now()]);
Db::run("INSERT INTO system_settings (setting_key, value) VALUES ('last_cron_at', ?) ON DUPLICATE KEY UPDATE value = ?", [Util::now(), Util::now()]);
