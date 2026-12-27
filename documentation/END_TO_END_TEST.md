# End-to-End Test Procedure

## A. Simulated (no hardware)
1. `node tests/api/run.mjs --serve`, `npm run dev` in `web/`.
2. Run `demo.mjs` with `--scenario gps-movement`.
3. Dashboard: values change every 5 s, a SIMULATED badge shows, the map marker moves.
4. `gps-lost`: "No fix", values show —, last known position stays on the map.
5. `sensor-failure`: BMP280 failed, temperature —, a critical alert appears.
6. `receiver-offline`: device turns Offline after 30 s.
7. `packet-loss`, `duplicate`, `invalid`: counters on Diagnostics increase.

## B. Real hardware (not yet performed)
| # | Step | Expected |
|---|---|---|
| 1 | Power transmitter, open Serial | sensor addresses found, "LoRa ready", a line every 5 s |
| 2 | Go outdoors | GPS "no fix" then "FIX" (cold start can take minutes) |
| 3 | Power receiver | decoded packet printed every 5 s with RSSI/SNR |
| 4 | Web dashboard | same temperature and pressure as Serial within 10 s |
| 5 | Tilt the board | 3D model follows; yaw drifts slowly |
| 6 | Turn off Wi-Fi for 2 min, then on | queue grows, then drains; history has no gap |
| 7 | Unplug transmitter 1 min | "LoRa link lost" alert |
| 8 | Reset transmitter | restart listed in Diagnostics |
| 9 | Disconnect BMP280 while powered off, boot | other data continues, BMP280 shown failed |
| 10 | 1 hour soak | no resets; reception percentage stable |
