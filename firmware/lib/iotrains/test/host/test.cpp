#include <cassert>
#include <memory>
#include "ControlUnit.h"
#include "Train.h"
#include "Turnout.h"

unsigned long fakeMillis = 0;
int pinValues[64] = {};
int fakeMotor = 0;
FakeSerial Serial;
FakeWiFi WiFi;
FakeMDNS MDNS;
PubSubClient *PubSubClient::instance = nullptr;

OTA::OTA(const std::string &id) : BaseDevice(id) {}
std::shared_ptr<railschema::State> OTA::ProcessCommand(std::shared_ptr<railschema::Command>) { return nullptr; }
std::shared_ptr<railschema::Event> OTA::Loop() { return nullptr; }
void OTA::DefaultAction() {}

class Station : public BaseDevice
{
public:
  Station() : BaseDevice("station") { category = railschema::DeviceCategory::STATION; }
  std::shared_ptr<railschema::State> ProcessCommand(std::shared_ptr<railschema::Command>) override { return nullptr; }
  std::shared_ptr<railschema::Event> Loop() override { return nullptr; }
};

int main()
{
  auto train = std::make_shared<Train>("train", 1, 2, 3, 4);
  ControlUnit unit("ssid", "password", "broker", "unit", "user", "password", 5000);
  assert(unit.id == "unit");
  unit.devices.push_back(train);
  unit.devices.push_back(std::make_shared<Station>());
  unit.devices.push_back(std::make_shared<Turnout>("turnout", 6, 7));
  fakeMotor = 100;
  unit.Setup();
  assert(fakeMotor == 0);

  WiFi.connection = WL_CONNECTED;
  fakeMillis = 5000;
  unit.Loop();
  auto &mqtt = *PubSubClient::instance;
  assert(mqtt.online && mqtt.messages.back().topic == "report/unit");
  const auto report = nlohmann::json::parse(mqtt.messages.back().payload);
  assert(report.at("devices")[0].at("category") == "train");
  assert(report.at("devices")[1].at("category") == "station");
  assert(report.at("devices")[2].at("category") == "turnout");
  assert(report.at("devices")[3].at("category").is_null());
  const auto beforeInvalid = mqtt.messages.size();
  mqtt.send("train", R"({"commandId":"zzzzzzzz-1234-1234-1234-123456789abc","capabilityId":"motor","discriminator":"TrainCommand","function":"move_forward","speed":50})");
  assert(fakeMotor == 0 && mqtt.messages.size() == beforeInvalid);
  mqtt.send("train", R"({"commandId":"12345678-1234-1234-1234-123456789abc","capabilityId":"wrong","discriminator":"TrainCommand","function":"move_forward","speed":50})");
  assert(fakeMotor == 0);
  assert(nlohmann::json::parse(mqtt.messages.back().payload).at("ok") == false);

  auto send = [&](const char *payload) {
    auto command = nlohmann::json::parse(payload);
    command["commandId"] = "12345678-1234-1234-1234-123456789abc";
    command["capabilityId"] = command["discriminator"] == "LightCommand" ? "light:fwd" : "motor";
    mqtt.send("train", command.dump());
    assert(mqtt.messages.back().topic == "ack/train");
    const auto ack = nlohmann::json::parse(mqtt.messages.back().payload);
    assert(ack.at("commandId") == command["commandId"]);
  };
  send(R"({"discriminator":"TrainCommand","function":"move_forward","speed":50})");
  assert(fakeMotor == 127);
  auto state = nlohmann::json::parse(mqtt.messages[mqtt.messages.size() - 2].payload);
  assert(state.at("discriminator") == "TrainState");
  assert(state.at("speed") == 50);

  send(R"({"discriminator":"TrainCommand","function":"move_backward","speed":101})");
  assert(fakeMotor == 127);
  state = nlohmann::json::parse(mqtt.messages[mqtt.messages.size() - 2].payload);
  assert(state.at("ok") == false);

  send(R"({"discriminator":"Command","function":"turnout_pos1"})");
  assert(fakeMotor == 127);
  state = nlohmann::json::parse(mqtt.messages.back().payload);
  assert(state.at("ok") == false);

  mqtt.send("train", "{");
  mqtt.send("train", R"({"discriminator":"Invalid","function":"move_forward"})");
  assert(fakeMotor == 127);

  send(R"({"discriminator":"LightCommand","function":"on","name":"fwd"})");
  assert(pinValues[3] == 1);
  state = nlohmann::json::parse(mqtt.messages[mqtt.messages.size() - 2].payload);
  assert(state.at("id") == "train");
  send(R"({"discriminator":"LightCommand","function":"break","name":"fwd"})");
  assert(pinValues[3] == 1);
  state = nlohmann::json::parse(mqtt.messages.back().payload);
  assert(state.at("ok") == false);

  mqtt.disconnect();
  unit.Loop();
  assert(fakeMotor == 0);

  fakeMillis = 10000;
  unit.Loop();
  send(R"({"discriminator":"TrainCommand","function":"move_forward","speed":50})");
  assert(fakeMotor == 127);
  WiFi.connection = 0;
  unit.Loop();
  assert(fakeMotor == 0 && !mqtt.connected());

  Switch sw("switch", 5);
  assert(sw.capabilities.size() == 1);
  assert(sw.capabilities[0].type == railschema::CapabilityType::SWITCH);
  Turnout turnout("turnout", 6, 7);
  assert(turnout.category == railschema::DeviceCategory::TURNOUT);
  auto unsupported = std::make_shared<railschema::Command>();
  unsupported->function = railschema::Function::ON;
  assert(!turnout.ProcessCommand(unsupported)->ok);
  assert(pinValues[6] == 0 && pinValues[7] == 0);
}
