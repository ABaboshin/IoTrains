#pragma once
#include "WiFiClientSecure.h"
#include <string>
#define HTTP_CODE_OK 200
#define HTTPC_DISABLE_FOLLOW_REDIRECTS 0
extern const uint8_t *validAudio;
extern size_t validAudioSize;
struct FakeString { size_t length() const { return 0; } };
class HTTPClient {
  WiFiClient *client = nullptr;
  bool valid = false;
  bool slow = false;
public:
  void setConnectTimeout(int) {}
  void setTimeout(int) {}
  void setFollowRedirects(int) {}
  bool begin(WiFiClient &value, const char *url) {
    client = &value;
    valid = std::strstr(url, "/valid") != nullptr || std::strstr(url, "/slow") != nullptr;
    slow = std::strstr(url, "/slow") != nullptr;
    return true;
  }
  void collectHeaders(const char **, size_t) {}
  int GET() {
    if (slow) delay(100);
    static const uint8_t invalid[] = "not an mp3";
    client->data = valid ? validAudio : invalid;
    client->length = valid ? validAudioSize : sizeof(invalid);
    return HTTP_CODE_OK;
  }
  FakeString header(const char *) { return {}; }
  int getSize() { return static_cast<int>(client->length); }
  WiFiClient *getStreamPtr() { return client; }
  bool connected() { return client && client->length; }
  void end() {}
};
