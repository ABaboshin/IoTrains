#pragma once
#include <functional>
#include <string>
#include <vector>
#include "Arduino.h"
#include "WiFi.h"

class PubSubClient
{
public:
  using Callback = std::function<void(char *, byte *, unsigned int)>;
  struct Message { std::string topic, payload; bool retained; };
  inline static PubSubClient *instance = nullptr;
  std::vector<Message> messages;
  Callback callback;
  bool online = false;
  std::string willTopic;
  std::string willMessage;
  bool willRetained = false;
  explicit PubSubClient(WiFiClient &) { instance = this; }
  void setServer(const char *, int) {}
  bool setBufferSize(uint16_t) { return true; }
  void setCallback(Callback value) { callback = value; }
  bool connected() const { return online; }
  bool connect(const char *, const char *, const char *) { online = true; return true; }
  bool connect(const char *, const char *, const char *, const char *topic, uint8_t, bool retained, const char *message)
  { willTopic = topic; willMessage = message; willRetained = retained; online = true; return true; }
  int state() const { return 0; }
  bool subscribe(const char *) { return true; }
  void disconnect() { online = false; }
  bool publish(const char *topic, const char *payload, bool retained = false)
  {
    messages.push_back({topic, payload, retained});
    return true;
  }
  bool publish(const char *topic, const uint8_t *payload, unsigned int length, bool retained = false)
  {
    messages.push_back({topic, std::string(reinterpret_cast<const char *>(payload), length), retained});
    return true;
  }
  bool loop() { return online; }
  void send(const char *topic, const char *payload)
  {
    send(topic, std::string(payload));
  }
  void send(const char *topic, std::string p)
  {
    std::string t(topic);
    callback(&t[0], reinterpret_cast<byte *>(&p[0]), static_cast<unsigned int>(p.size()));
  }
};
