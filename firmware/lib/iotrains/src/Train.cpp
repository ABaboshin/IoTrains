#include <string>
#include <memory>
#include <Arduino.h>
#include "Train.h"
#include <Capabilities.h>
#include <cmath>

inline int calculateSpeed(int speed100)
{
  double devider = 255;
  auto newSpeed = speed100 * devider / 100;
  return (int)std::abs(newSpeed);
}

Train::Train(const std::string &id, std::uint8_t fwdPin, std::uint8_t revPin, std::uint8_t fwdLedPin, std::uint8_t revLedPin) : BaseDevice(id),
#ifndef NO_MOTOR
drv(fwdPin, revPin, 2, 3),
#endif
fwdLed("built-in", fwdLedPin), revLed("built-in", revLedPin)
{
  category = railschema::DeviceCategory::TRAIN;
  railschema::Capability trainCapability;
  trainCapability.id = "motor";
  trainCapability.operations = {railschema::Function::MOVE_FORWARD, railschema::Function::MOVE_BACKWARD, railschema::Function::BREAK};
  railschema::Speed speed;
  speed.minimum = 0;
  speed.maximum = 100;
  trainCapability.parameters.speed = speed;
  trainCapability.type = railschema::CapabilityType::TRAIN;
  trainCapability.value = "";
  capabilities.push_back(trainCapability);

  railschema::Capability fwdLightCapability;
  fwdLightCapability.id = "light:fwd";
  fwdLightCapability.operations = {railschema::Function::ON, railschema::Function::OFF};
  fwdLightCapability.type = railschema::CapabilityType::LIGHT;
  fwdLightCapability.value = "fwd";
  capabilities.push_back(fwdLightCapability);

  railschema::Capability revLightCapability;
  revLightCapability.id = "light:rev";
  revLightCapability.operations = {railschema::Function::ON, railschema::Function::OFF};
  revLightCapability.type = railschema::CapabilityType::LIGHT;
  revLightCapability.value = "rev";
  capabilities.push_back(revLightCapability);
}

std::shared_ptr<railschema::State> Train::ProcessCommand(std::shared_ptr<railschema::Command> command)
{
  if (command->discriminator == "LightCommand")
  {
    auto lightCommand = (railschema::LightCommand *)command.get();
    if (lightCommand->name == "fwd")
    {
      auto state = fwdLed.ProcessCommand(command);
      state->id = id;
      return state;
    }

    if (lightCommand->name == "rev")
    {
      auto state = revLed.ProcessCommand(command);
      state->id = id;
      return state;
    }

    auto state = std::make_shared<railschema::State>();
    state->id = id;
    state->ok = false;
    state->description = "Unknown light";
    return state;
  }

  if (command->discriminator != "TrainCommand")
  {
    auto state = std::make_shared<railschema::State>();
    state->id = id;
    state->ok = false;
    state->description = "Expected a train command";
    return state;
  }

#ifndef NO_MOTOR

  auto trainCommand = (railschema::TrainCommand*)command.get();
  if ((command->function == railschema::Function::MOVE_FORWARD ||
       command->function == railschema::Function::MOVE_BACKWARD) &&
      (trainCommand->speed < 0 || trainCommand->speed > 100))
  {
    auto state = std::make_shared<railschema::State>();
    state->id = id;
    state->ok = false;
    state->description = "Speed must be between 0 and 100";
    return state;
  }

  if (command->function != railschema::Function::MOVE_FORWARD &&
      command->function != railschema::Function::MOVE_BACKWARD &&
      command->function != railschema::Function::BREAK)
  {
    auto state = std::make_shared<railschema::State>();
    state->id = id;
    state->ok = false;
    state->description = "Unsupported train command";
    return state;
  }

  auto ts = std::make_shared<railschema::TrainState>();
  ts->id = this->id;
  ts->ok = false;
  ts->speed = 0;
  ts->command = *trainCommand;

  if (command->function == railschema::Function::MOVE_FORWARD)
  {
    iotrains::applyMotor(iotrains::MotorAction::Forward, trainCommand->speed,
                         [&](int speed) { drv.motorGo(calculateSpeed(speed)); });
    fwdLed.On();
    revLed.Off();

    ts->direction = railschema::Direction::FORWARD;
    ts->speed = trainCommand->speed;
    ts->ok = true;
  }

  if (command->function == railschema::Function::MOVE_BACKWARD)
  {
    iotrains::applyMotor(iotrains::MotorAction::Backward, trainCommand->speed,
                         [&](int speed) { drv.motorRev(calculateSpeed(speed)); });
    fwdLed.Off();
    revLed.On();

    ts->direction = railschema::Direction::BACKWARD;
    ts->speed = trainCommand->speed;
    ts->ok = true;
  }

  if (command->function == railschema::Function::BREAK)
  {
    iotrains::applyMotor(iotrains::MotorAction::Stop, 0, [&](int) { drv.motorStop(); });
    fwdLed.Off();
    revLed.Off();

    ts->direction = railschema::Direction::STOP;
    ts->speed = 0;
    ts->ok = true;
  }
  return ts;
#else
  auto state = std::make_shared<railschema::State>();
  state->id = id;
  state->ok = false;
  state->description = "Motor support is disabled";
  return state;
#endif
}

std::shared_ptr<railschema::Event> Train::Loop()
{
  return nullptr;
}

void Train::DefaultAction() {
#ifndef NO_MOTOR
  drv.motorStop();
  fwdLed.Off();
  revLed.Off();
#endif
}

void Train::OnDisconnect() {
  DefaultAction();
}
