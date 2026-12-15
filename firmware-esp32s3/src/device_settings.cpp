#include "device_settings.h"
#include "config.h"

#include <Preferences.h>
#include <esp_system.h>

namespace {

Preferences s_prefs;
bool s_ready = false;
bool s_available = false;
String s_ssid;
String s_pass;
String s_token;

void loadSettings() {
  if (s_ready) return;
  s_ready = true;

  s_available = s_prefs.begin("usbai", false);
  if (s_available) {
    s_ssid = s_prefs.getString("wifi_ssid", "");
    s_pass = s_prefs.getString("wifi_pass", "");
    s_token = s_prefs.getString("api_token", "");
  }

#ifndef USB_AI_PORTABLE
  if (s_ssid.length() == 0) s_ssid = WIFI_SSID;
  if (s_pass.length() == 0) s_pass = WIFI_PASS;
  if (s_token.length() == 0) s_token = API_TOKEN;
#endif
}

}  // namespace

void settingsBegin() { loadSettings(); }

String settingsWifiSsid() {
  loadSettings();
  return s_ssid;
}

String settingsWifiPass() {
  loadSettings();
  return s_pass;
}

String settingsApiToken() {
  loadSettings();
  return s_token;
}

bool settingsSaveWifi(const String& ssid, const String& pass) {
  loadSettings();
  if (!s_available) return false;
  if (ssid.length() == 0 || ssid.length() > 32) return false;
  if (pass.length() < 8 || pass.length() > 63) return false;

  if (s_prefs.putString("wifi_ssid", ssid) == 0) return false;
  if (s_prefs.putString("wifi_pass", pass) == 0) return false;

  s_ssid = ssid;
  s_pass = pass;
  return true;
}

bool settingsSaveApiToken(const String& token) {
  loadSettings();
  if (!s_available) return false;
  if (token.length() < 8 || token.length() > 64) return false;
  if (s_prefs.putString("api_token", token) == 0) return false;

  s_token = token;
  return true;
}

String settingsGenerateApiToken() {
  static const char kHex[] = "0123456789abcdef";
  char buf[33];
  uint32_t value = esp_random();
  for (size_t i = 0; i < 32; ++i) {
    if ((i % 8) == 0) value = esp_random();
    buf[i] = kHex[(value >> ((i % 8) * 4)) & 0x0F];
  }
  buf[32] = '\0';

  String token(buf);
  if (!settingsSaveApiToken(token)) return String();
  return token;
}

bool settingsSetForceAp() {
  loadSettings();
  if (!s_available) return false;
  return s_prefs.putBool("force_ap", true) > 0;
}

bool settingsTakeForceAp() {
  loadSettings();
  if (!s_available) return false;
  const bool force = s_prefs.getBool("force_ap", false);
  if (force) s_prefs.remove("force_ap");
  return force;
}
