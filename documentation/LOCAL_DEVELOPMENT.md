# Local Development

## Needs
PHP 8.2+ with `pdo_mysql`, MySQL or MariaDB, Node 20+, Flutter 3.41+, Arduino IDE/CLI with the
esp32 core 3.x.

## API and tests
The test runner creates (and **drops**) a database called `tcc_test`.
```
export TCC_TEST_DB_PORT=3306 TCC_TEST_DB_USER=root TCC_TEST_DB_PASS=...
export MYSQL_BIN="C:/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe"
node tests/api/run.mjs            # run the API tests
node tests/api/run.mjs --serve    # or keep an API server on :8088
```

## Website
```
cd web && npm ci && npm run dev   # http://localhost:5173, proxies /api to :8088
```
Sign in with `admin@example.test` and the password set in `tests/api/run.mjs` (local only).

## Demo data (clearly marked SIMULATED)
```
TCC_ADMIN_PASSWORD=<admin password> node tests/simulator/demo.mjs --email admin@example.test --scenario gps-movement
```
Scenarios: normal, temperature, pressure, movement, gps-movement, gps-lost, sensor-failure,
packet-loss, weak-signal, receiver-offline, delayed, duplicate, invalid.
Turn demo mode off in Admin > System to disable it completely.

## Mobile
```
cd mobile && flutter pub get && flutter test
flutter run --dart-define=API_URL=http://10.0.2.2:8088/api/v1   # Android emulator, debug only
```
A physical phone needs the server on your LAN address. Plain HTTP works in debug builds only.

- APK: `flutter build apk --release --dart-define=API_URL=https://…/api/v1`
- App Bundle: `flutter build appbundle --release --dart-define=API_URL=https://…/api/v1`
- Release signing: the generated project signs with the **debug key**. Before publishing, create a
  keystore and configure `signingConfigs` in `android/app/build.gradle.kts`
  (https://docs.flutter.dev/deployment/android). Keep the keystore out of Git.
- iOS: needs macOS with Xcode and an Apple developer signing identity. Open `ios/Runner.xcworkspace`,
  set the team and bundle ID, then `flutter build ipa`. Not built or tested.

Windows notes: if Gradle reports "Unable to establish loopback connection", set
`JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=<a short writable folder without spaces if possible>`.

## Firmware
Libraries: LoRa 0.8.0, Adafruit BMP280 3.0.0, Adafruit BME280 2.3.0 (only for BME mode),
TinyGPSPlus 1.0.3, ArduinoJson 7.4.2.
Board: *DOIT ESP32 DEVKIT V1*. Serial Monitor 115200.

1. Check `LORA_FREQUENCY_HZ` in **both** `config.h` files against your module and local rules.
2. Upload `firmware/transmitter/TRANSMITTER`. Keep it still for 2 s at power-on (gyro calibration).
3. Copy `secrets.example.h` to `secrets.h`, then upload `firmware/receiver/RECEIVER`.

```
arduino-cli compile --fqbn esp32:esp32:esp32doit-devkit-v1 firmware/receiver/RECEIVER
arduino-cli upload -p COM5 --fqbn esp32:esp32:esp32doit-devkit-v1 firmware/receiver/RECEIVER
```
The receiver uses 86 % of the default program space (88 % with the local page). Choose the
"Minimal SPIFFS" partition scheme if you extend it.

To test the receiver against a PC on your LAN, define `ALLOW_PLAIN_HTTP` in `secrets.h` and start
PHP with `php -S 0.0.0.0:8088 backend/public/index.php` using a config with `require_https` false.
Do this only on a trusted network.
