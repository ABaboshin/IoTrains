#include <Arduino.h>
#include "Turnout.h"

Turnout::Turnout(const std::string &id, std::uint8_t pin1, std::uint8_t pin2) : BaseDevice(id), sw1("built-in", pin1), sw2("built-in", pin2)
{
  category = railschema::DeviceCategory::TURNOUT;
  railschema::Capability cap;
  cap.id = "turnout";
  cap.operations = {railschema::Function::TURNOUT_POS1, railschema::Function::TURNOUT_POS2};
  cap.type = railschema::CapabilityType::TURNOUT;
  cap.value = "";
  capabilities.push_back(cap);

  sw1.Off();
  sw2.Off();
}

std::shared_ptr<railschema::State> Turnout::ProcessCommand(std::shared_ptr<railschema::Command> command)
{
  auto state = std::make_shared<railschema::State>();
  state->id = this->id;
  state->ok = false;

  auto turnoutCommand = (railschema::Command *)command.get();
  state->command = *turnoutCommand;

  if (command->function == railschema::Function::TURNOUT_POS1)
  {
    Pos1();
    state->ok = true;
  }

  if (command->function == railschema::Function::TURNOUT_POS2)
  {
    Pos2();
    state->ok = true;
  }

  if (!state->ok)
    state->description = "Unsupported turnout command";

  return state;
}

std::shared_ptr<railschema::Event> Turnout::Loop()
{
  return nullptr;
}

void Turnout::Pos1()
{
  sw1.On();
  delay(100);
  sw1.Off();
}

void Turnout::Pos2()
{
  sw2.On();
  delay(100);
  sw2.Off();
}
