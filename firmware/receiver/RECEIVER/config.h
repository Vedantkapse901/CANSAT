// Receiver settings (no secrets here; see secrets.example.h).
#pragma once

#define FW_VERSION "1.0.0"

// --- Pins (same PCB as the transmitter) ---
#define PIN_LORA_SCK 18
#define PIN_LORA_MISO 19
#define PIN_LORA_MOSI 23
#define PIN_LORA_NSS 5
#define PIN_LORA_RST 14
#define PIN_LORA_DIO0 -1  // the radio is polled
#define PIN_SD_CS 4

// --- Radio. Must match the transmitter. ---
#define LORA_FREQUENCY_HZ 433E6
#define LORA_SPREADING 7
#define LORA_BANDWIDTH 125E3
#define LORA_CODING_RATE 5
#define LORA_SYNC_WORD 0x12

#define QUEUE_LENGTH 200       // ~16 minutes of one transmitter at 5 s
#define BATCH_SIZE 10
#define HEARTBEAT_MS 10000
#define MAX_BACKOFF_MS 60000
