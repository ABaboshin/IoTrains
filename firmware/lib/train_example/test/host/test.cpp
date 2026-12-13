#include <cassert>
#include <cstring>
#include <ArduinoJson.h>
#include "TrainExample.h"

unsigned long fake_millis = 0;
FakeSerial Serial;
FakeWiFi WiFi;

struct FakeHardware : TrainHardware
{
  int speed = 0;
  bool light_result = true;
  bool last_forward = false;
  bool last_on = false;
  int sounds = 0;
  bool begin() override { return true; }
  void motor(int value) override { speed = value; }
  bool light(bool forward, bool on) override { last_forward = forward; last_on = on; return light_result; }
  bool sound() override { ++sounds; return true; }
};

int main()
{
  FakeHardware hardware;
  TrainNetwork network{"ssid", "password", "broker", "user", "password", "unit", "train"};
  TrainExample train(hardware, network);
  train.begin();
  fake_millis = 5000;
  train.loop();
  auto &mqtt = *PubSubClient::instance;
  assert(mqtt.messages.back().topic == "report");
  StaticJsonDocument<1024> doc;
  assert(!deserializeJson(doc, mqtt.messages.back().payload));
  assert(doc["devices"][0]["id"] == "train");
  assert(doc["devices"][0]["capabilities"].size() == 5);

  mqtt.send("train", R"({"discriminator":"TrainCommand","function":"move_backward","speed":50})");
  assert(hardware.speed == -50);
  doc.clear();
  assert(!deserializeJson(doc, mqtt.messages.back().payload));
  assert(doc["ok"] == true && doc["speed"] == 50 && doc["direction"] == "backward");

  mqtt.send("train", R"({"discriminator":"TrainCommand","function":"move_forward","speed":101})");
  assert(hardware.speed == -50);
  doc.clear();
  assert(!deserializeJson(doc, mqtt.messages.back().payload));
  assert(doc["ok"] == false && doc["discriminator"] == "State");

  hardware.light_result = false;
  mqtt.send("train", R"({"discriminator":"LightCommand","function":"on","name":"rev"})");
  assert(!hardware.last_forward && hardware.last_on);
  doc.clear();
  assert(!deserializeJson(doc, mqtt.messages.back().payload));
  assert(doc["ok"] == false);

  mqtt.send("train", R"({"discriminator":"Mp3Command","function":"play_id","url":"tone"})");
  assert(hardware.sounds == 1);
  mqtt.send("train", R"({"discriminator":"Mp3Command","function":"play_id","url":"unknown"})");
  assert(hardware.sounds == 1);
  mqtt.disconnect();
  train.loop();
  assert(hardware.speed == 0);
}
