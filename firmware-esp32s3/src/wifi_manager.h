// wifi_manager.h - koneksi Wi-Fi (STA dengan AP fallback).
#pragma once
#include <Arduino.h>

// Mode koneksi aktif. Nama sengaja tidak memakai WIFI_MODE_* (bentrok dengan core).
enum LinkMode : uint8_t {
  LINK_NONE = 0,
  LINK_STA,
  LINK_AP
};

// Mulai Wi-Fi: coba STA ke WIFI_SSID/WIFI_PASS selama WIFI_CONNECT_TIMEOUT_MS.
// Jika gagal dan WIFI_AP_PASS valid (>= 8 char), nyalakan AP fallback.
// true jika STA terhubung atau AP aktif.
bool wifiBegin();

// Panggil dari loop(): retry STA berkala saat AP fallback aktif + mDNS.
void wifiLoop();

// Alamat IP saat ini sebagai string ("0.0.0.0" jika belum terhubung).
String wifiIp();

// Mode saat ini.
LinkMode wifiMode();

// AP fallback sedang aktif (bisa true bersamaan dengan STA terhubung).
bool wifiApActive();

// Nama mode untuk log/status: "NONE", "STA", "AP".
const char* wifiModeName();
