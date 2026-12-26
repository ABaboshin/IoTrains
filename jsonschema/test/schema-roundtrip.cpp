#include <cassert>
#include <memory>
#include "schema.hpp"

int main()
{
  using namespace railschema;

  Capability motor;
  motor.id = "motor";
  motor.type = CapabilityType::TRAIN;
  motor.value = "";
  motor.operations = {Function::MOVE_FORWARD, Function::BREAK};
  Speed bounds;
  bounds.minimum = 0;
  bounds.maximum = 100;
  motor.parameters.speed = bounds;
  json capabilityJson;
  to_json(capabilityJson, motor);
  Capability parsedCapability;
  from_json(capabilityJson, parsedCapability);
  assert(parsedCapability.id == "motor");
  assert(parsedCapability.operations.size() == 2);
  assert(parsedCapability.parameters.speed->maximum == 100);

  for (const auto category : {DeviceCategory::TRAIN, DeviceCategory::STATION, DeviceCategory::TURNOUT})
  {
    Device device;
    device.id = "example";
    device.category = category;
    json serialized;
    to_json(serialized, device);
    Device parsedDevice;
    from_json(serialized, parsedDevice);
    assert(parsedDevice.category == category);
  }
  Device legacyDevice;
  from_json(json::parse(R"({"id":"legacy","capabilities":[]})"), legacyDevice);
  assert(!legacyDevice.category);
  json legacyJson;
  to_json(legacyJson, legacyDevice);
  assert(legacyJson.at("category").is_null());

  auto command = from_json<Command>(json::parse(
      R"({"discriminator":"Command","function":"turnout_pos1"})"));
  assert(command && command->function == Function::TURNOUT_POS1);

  auto derived = std::make_shared<TrainCommand>();
  derived->function = Function::MOVE_BACKWARD;
  derived->speed = 25;
  std::shared_ptr<Command> base = derived;
  json commandJson;
  to_json(commandJson, base);
  assert(commandJson.at("discriminator") == "TrainCommand");
  assert(commandJson.at("speed") == 25);
  auto parsed = from_json<Command>(commandJson);
  assert(parsed && parsed->discriminator == "TrainCommand");
  assert(static_cast<TrainCommand &>(*parsed).speed == 25);

  auto trainState = std::make_shared<TrainState>();
  trainState->id = "train";
  trainState->ok = true;
  trainState->speed = 25;
  trainState->direction = Direction::BACKWARD;
  std::shared_ptr<State> state = trainState;
  json stateJson;
  to_json(stateJson, state);
  assert(stateJson.at("discriminator") == "TrainState");
  assert(stateJson.at("speed") == 25);
  auto parsedState = from_json<State>(stateJson);
  assert(parsedState && parsedState->discriminator == "TrainState");
  assert(static_cast<TrainState &>(*parsedState).speed == 25);

  std::shared_ptr<State> empty;
  to_json(stateJson, empty);
  assert(stateJson.is_null());
}
