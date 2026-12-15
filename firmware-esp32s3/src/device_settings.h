#pragma once
#include <Arduino.h>

void settingsBegin();

String settingsWifiSsid();
String settingsWifiPass();
String settingsApiToken();

bool settingsSaveWifi(const String& ssid, const String& pass);
bool settingsSaveApiToken(const String& token);
String settingsGenerateApiToken();
bool settingsSetForceAp();
bool settingsTakeForceAp();
