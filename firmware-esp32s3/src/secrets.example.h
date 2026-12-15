// secrets.example.h - SALIN menjadi src/secrets.h lalu isi nilai asli.
// src/secrets.h sudah di-.gitignore; JANGAN commit nilai asli.
// Nilai di bawah hanya placeholder, bukan kredensial.
//
// WAJIB memakai #define (bukan const char*) agar fallback di config.h bekerja.
#pragma once

// Token Bearer untuk /api/execute. Kosong = API selalu menolak (401).
#define API_TOKEN "GANTI_DENGAN_TOKEN_ACAK_32_KARAKTER"

// Wi-Fi STA: hotspot HP 2,4 GHz.
#define WIFI_SSID "GANTI_SSID_HOTSPOT"
#define WIFI_PASS "GANTI_PASSWORD_WIFI"

// AP fallback. Wajib >= 8 karakter, jika tidak AP tidak dinyalakan.
#define WIFI_AP_PASS "GANTI_PASSWORD_AP_MIN8"

// Opsional: nama AP fallback (default "USB-AI-REMOTE").
// #define WIFI_AP_SSID "USB-AI-REMOTE"
