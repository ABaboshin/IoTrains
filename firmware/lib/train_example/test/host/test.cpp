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
  bool defer_sound = false;
  bool result_pending = false;
  AudioResult result{};
  bool begin() override { return true; }
  void motor(int value) override { speed = value; }
  bool light(bool forward, bool on) override { last_forward = forward; last_on = on; return light_result; }
  bool sound(const char *function, const char *, const char *id) override
  {
    ++sounds;
    std::strcpy(result.function, function);
    std::strcpy(result.command_id, id);
    result.ok = true;
    result_pending = true;
    return true;
  }
  bool soundResult(AudioResult &value) override
  {
    if (!result_pending || defer_sound) return false;
    value = result;
    result_pending = false;
    return true;
  }
  void stopSound() override {}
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
  assert(mqtt.messages.back().topic == "report/unit");
  assert(mqtt.willTopic == "availability/unit" && mqtt.willMessage == "offline" && mqtt.willRetained);
  assert(mqtt.messages[mqtt.messages.size() - 2].topic == "availability/unit");
  assert(mqtt.messages[mqtt.messages.size() - 2].payload == "online");
  assert(mqtt.messages[mqtt.messages.size() - 2].retained);
  StaticJsonDocument<2048> doc;
  assert(!deserializeJson(doc, mqtt.messages.back().payload));
  assert(doc["devices"][0]["id"] == "train");
  assert(doc["devices"][0]["capabilities"].size() == 4);
  assert(doc["devices"][0]["capabilities"][0]["id"] == "motor");
  assert(doc["devices"][0]["capabilities"][0]["parameters"]["speed"]["maximum"] == 100);

  const auto beforeInvalid = mqtt.messages.size();
  mqtt.send("train", R"({"commandId":"zzzzzzzz-1234-1234-1234-123456789abc","capabilityId":"motor","discriminator":"TrainCommand","function":"move_forward","speed":50})");
  assert(hardware.speed == 0 && mqtt.messages.size() == beforeInvalid);

  auto send = [&](const char *payload) {
    StaticJsonDocument<512> command;
    assert(!deserializeJson(command, payload));
    command["commandId"] = "12345678-1234-1234-1234-123456789abc";
    const char *type = command["discriminator"] | "";
    if (std::strcmp(type, "TrainCommand") == 0) command["capabilityId"] = "motor";
    else if (std::strcmp(type, "LightCommand") == 0) command["capabilityId"] = "light:rev";
    else command["capabilityId"] = "sound";
    std::string encoded;
    serializeJson(command, encoded);
    mqtt.send("train", encoded.c_str());
    train.loop();
    assert(mqtt.messages.back().topic == "ack/train");
  };
  send(R"({"discriminator":"TrainCommand","function":"move_backward","speed":50})");
  assert(hardware.speed == -50);
  doc.clear();
  assert(!deserializeJson(doc, mqtt.messages.back().payload));
  assert(doc["commandId"] == "12345678-1234-1234-1234-123456789abc" && doc["ok"] == true);
  doc.clear();
  assert(!deserializeJson(doc, mqtt.messages[mqtt.messages.size() - 2].payload));
  assert(doc["ok"] == true && doc["speed"] == 50 && doc["direction"] == "backward");

  send(R"({"discriminator":"TrainCommand","function":"move_forward","speed":101})");
  assert(hardware.speed == -50);
  doc.clear();
  assert(!deserializeJson(doc, mqtt.messages[mqtt.messages.size() - 2].payload));
  assert(doc["ok"] == false && doc["discriminator"] == "State");

  hardware.light_result = false;
  send(R"({"discriminator":"LightCommand","function":"on","name":"rev"})");
  assert(!hardware.last_forward && hardware.last_on);
  doc.clear();
  assert(!deserializeJson(doc, mqtt.messages[mqtt.messages.size() - 2].payload));
  assert(doc["ok"] == false);

  send(R"({"discriminator":"Mp3Command","function":"play_id","url":"tone"})");
  assert(hardware.sounds == 1);
  hardware.defer_sound = true;
  const auto beforeSound = mqtt.messages.size();
  mqtt.send("train", R"({"commandId":"12345678-1234-1234-1234-123456789abc","capabilityId":"sound","discriminator":"Mp3Command","function":"play_id","url":"sample"})");
  train.loop();
  assert(mqtt.messages.size() == beforeSound);
  hardware.defer_sound = false;
  train.loop();
  assert(mqtt.messages.back().topic == "ack/train");
  assert(hardware.sounds == 2);
  send(R"({"discriminator":"Mp3Command","function":"play_id","url":"unknown"})");
  assert(hardware.sounds == 2);
  mqtt.disconnect();
  train.loop();
  assert(hardware.speed == 0);
}
