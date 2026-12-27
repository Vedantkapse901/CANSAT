# Telemetry Control Center (CANSAT)

ESP32 + LoRa telemetry: transmitter and receiver firmware, PHP/MySQL API for cPanel shared hosting,
React website with admin panel, and a Flutter app.

| Folder | Contents |
|---|---|
| `firmware/` | `TRANSMITTER.ino`, `RECEIVER.ino`, shared packet definition, `secrets.example.h` |
| `backend/` | PHP REST API (no Composer packages) |
| `database/` | `schema.sql`, migrations |
| `web/` | React + TypeScript website |
| `mobile/` | Flutter app (Android, iOS project) |
| `deployment/` | cPanel guide and package script |
| `documentation/` | wiring, local development, testing, security, troubleshooting, backups, OpenAPI, Postman |
| `tests/` | API tests, simulator, firmware consistency checks |

Start here: [local development](documentation/LOCAL_DEVELOPMENT.md) ·
[cPanel deployment](deployment/CPANEL_GUIDE.md) · [wiring](documentation/WIRING.md) ·
[test report](documentation/TEST_REPORT.md) · [progress and limits](PROGRESS.md)

Design: [architecture](ARCHITECTURE.md), [telemetry schema](TELEMETRY_SCHEMA.md),
[database](DATABASE_DESIGN.md), [API](API_CONTRACT.md).
