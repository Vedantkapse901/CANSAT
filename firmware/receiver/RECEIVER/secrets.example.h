// Copy to secrets.h (ignored by Git) and fill in.
#pragma once

#define WIFI_SSID "your-wifi"       // leave "" to run with only the local access point
#define WIFI_PASSWORD "your-password"

// Full URL of the batch endpoint. Must be https:// in production.
#define API_URL "https://telemetry.example.com/api/v1/telemetry/batch"
#define DEVICE_API_KEY "tcc_paste_the_key_shown_once_in_the_admin_panel"
#define RECEIVER_ID "RX-0001"

// TLS: the ESP32's built-in root certificate bundle is used by default. To pin your own root CA,
// define SERVER_CA_PEM with its PEM text:
// #define SERVER_CA_PEM "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n"

// Development only: permits an http:// API_URL on a trusted LAN. Never enable for a live server.
// #define ALLOW_PLAIN_HTTP

// Optional local web page served by the receiver itself.
#define ENABLE_LOCAL_AP 0
#define AP_SSID "CanSat-Ground"
#define AP_PASSWORD "change-this-password"  // 8+ characters
