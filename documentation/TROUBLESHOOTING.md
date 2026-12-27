# Troubleshooting

| Symptom | Check |
|---|---|
| "Server is not configured" | `tcc_app/config/config.php` exists; `api/app-path.php` points to `tcc_app` |
| API returns HTML or 404 | `.htaccess` uploaded in `api/`; mod_rewrite enabled |
| "HTTPS is required" behind a proxy | set `trust_proxy` true |
| 500 errors | cPanel > Errors, or the PHP error log; temporarily set `debug` true |
| Login works then immediately expires | `session_dir` writable; cookie blocked because the site is not HTTPS |
| Mobile gets 401 on every call | `Authorization` header stripped; see the deployment guide |
| Receiver "Upload failed (-1)" | DNS/TLS: URL, certificate chain, Wi-Fi with internet, clock synced (NTP, UDP 123) |
| Receiver HTTP 401 | wrong or revoked key, or receiver disabled |
| "transmitter is not registered to this receiver" | register `TX-000N` and assign it to the receiver |
| HTTP 403 `demo_disabled` | the key belongs to a demo receiver |
| No LoRa packets | same frequency/SF/BW/sync word on both; antennas; NSS 5, RST 14 wiring |
| "LoRa radio not responding" | 3V3 supply, SPI wiring |
| GPS "NO DATA" | module TX to IO17, 9600 baud, power |
| GPS "no fix" | needs open sky |
| Gyro never calibrates | keep the board completely still for 2 s |
| Alerts never clear when everything is off | cron job not running |
| Map blank | tile provider blocked or its usage policy exceeded; change the tile URL in Admin > System |

OpenStreetMap's public tiles are for light use only and require attribution. For heavy or
commercial use configure another provider.
