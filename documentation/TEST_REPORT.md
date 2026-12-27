# Test Report — 2026-12-27

Environment: Windows 11, PHP 8.5.5, MySQL 8.0.46 (throwaway instance), Node 24, Flutter 3.44,
Arduino ESP32 core 3.3.12.

## Executed
| Test | Result |
|---|---|
| `node tests/api/run.mjs` (auth, CSRF, device keys, validation, duplicates, delayed packets, sampling, nulls, sensor failure, restarts, alerts, offline via cron, retention, export, access control, token rotation, demo mode, rate limit) | 21/21 pass |
| `node --test tests/firmware.test.mjs` (header copies, 128-byte layout, JSON key agreement) | 3/3 pass |
| `php -l` on all PHP files | pass |
| Website `tsc --noEmit` and `vite build` | pass |
| Browser walk-through with simulated data: sign-in, dashboard, environment, motion 3D, GPS map, diagnostics, admin users | rendered with live values |
| Analytics at 375 px width | no horizontal overflow |
| `flutter analyze` | no errors or warnings; 9 info-level notes |
| `flutter test` | 4/4 pass |
| `flutter build apk --release` | built, 53 MB, signed with the debug key |
| Firmware compile, DOIT ESP32 DevKit V1 | transmitter 24 % flash; receiver 86 % |
| Variants: receiver with local AP, transmitter in BME280 mode | compile |
| cPanel package layout served by PHP's built-in server: SPA route, health, login, queries | pass |

Query times with 100,000 history rows and 100,000 GPS rows on this PC (shared hosting will be
slower): latest 35 ms, 24 h chart 43 ms, 30 d chart 253 ms, 30 d statistics 298 ms, 30 d GPS route
688 ms, 30 d CSV (7 MB) 4.8 s.

## Hardware, first session
- Board on COM6: original 4 MB flash backed up to `hardware_backup/original_COM6.bin` (not in Git).
  A listen-only probe found the LoRa radio responding, no I2C devices and no GPS data.
  Receiver firmware flashed; it boots and prints "LoRa listening". No packet received yet, and it
  was built without Wi-Fi. The original firmware was then restored from the backup, so the
  receiver firmware is no longer on this board.
- Transmitter (COM5, MAC d4:e9:f4:b2:bd:14): at first silent; it responded after moving to the
  other board's cable and socket. Original flash backed up to `hardware_backup/original_COM5.bin`.
  Transmitter firmware flashed: BMP280 found at 0x76 (about 26.5 C, 1012.9 hPa), MPU6050
  calibrated, LoRa ready, GPS sentences on IO17 with good checksums, no satellite fix yet.
- LoRa link, boards close together: receiver reflashed (without Wi-Fi). Over about 4.5 minutes it
  logged 54 packets received, 1 missed, 0 invalid, RSSI about -23 dBm, SNR about 10 dB.
  Range has not been tested.
- Seen once: the transmitter printed and sent nothing until it was restarted. It followed a port
  check with the flashing tool; the cause was not confirmed.

## Live deployment, 2026-12-28
- cPanel host, https://cansat.gskcoretech.com (PHP 8.3, Let's Encrypt): health check with database ok,
  HTTP redirects to HTTPS, administrator sign-in works.
- Full chain over a phone hotspot: transmitter to receiver by LoRa, receiver to server over HTTPS.
  In a one-minute watch, 12 of 12 packets arrived and uploads returned HTTP 200.
- Not yet done there: cron job, password reset email, mobile app.

## Remote restart, live, 2026-12-28
- "Restart both boards" pressed in the Android app: the transmitter accepted the signed radio command,
  restarted and recalibrated; the receiver then restarted, rejoined and uploaded (HTTP 200).
- The single-board buttons were not separately confirmed. The website button awaits upload of the
  latest build. A board that has frozen cannot act on the command.

## Not executed
- A GPS satellite fix, LoRa range and the SD card. See
  [END_TO_END_TEST.md](END_TO_END_TEST.md), part B.
- Real cPanel hosting: cron, and a check that `.htaccess` blocks what it should.
- SMTP email delivery.
- The mobile app on a device or emulator (it is analysed, unit-tested and built only).
- Android App Bundle build; anything on iOS (needs macOS).
- Light theme and most pages at phone width were not visually checked.
- No independent penetration test or concurrent-load test.
