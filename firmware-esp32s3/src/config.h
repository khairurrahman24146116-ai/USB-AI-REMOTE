// config.h - konstanta konfigurasi non-rahasia.
// Secret (token API, SSID/password Wi-Fi) TIDAK ditulis di sini.
// Nilai rahasia dibaca dari src/secrets.h (di-.gitignore); lihat src/secrets.example.h.
#pragma once

#define API_PORT           80
#define API_PATH_STATUS    "/api/status"
#define API_PATH_EXECUTE   "/api/execute"
#define API_PATH_SETUP     "/api/setup"
#define API_PATH_SETUP_PAGE "/setup"
#define MAX_BODY_BYTES     2048
#define MAX_TYPE_CHARS     256

// Koneksi STA: batas waktu sebelum jatuh ke AP fallback.
#define WIFI_CONNECT_TIMEOUT_MS 15000

// Saat AP fallback aktif, coba ulang STA setiap interval ini (ms).
#define WIFI_RETRY_INTERVAL_MS 30000

// mDNS tambahan (bukan satu-satunya cara akses): http://usb-ai-remote.local
#define MDNS_HOSTNAME "usb-ai-remote"

// AP fallback memakai WIFI_AP_SSID/WIFI_AP_PASS dari secrets.h.
// WIFI_AP_PASS wajib >= 8 karakter; jika tidak, AP tidak dinyalakan.
#define WIFI_AP_MIN_PASS_LEN 8

// Endpoint untuk memaksa mode AP/provisioning lewat UI (Bearer token).
#define API_PATH_WIFI_RESET "/api/wifi/reset"

// CORS untuk UI saat dibuka dari asal lain (pengujian). 1 = aktif.
#define ENABLE_CORS 1

// Eksekusi HID lewat task + antrean; handler HTTP menunggu hasil maksimal ini.
#define HID_EXEC_TIMEOUT_MS 4000
#define HID_QUEUE_LEN       4
#define HID_TASK_STACK      8192
#define HID_TASK_PRIORITY   2

#if __has_include("secrets.h")
#include "secrets.h"   // mendefinisikan API_TOKEN, WIFI_SSID, WIFI_PASS, WIFI_AP_PASS
#endif

// Fallback build-safe: secret kosong bukan kredensial dan tidak membuka akses.
#ifndef API_TOKEN
#define API_TOKEN ""
#endif
#ifndef WIFI_SSID
#define WIFI_SSID ""
#endif
#ifndef WIFI_PASS
#define WIFI_PASS ""
#endif
#ifndef WIFI_AP_PASS
#define WIFI_AP_PASS ""
#endif
#ifndef WIFI_AP_SSID
#define WIFI_AP_SSID "USB-AI-REMOTE"
#endif
