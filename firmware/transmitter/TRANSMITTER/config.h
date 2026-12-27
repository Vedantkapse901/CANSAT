// Transmitter settings. Contains no secrets.
#pragma once

#define TX_ID 1  // register this device in the admin panel as TX-0001 (TX-%04u)
#define FW_MAJOR 1
#define FW_MINOR 0
#define FW_PATCH 0

// Sensor: 0 = BMP280 (default), 1 = BME280 (temperature and pressure only; protocol v1 has no humidity)
#define USE_BME280 0
#define SEA_LEVEL_HPA 1013.25f  // set to the local QNH for accurate barometric altitude

#define TX_INTERVAL_MS 5000

// --- Pins (GO-Green CANSAT_V1 PCB) ---
#define PIN_SDA 21
#define PIN_SCL 22
#define PIN_GPS_RX 17  // connect the GPS TX line here
#define PIN_GPS_TX 16
#define PIN_LORA_SCK 18
#define PIN_LORA_MISO 19
#define PIN_LORA_MOSI 23
#define PIN_LORA_NSS 5
#define PIN_LORA_RST 14
#define PIN_LORA_DIO0 -1  // not routed on this PCB; the radio is polled
#define PIN_SD_CS 4       // SD card shares the SPI bus and is kept deselected

// --- Radio. Both boards must match. ---
// VERIFY: the frequency must suit your module (Ra-02 = 433 MHz) AND be legal where you operate.
#define LORA_FREQUENCY_HZ 433E6
#define LORA_SPREADING 7
#define LORA_BANDWIDTH 125E3
#define LORA_CODING_RATE 5
#define LORA_SYNC_WORD 0x12
#define LORA_TX_POWER_DBM 17
