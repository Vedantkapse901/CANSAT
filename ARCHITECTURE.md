# Architecture — Telemetry Control Center

The product name is configurable: `system_settings.app_name` (web, mobile and exports read it).

```
 BMP280 ─┐
 MPU6050 ┼─> ESP32 TX ──LoRa (128-byte binary)──> ESP32 RX ──HTTPS JSON──> PHP API ──> MySQL/MariaDB
 NEO-6M ─┘                                         │  (bounded queue)          ▲
                                                   └─ optional local AP page   │ polling (5 s)
                                                                       React web + Flutter app
```

## Principles
- **cPanel only.** Plain PHP 8.2+, PDO, no Composer packages, no daemons. Required extensions:
  `pdo_mysql`, `json`. `openssl` is needed only for SMTP over TLS.
- **Polling, not sockets.**
- **Null means unknown.** No zero substitution anywhere in the pipeline.
- **UTC in storage**, timezone applied in clients.

## Device model
A *device* is either a `transmitter` (the thing being monitored) or a `receiver` (the gateway).
A transmitter points to its receiver. API keys belong to receivers, and a key may only upload data
for transmitters assigned to that receiver. Users are granted access to transmitters.

## Backend layout
```
backend/public/index.php   front controller (only web-reachable PHP)
backend/src/               application classes
backend/bin/               CLI: create-admin, cron
backend/config/            config.php (not in Git, outside public_html in production)
```

## Authentication
| Client | Mechanism |
|---|---|
| Browser | PHP session cookie (HttpOnly, SameSite=Lax, Secure on HTTPS) + `X-CSRF-Token` |
| Mobile | `Authorization: Bearer` access token (1 h) + rotating refresh token (30 d), stored hashed |
| Receiver | `X-Device-Key`, stored as SHA-256 |

## Receiver concurrency
The Arduino loop (core 1) only services LoRa. A FreeRTOS task (core 0) owns Wi-Fi, NTP, HTTPS and
the optional local page. They share one bounded queue. When it is full the oldest record is
discarded and counted in `queue_dropped`. The queue is in RAM and is lost on power-off.

## Demo mode
Simulated data belongs to devices flagged `is_demo`. It is labelled in every client, rejected when
the `demo_mode` setting is off, and can be purged from the admin panel.
