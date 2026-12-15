// main.cpp - titik masuk firmware USB AI Remote.
// STATUS: Langkah 3.3 (wifi_manager + hid_controller + api_server).
#include <Arduino.h>
#include "config.h"
#include "device_settings.h"
#include "wifi_manager.h"
#include "hid_controller.h"
#include "api_server.h"

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("[USB-AI-REMOTE] boot");

  settingsBegin();
  const bool wifiOk = wifiBegin();
  Serial.printf("[main] wifi ok=%d mode=%s ip=%s\n", wifiOk ? 1 : 0, wifiModeName(),
                wifiIp().c_str());

  const bool hidOk = hidBegin();
  Serial.printf("[main] hid ready=%d\n", hidOk ? 1 : 0);

  const bool apiOk = apiBegin();
  Serial.printf("[main] api ready=%d\n", apiOk ? 1 : 0);
}

void loop() {
  wifiLoop();  // retry STA berkala saat AP fallback + mDNS
  delay(50);
}
