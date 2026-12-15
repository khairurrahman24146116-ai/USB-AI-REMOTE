// wifi_manager.cpp - STA ke hotspot, fallback ke AP dengan password wajib,
// retry STA berkala saat AP fallback, dan mDNS tambahan.
// STATUS: Langkah 3.3. Dikompilasi, belum diuji di board.
#include "wifi_manager.h"
#include "config.h"
#include "device_settings.h"
#include <WiFi.h>
#include <ESPmDNS.h>

#ifndef WIFI_CONNECT_TIMEOUT_MS
#define WIFI_CONNECT_TIMEOUT_MS 15000
#endif
#ifndef WIFI_RETRY_INTERVAL_MS
#define WIFI_RETRY_INTERVAL_MS 30000
#endif
#ifndef WIFI_AP_MIN_PASS_LEN
#define WIFI_AP_MIN_PASS_LEN 8
#endif
#ifndef MDNS_HOSTNAME
#define MDNS_HOSTNAME "usb-ai-remote"
#endif
#ifndef API_PORT
#define API_PORT 80
#endif

static bool s_apActive = false;
static bool s_mdnsStarted = false;
static bool s_lastStaUp = false;
static bool s_forceAp = false;
static unsigned long s_lastStaAttempt = 0;
static unsigned long s_lastMdnsAttempt = 0;

static bool validApPassword() {
  size_t len = strlen(WIFI_AP_PASS);
  return len >= WIFI_AP_MIN_PASS_LEN;
}

static bool startSta() {
  const String ssid = settingsWifiSsid();
  const String pass = settingsWifiPass();
  if (ssid.length() == 0) {
    Serial.println("[wifi] WIFI_SSID kosong; STA dilewati");
    return false;
  }

  Serial.printf("[wifi] STA ke \"%s\" (timeout %u ms)\n", ssid.c_str(),
                (unsigned)WIFI_CONNECT_TIMEOUT_MS);

  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(ssid.c_str(), pass.c_str());

  const unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < WIFI_CONNECT_TIMEOUT_MS) {
    delay(250);
    Serial.print('.');
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[wifi] STA terhubung, IP %s\n", WiFi.localIP().toString().c_str());
    return true;
  }

  Serial.printf("[wifi] STA gagal, status=%d\n", (int)WiFi.status());
  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);
  delay(100);
  return false;
}

static bool startAp() {
  if (!validApPassword()) {
    Serial.printf(
        "[wifi] PERINGATAN: WIFI_AP_PASS kosong atau < %d karakter; AP TIDAK dinyalakan\n",
        WIFI_AP_MIN_PASS_LEN);
    return false;
  }

  // AP_STA menjaga antarmuka STA tetap hidup agar retry berkala bisa berjalan
  // tanpa mematikan AP yang sedang dipakai klien.
  WiFi.mode(WIFI_AP_STA);
  bool ok = WiFi.softAP(WIFI_AP_SSID, WIFI_AP_PASS);
  if (!ok) {
    Serial.println("[wifi] PERINGATAN: softAP gagal dinyalakan");
    WiFi.mode(WIFI_OFF);
    return false;
  }

  s_apActive = true;
  s_lastStaAttempt = millis();
  Serial.printf("[wifi] AP aktif: SSID \"%s\", IP %s (mode AP+STA)\n", WIFI_AP_SSID,
                WiFi.softAPIP().toString().c_str());
  return true;
}

bool wifiBegin() {
  s_apActive = false;
  s_mdnsStarted = false;
  s_lastStaUp = false;
  s_lastStaAttempt = 0;
  s_lastMdnsAttempt = 0;
  s_forceAp = false;

  settingsBegin();
  WiFi.persistent(false);

  s_forceAp = settingsTakeForceAp();
  if (s_forceAp) {
    Serial.println("[wifi] mode AP provisioning dipaksa");
  } else if (startSta()) {
    return true;
  }

  if (startAp()) {
    return true;
  }

  Serial.println("[wifi] Tidak ada koneksi: STA gagal dan AP tidak tersedia");
  return false;
}

void wifiLoop() {
  const bool staUp = (WiFi.status() == WL_CONNECTED);

  if (staUp && !s_lastStaUp) {
    Serial.printf("[wifi] STA terhubung, IP %s\n", WiFi.localIP().toString().c_str());
  } else if (!staUp && s_lastStaUp) {
    Serial.println("[wifi] STA terputus");
  }
  s_lastStaUp = staUp;

  // Retry STA berkala selama AP fallback aktif. AP tetap menyala.
  const String ssid = settingsWifiSsid();
  if (!s_forceAp && s_apActive && !staUp && ssid.length() > 0 &&
      millis() - s_lastStaAttempt >= WIFI_RETRY_INTERVAL_MS) {
    s_lastStaAttempt = millis();
    Serial.printf("[wifi] retry STA ke \"%s\"\n", ssid.c_str());
    WiFi.begin(ssid.c_str(), settingsWifiPass().c_str());
  }

  // mDNS sebagai opsi tambahan; dicoba ulang berkala bila gagal.
  if (!s_mdnsStarted && (staUp || s_apActive)) {
    if (s_lastMdnsAttempt == 0 || millis() - s_lastMdnsAttempt >= WIFI_RETRY_INTERVAL_MS) {
      s_lastMdnsAttempt = millis();
      if (MDNS.begin(MDNS_HOSTNAME)) {
        MDNS.addService("http", "tcp", API_PORT);
        s_mdnsStarted = true;
        Serial.printf("[wifi] mDNS aktif: http://%s.local\n", MDNS_HOSTNAME);
      } else {
        Serial.println("[wifi] mDNS gagal dimulai");
      }
    }
  }
}

String wifiIp() {
  if (WiFi.status() == WL_CONNECTED) {
    return WiFi.localIP().toString();
  }
  if (s_apActive) {
    return WiFi.softAPIP().toString();
  }
  return String("0.0.0.0");
}

LinkMode wifiMode() {
  if (WiFi.status() == WL_CONNECTED) {
    return LINK_STA;
  }
  if (s_apActive) {
    return LINK_AP;
  }
  return LINK_NONE;
}

bool wifiApActive() { return s_apActive; }

const char* wifiModeName() {
  switch (wifiMode()) {
    case LINK_STA: return "STA";
    case LINK_AP:  return "AP";
    default:       return "NONE";
  }
}
