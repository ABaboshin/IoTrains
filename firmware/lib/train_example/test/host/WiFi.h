#pragma once
#define WIFI_STA 1
#define WL_CONNECTED 3
class WiFiClient {};
struct FakeWiFi
{
  int connection = WL_CONNECTED;
  void mode(int) {}
  void begin(const char *, const char *) {}
  int status() const { return connection; }
};
extern FakeWiFi WiFi;
