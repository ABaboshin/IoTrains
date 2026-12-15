#pragma once
#include <string>
#include <vector>
#include "WiFi.h"
struct FakeMessage {
  std::string topic;
  std::string payload;
};
struct PubSubClient {
  static PubSubClient *instance;
  bool online = false;
  bool acceptConnection = true;
  bool acceptSubscription = true;
  std::vector<FakeMessage> messages;
  void (*callback)(char *, byte *, unsigned int) = nullptr;
  explicit PubSubClient(WiFiClient &) { instance = this; }
  bool setBufferSize(unsigned int) { return true; }
  void setServer(const char *, int) {}
  void setCallback(void (*fn)(char *, byte *, unsigned int)) { callback = fn; }
  bool connected() const { return online; }
  bool connect(const char *, const char *, const char *) { return online = acceptConnection; }
  bool connect(const char *, const char *, const char *, const char *, uint8_t, bool, const char *)
  { return online = acceptConnection; }
  bool subscribe(const char *) { return acceptSubscription; }
  void disconnect() { online = false; }
  bool publish(const char *topic, const char *payload, bool = false) {
    messages.push_back({topic, payload});
    return online;
  }
  int state() const { return -1; }
  void loop() {}
  void send(const std::string &topic, const std::string &payload) {
    std::string mutableTopic = topic;
    std::string mutablePayload = payload;
    callback(&mutableTopic[0], reinterpret_cast<byte *>(&mutablePayload[0]),
             static_cast<unsigned int>(mutablePayload.size()));
  }
};
