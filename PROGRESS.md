# Progress

## Assumptions
- No existing Arduino sketches were supplied; firmware is written from the specification's GPIO
  table and checked against the PCB schematic.
- LoRa radio is an Ai-Thinker Ra-02 style SX1278 (inferred from the footprint). 433 MHz is the
  default and must be confirmed against the module and local rules.
- Both boards use the same PCB.

## Findings from the PCB design (GO-Green CANSAT_V1)
| Net | Schematic | Effect |
|---|---|---|
| I2C | SDA 21, SCL 22; MPU6050 AD0 and BMx280 SDO to GND | 0x68 and 0x76 |
| LoRa | NSS 5, MOSI 23, MISO 19, SCK 18, RESET 14 | matches specification |
| LoRa DIO0 | not connected | firmware polls the radio |
| GPS | header labelled "GSM": 3V3, IO16, IO17, GND | GPS TX goes to IO17 |
| SD card | CS 4 on the LoRa SPI bus | held high |
| Unused | DHT-11 (27), INA219, LDR (35), buzzer (15), LED (2), OLED, servos | possible extension; SERVO2 on input-only IO34 cannot work |

## Status
| Phase | State |
|---|---|
| 1 Architecture and database | done |
| 2 PHP API | done, tested |
| 3 Simulator and API tests | done |
| 4 Website and admin | done, spot-checked in a browser |
| 5 Flutter app | done, builds; not run on a device |
| 6 Firmware | done, compiles; not run on hardware |
| 7 Integration | simulated only |
| 8 Security and performance | checklist and local timings |
| 9 cPanel package | done; not deployed |

## Remaining / blockers
- Hardware test (needs both boards). Frequency confirmation. Production domain and hosting.
- Release signing key for Android; macOS and Apple account for iOS.

## Differences from the specification
- LoRa traffic is not encrypted or authenticated (see the security checklist).
- Background push notifications are not implemented; alerts are in-app and optional email.
- The mobile app offers IST, UTC or phone time, not every timezone.
- Mobile history shows one sensor at a time; multi-series comparison and export are on the website.
- Mobile history "statistics" summarise the plotted (averaged) points.
- Sea-level reference pressure is set in the transmitter's `config.h`, not from the website.
- Humidity is not transmitted, including in BME280 mode.
- Long-range historical aggregation is computed at query time; no rollup tables.
- Administrators cannot upload a logo file; they set an https image URL.
