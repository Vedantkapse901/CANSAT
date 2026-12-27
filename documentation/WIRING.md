# Wiring and GPIO (GO-Green CANSAT_V1 PCB)

Verified against the supplied schematic. Not yet verified on powered hardware.

| Signal | GPIO | PCB connector | Boards |
|---|---|---|---|
| I2C SDA | 21 | MPU6050 pin 4, BME280 pin 4, SENSOR_IO 4 | TX |
| I2C SCL | 22 | MPU6050 pin 3, BME280 pin 3, SENSOR_IO 3 | TX |
| GPS TX -> ESP32 RX | 17 | "GSM" header pin 3 | TX |
| GPS RX <- ESP32 TX | 16 | "GSM" header pin 2 | TX |
| LoRa SCK | 18 | LORA-R 5 | both |
| LoRa MISO | 19 | LORA-R 4 | both |
| LoRa MOSI | 23 | LORA-R 3 | both |
| LoRa NSS | 5 | LORA-R 2 | both |
| LoRa RESET | 14 | LORA-L 4 | both |
| LoRa DIO0 | not routed | (spec said 26) | not needed |
| SD card CS | 4 | SDCARD 1 | held high |

"GSM" header: pin 1 = 3V3, pin 2 = IO16, pin 3 = IO17, pin 4 = GND. Powering a NEO-6M module from
3V3 is fine for most breakout boards; check yours.

I2C addresses: MPU6050 0x68 (AD0 to GND), BMP280 0x76 (SDO to GND; 0x77 also probed).

**Never power the LoRa module without its antenna.** It can damage the transmitter stage.

PCB observation: SERVO2 is on IO34, which is input-only on the ESP32, so it cannot drive a servo.
Servos are not used by this firmware.
