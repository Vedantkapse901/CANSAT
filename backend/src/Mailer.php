<?php
declare(strict_types=1);

/** Minimal SMTP client (implicit TLS or STARTTLS, AUTH LOGIN). Configure 'smtp' in config.php. */
final class Mailer
{
    public static function configured(): bool
    {
        return !empty(Config::get('smtp')['host']);
    }

    public static function send(string $to, string $subject, string $body): bool
    {
        $c = Config::get('smtp');
        if (empty($c['host']) || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
            return false;
        }
        try {
            $port = (int) ($c['port'] ?? 587);
            $prefix = $port === 465 ? 'ssl://' : '';
            $s = @stream_socket_client($prefix . $c['host'] . ':' . $port, $errno, $error, 8);
            if (!$s) {
                throw new RuntimeException("SMTP connect failed: $error");
            }
            stream_set_timeout($s, 8);
            self::cmd($s, null, '220');
            self::cmd($s, 'EHLO localhost', '250');
            if ($port !== 465 && ($c['starttls'] ?? true)) {
                self::cmd($s, 'STARTTLS', '220');
                if (!stream_socket_enable_crypto($s, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                    throw new RuntimeException('STARTTLS failed');
                }
                self::cmd($s, 'EHLO localhost', '250');
            }
            if (!empty($c['user'])) {
                self::cmd($s, 'AUTH LOGIN', '334');
                self::cmd($s, base64_encode($c['user']), '334');
                self::cmd($s, base64_encode($c['password']), '235');
            }
            $from = str_replace(["\r", "\n"], '', $c['from']);
            $subject = str_replace(["\r", "\n"], ' ', $subject);
            self::cmd($s, "MAIL FROM:<$from>", '250');
            self::cmd($s, "RCPT TO:<$to>", '25');
            self::cmd($s, 'DATA', '354');
            $text = str_replace("\n", "\r\n", str_replace("\r", '', $body));
            $text = preg_replace('/^\./m', '..', $text);
            self::cmd($s, "From: <$from>\r\nTo: <$to>\r\nSubject: $subject\r\nDate: " . gmdate('r')
                . "\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n$text\r\n.", '250');
            self::cmd($s, 'QUIT', '221');
            fclose($s);
            return true;
        } catch (Throwable $e) {
            error_log('Mail: ' . $e->getMessage());
            return false;
        }
    }

    private static function cmd($s, ?string $line, string $expect): void
    {
        if ($line !== null) {
            fwrite($s, "$line\r\n");
        }
        do {
            $reply = fgets($s, 1024);
            if ($reply === false) {
                throw new RuntimeException('SMTP connection lost');
            }
        } while (isset($reply[3]) && $reply[3] === '-');
        if (!str_starts_with($reply, $expect)) {
            throw new RuntimeException('SMTP error: ' . trim($reply));
        }
    }
}
