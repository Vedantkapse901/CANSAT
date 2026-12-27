# API Contract (`/api/v1`)

OpenAPI: [documentation/openapi.yaml](documentation/openapi.yaml). Payloads: [TELEMETRY_SCHEMA.md](TELEMETRY_SCHEMA.md).

## Envelope
```json
{ "ok": true, "data": {}, "meta": {} }
{ "ok": false, "error": { "code": "validation_failed", "message": "…", "details": {} } }
```

| HTTP | code |
|---|---|
| 400 | bad_request |
| 401 | unauthenticated, invalid_device_key, totp_required |
| 403 | forbidden, csrf_failed, demo_disabled, https_required |
| 404 | not_found |
| 409 | conflict |
| 413 | payload_too_large |
| 422 | validation_failed |
| 429 | rate_limited |
| 500 | server_error |

Request bodies are JSON, maximum 64 KiB. Times are ISO-8601 UTC.

## Device (X-Device-Key)
| Method | Path | Notes |
|---|---|---|
| POST | /telemetry/ingest | `{receiver, record}` |
| POST | /telemetry/batch | `{receiver, records[≤20]}` → `{accepted, duplicate, rejected:[{index,reason}]}` |

A rejected record is counted and reported; the request still returns 200 so the receiver does not
retry it forever.

## Auth
| Method | Path | Notes |
|---|---|---|
| GET | /auth/csrf | starts the browser session, returns token |
| POST | /auth/login | `{email, password, totp?, remember?, client?: "web"\|"mobile"}` |
| POST | /auth/refresh | `{refresh_token}` (mobile) |
| POST | /auth/logout | |
| GET | /auth/me | user + preferences + app settings |
| PUT | /auth/profile | name, preferences |
| POST | /auth/password | `{current_password, new_password}` |
| POST | /auth/forgot, /auth/reset | email reset link |
| POST | /auth/totp/setup, /auth/totp/enable, /auth/totp/disable | admins |

## Data (session or bearer; limited to assigned transmitters unless admin)
| Method | Path | Query |
|---|---|---|
| GET | /health | public |
| GET | /devices, /devices/{id} | |
| GET | /devices/{id}/status | |
| GET | /devices/{id}/diagnostics | range or from,to |
| GET | /devices/{id}/gps/history | range or from,to |
| GET | /telemetry/latest | device_id |
| GET | /telemetry/history | device_id, range or from,to, fields, points (≤1000) |
| GET | /telemetry/statistics | device_id, range or from,to |
| GET | /alerts | device_id, status=open\|all, page |
| POST | /alerts/{id}/acknowledge | |
| GET | /export/csv, /export/excel, /export/pdf | device_id, range or from,to |

`range` is one of `15m, 1h, 24h, 7d, 30d`.

## Admin (role admin)
| Method | Path |
|---|---|
| GET, POST | /admin/users |
| PUT, DELETE | /admin/users/{id} |
| GET, POST | /admin/devices |
| PUT, DELETE | /admin/devices/{id} |
| GET, POST | /admin/devices/{id}/keys (plaintext key returned once) |
| DELETE | /admin/keys/{id} |
| GET, POST | /admin/alert-rules |
| PUT, DELETE | /admin/alert-rules/{id} |
| GET, PUT | /admin/settings |
| GET | /admin/stats, /admin/audit |
| POST | /admin/demo/purge |

Destructive calls require `{"confirm": true}`.
