#include <cassert>
#include <cstring>
#include <ArduinoJson.h>
#include <Update.h>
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
  int stops = 0;
  bool defer_sound = false;
  bool result_pending = false;
  bool temp_busy = false;
  AudioResult result{};
  bool begin() override { return true; }
  void motor(int value) override { speed = value; }
  bool light(bool forward, bool on) override { last_forward = forward; last_on = on; return light_result; }
  bool sound(const char *function, const char *url, const char *id) override
  {
    if (std::strcmp(function, "delete_file") == 0) ++stops;
    else ++sounds;
    std::strcpy(result.function, function);
    std::strcpy(result.command_id, id);
    result.ok = std::strcmp(function, "delete_file") != 0 || LittleFS.remove(url);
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
  void stopSound() override { ++stops; }
  bool temporarySoundBusy() const override { return temp_busy; }
};

int main()
{
  FakeHardware hardware;
  for (int i = 0; i < 15; ++i)
  {
    const std::string number = std::to_string(i);
    LittleFS.files.push_back("/" + number + std::string(26 - number.size(), 'x') + ".mp3");
  }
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
  StaticJsonDocument<4096> doc;
  assert(!deserializeJson(doc, mqtt.messages.back().payload));
  assert(doc["devices"][0]["id"] == "train");
  assert(doc["devices"][0]["category"] == "train");
  assert(doc["devices"][0]["capabilities"].size() == 5);
  assert(doc["devices"][0]["capabilities"][0]["id"] == "motor");
  assert(doc["devices"][0]["capabilities"][0]["parameters"]["speed"]["maximum"] == 100);
  assert(doc["devices"][0]["capabilities"][3]["parameters"]["soundIds"].size() == 16);
  assert(doc["devices"][0]["capabilities"][3]["parameters"]["soundIds"][0] == "seoul_metro.mp3");
  assert(doc["devices"][0]["capabilities"][4]["parameters"]["transport"] == "mqtt");
  assert(doc["devices"][0]["capabilities"][4]["parameters"]["maximumSize"] == 2 * 1024 * 1024);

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

  send(R"({"discriminator":"Mp3Command","function":"play_id","url":"seoul_metro.mp3"})");
  assert(hardware.sounds == 1);
  hardware.defer_sound = true;
  const auto beforeSound = mqtt.messages.size();
  mqtt.send("train", R"({"commandId":"12345678-1234-1234-1234-123456789abc","capabilityId":"sound","discriminator":"Mp3Command","function":"play_id","url":"seoul_metro.mp3"})");
  train.loop();
  assert(mqtt.messages.size() == beforeSound);
  hardware.defer_sound = false;
  train.loop();
  assert(mqtt.messages.back().topic == "ack/train");
  assert(hardware.sounds == 2);
  send(R"({"discriminator":"Mp3Command","function":"play_id","url":"unknown"})");
  assert(hardware.sounds == 2);

  const std::string id = "12345678-1234-1234-1234-123456789abc";
  auto start = [&] {
    mqtt.send("audio/train", std::string("B{\"commandId\":\"") + id + "\",\"size\":3}");
  };
  auto audioAck = [&](bool ok, int offset) {
    auto it = mqtt.messages.rbegin();
    while (it != mqtt.messages.rend() && it->topic != "audioack/train") ++it;
    assert(it != mqtt.messages.rend());
    doc.clear();
    assert(!deserializeJson(doc, it->payload));
    assert(doc["commandId"] == id && doc["ok"] == ok && doc["offset"] == offset);
  };
  auto data = [&](unsigned offset, const std::string &bytes) {
    std::string frame = "D" + id;
    for (int shift = 24; shift >= 0; shift -= 8) frame.push_back(static_cast<char>(offset >> shift));
    frame += bytes;
    mqtt.send("audio/train", frame);
  };
  start();
  audioAck(true, 0);
  start();
  audioAck(false, 0);
  mqtt.send("audio/train", "Xaaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
  data(0, std::string("a\0b", 3));
  audioAck(true, 3);
  mqtt.send("audio/train", "E" + id);
  train.loop();
  assert(hardware.sounds == 3 && mqtt.messages.back().topic == "ack/train");
  doc.clear();
  assert(!deserializeJson(doc, mqtt.messages.back().payload));
  assert(doc["ok"] == true);
  LittleFS.files = {"/seoul_metro.mp3"};
  FakeHardware storageHardware;
  TrainExample storageTrain(storageHardware, network);
  storageTrain.begin();
  storageTrain.loop();
  auto &storageMqtt = *PubSubClient::instance;
  auto saveStart = [&](const char *name, unsigned size) {
    storageMqtt.send("audio/train", "B" + std::string("{\"commandId\":\"") + id +
      "\",\"function\":\"save_file\",\"name\":\"" + name + "\",\"size\":" + std::to_string(size) + "}");
  };
  auto storageAck = [&](bool expected) {
    doc.clear();
    assert(!deserializeJson(doc, storageMqtt.messages.back().payload));
    assert(doc["ok"] == expected);
  };
  saveStart("../invalid.mp3", 3);
  storageAck(false);
  saveStart("saved.mp3", 3);
  storageAck(true);
  storageMqtt.send("audio/train", "X" + id);
  assert(!LittleFS.exists("/saved.mp3"));
  saveStart("saved.mp3", 3);
  std::string savedFrame = "D" + id + std::string(4, '\0') + std::string("a\0b", 3);
  storageMqtt.send("audio/train", savedFrame);
  storageMqtt.send("audio/train", "E" + id);
  storageAck(true);
  assert(storageHardware.sounds == 0);
  assert(LittleFS.exists("/saved.mp3") && *LittleFS.saved["/saved.mp3"] == std::string("a\0b", 3));
  auto savedReport = storageMqtt.messages.rbegin();
  while (savedReport != storageMqtt.messages.rend() && savedReport->topic != "report/unit") ++savedReport;
  assert(savedReport != storageMqtt.messages.rend());
  doc.clear();
  assert(!deserializeJson(doc, savedReport->payload));
  assert(doc["devices"].size() == 1 && doc["devices"][0]["capabilities"].size() == 5);
  assert(doc["devices"][0]["capabilities"][3]["parameters"]["soundIds"].size() == 2);
  assert(doc["devices"][0]["capabilities"][3]["parameters"]["soundIds"][1] == "saved.mp3");
  saveStart("saved.mp3", 3);
  storageAck(false);
  storageMqtt.send("train", R"({"commandId":"12345678-1234-1234-1234-123456789abc","capabilityId":"sound","discriminator":"FileCommand","function":"get_file","name":"saved.mp3"})");
  assert(storageMqtt.messages.back().topic == "file/train" && storageMqtt.messages.back().payload[0] == 'B');
  storageMqtt.send("fileack/train", "{\"commandId\":\"" + id + "\",\"ok\":true,\"offset\":0}");
  const auto exported = storageMqtt.messages.back();
  assert(exported.topic == "file/train" && exported.payload.substr(41) == std::string("a\0b", 3));
  storageMqtt.send("fileack/train", "{\"commandId\":\"" + id + "\",\"ok\":true,\"offset\":3}");
  assert(storageMqtt.messages.back().payload == "E" + id);
  storageMqtt.send("fileack/train", "{\"commandId\":\"" + id + "\",\"ok\":true,\"offset\":3}");
  storageAck(true);
  assert(storageMqtt.messages.back().topic == "ack/train" && storageHardware.sounds == 0);
  LittleFS.rename_ok = false;
  saveStart("failed.mp3", 3);
  storageMqtt.send("audio/train", savedFrame);
  storageMqtt.send("audio/train", "E" + id);
  storageAck(false);
  assert(!LittleFS.exists("/failed.mp3") && storageHardware.sounds == 0);
  LittleFS.rename_ok = true;
  storageMqtt.send("train", R"({"commandId":"12345678-1234-1234-1234-123456789abc","capabilityId":"sound","discriminator":"FileCommand","function":"get_file","name":"saved.mp3"})");
  storageMqtt.send("fileack/train", "{\"commandId\":\"" + id + "\",\"ok\":true,\"offset\":1}");
  storageAck(false);
  assert(storageMqtt.messages.back().topic == "ack/train");

  auto deleteFile = [&](const char *name) {
    storageMqtt.send("train", "{\"commandId\":\"" + id +
      "\",\"capabilityId\":\"sound\",\"discriminator\":\"FileCommand\",\"function\":\"delete_file\",\"name\":\"" + name + "\"}");
    storageTrain.loop();
  };
  deleteFile("../saved.mp3");
  storageAck(false);
  assert(LittleFS.exists("/saved.mp3") && storageHardware.stops == 0);
  saveStart("busy.mp3", 3);
  deleteFile("saved.mp3");
  storageAck(false);
  assert(LittleFS.exists("/saved.mp3"));
  storageMqtt.send("audio/train", "X" + id);
  LittleFS.remove_ok = false;
  deleteFile("saved.mp3");
  storageAck(false);
  assert(LittleFS.exists("/saved.mp3"));
  LittleFS.remove_ok = true;
  deleteFile("saved.mp3");
  storageAck(true);
  assert(!LittleFS.exists("/saved.mp3") && storageHardware.sounds == 0 && storageHardware.stops == 2);
  doc.clear();
  auto report = storageMqtt.messages.rbegin();
  while (report != storageMqtt.messages.rend() && report->topic != "report/unit") ++report;
  assert(report != storageMqtt.messages.rend() && !deserializeJson(doc, report->payload));
  assert(doc["devices"].size() == 1 && doc["devices"][0]["capabilities"].size() == 5);
  assert(doc["devices"][0]["capabilities"][3]["parameters"]["soundIds"].size() == 1);
  assert(doc["devices"][0]["capabilities"][3]["parameters"]["soundIds"][0] == "seoul_metro.mp3");
  deleteFile("saved.mp3");
  storageAck(false);

  const std::string audio_bytes = std::string(2048, 'a') + std::string(2048, '\0') + "end";
  mqtt.send("audio/train", std::string("B{\"commandId\":\"") + id + "\",\"size\":" +
                           std::to_string(audio_bytes.size()) + "}");
  audioAck(true, 0);
  for (size_t offset = 0; offset < audio_bytes.size(); offset += 2048)
  {
    const std::string chunk = audio_bytes.substr(offset, 2048);
    data(static_cast<unsigned>(offset), chunk);
    audioAck(true, static_cast<int>(offset + chunk.size()));
  }
  mqtt.send("audio/train", "E" + id);
  FILE *received = std::fopen(TRAIN_AUDIO_TRANSFER_PATH, "rb");
  assert(received);
  std::string stored(audio_bytes.size(), '\0');
  assert(std::fread(&stored[0], 1, stored.size(), received) == stored.size());
  assert(std::fclose(received) == 0 && stored == audio_bytes);
  train.loop();
  assert(hardware.sounds == 4 && mqtt.messages.back().topic == "ack/train");

  start();
  data(1, "x");
  audioAck(false, 0);
  assert(!std::fopen(TRAIN_AUDIO_TRANSFER_PATH, "rb"));
  start();
  mqtt.send("audio/train", "E" + id);
  audioAck(false, 0);
  assert(mqtt.messages.back().topic == "ack/train");
  start();
  mqtt.send("audio/train", "X" + id);
  assert(!std::fopen(TRAIN_AUDIO_TRANSFER_PATH, "rb"));
  start();
  fake_millis += 15000;
  train.loop();
  audioAck(false, 0);
  hardware.temp_busy = true;
  start();
  audioAck(false, 0);
  hardware.temp_busy = false;
  mqtt.send("audio/train", std::string("B{\"commandId\":\"") + id + "\",\"size\":2097152}");
  audioAck(true, 0);
  mqtt.send("audio/train", "X" + id);
  mqtt.send("audio/train", std::string("B{\"commandId\":\"") + id + "\",\"size\":6291456}");
  audioAck(false, 0);
  mqtt.send("audio/train", std::string("B{\"commandId\":\"") + id + "\",\"size\":2048}");
  audioAck(true, 0);
  data(0, std::string(2048, 'x'));
  audioAck(true, 2048);
  mqtt.send("audio/train", "X" + id);
  start();
  mqtt.disconnect();
  train.loop();
  assert(hardware.speed == 0);
  assert(!std::fopen(TRAIN_AUDIO_TRANSFER_PATH, "rb"));

  fake_millis += 5000;
  train.loop();
  auto firmwareStart = [&](unsigned size) {
    mqtt.send("firmware/train", std::string("B{\"commandId\":\"") + id + "\",\"size\":" + std::to_string(size) + "}");
  };
  auto firmwareAck = [&](bool ok, int offset) {
    auto it = mqtt.messages.rbegin();
    while (it != mqtt.messages.rend() && it->topic != "firmwareack/train") ++it;
    assert(it != mqtt.messages.rend());
    doc.clear();
    assert(!deserializeJson(doc, it->payload));
    assert(doc["commandId"] == id && doc["ok"] == ok && doc["offset"] == offset);
  };
  auto firmwareData = [&](unsigned offset, const std::string &bytes) {
    std::string frame = "D" + id;
    for (int shift = 24; shift >= 0; shift -= 8) frame.push_back(static_cast<char>(offset >> shift));
    mqtt.send("firmware/train", frame + bytes);
  };
  firmwareStart(0);
  firmwareAck(false, 0);
  firmwareStart(2 * 1024 * 1024 + 1);
  firmwareAck(false, 0);
  Update.begin_ok = false;
  firmwareStart(3);
  firmwareAck(false, 0);
  Update.begin_ok = true;
  hardware.speed = 50;
  const int stops_before_firmware = hardware.stops;
  firmwareStart(3);
  firmwareAck(true, 0);
  assert(hardware.speed == 0 && hardware.stops == stops_before_firmware + 1);
  assert(hardware.speed == 0);
  start();
  audioAck(false, 0);
  mqtt.send("train", R"({"commandId":"12345678-1234-1234-1234-123456789abc","capabilityId":"motor","discriminator":"TrainCommand","function":"move_forward","speed":50})");
  assert(hardware.speed == 0 && mqtt.messages.back().topic == "ack/train");
  firmwareData(1, "x");
  firmwareAck(false, 0);
  assert(!Update.active && ESP.restarts == 0);
  firmwareStart(3);
  Update.write_ok = false;
  firmwareData(0, "x");
  firmwareAck(false, 0);
  assert(!Update.active && ESP.restarts == 0);
  Update.write_ok = true;
  firmwareStart(3);
  firmwareData(0, "a");
  mqtt.send("firmware/train", "E" + id);
  assert(mqtt.messages.back().topic == "ack/train" && ESP.restarts == 0);
  firmwareStart(3);
  firmwareData(0, "abc");
  Update.end_ok = false;
  mqtt.send("firmware/train", "E" + id);
  assert(mqtt.messages.back().topic == "ack/train" && ESP.restarts == 0);
  Update.end_ok = true;
  firmwareStart(3);
  fake_millis += 15000;
  train.loop();
  firmwareAck(false, 0);
  assert(!Update.active);
  firmwareStart(3);
  mqtt.disconnect();
  train.loop();
  assert(!Update.active);
  fake_millis += 5000;
  train.loop();
  firmwareStart(3);
  firmwareData(0, std::string("a\0b", 3));
  firmwareAck(true, 3);
  mqtt.send("firmware/train", "E" + id);
  assert(ESP.restarts == 1 && Update.bytes == std::vector<uint8_t>({'a', 0, 'b'}));
  assert(mqtt.messages.back().topic == "ack/train");
  doc.clear();
  assert(!deserializeJson(doc, mqtt.messages.back().payload));
  assert(doc["ok"] == true);
}
