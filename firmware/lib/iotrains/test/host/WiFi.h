#pragma once
#include "Arduino.h"
constexpr int WIFI_STA = 1;
constexpr int WL_CONNECTED = 3;
struct WiFiClient {};
struct FakeWiFi {
  int connection = 0;
  void mode(int) {}
  void begin(const char *, const char *) {}
  int status() const { return connection; }
};
extern FakeWiFi WiFi;
