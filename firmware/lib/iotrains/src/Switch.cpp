#include <Arduino.h>
#include "Switch.h"
#include <Capabilities.h>

Switch::Switch(const std::string &id, std::uint8_t pin) : BaseDevice(id)
{
  this->pin = pin;
  pinMode(pin, OUTPUT);
  railschema::Capability capability;
  capability.id = "switch";
  capability.operations = {railschema::Function::ON, railschema::Function::OFF};
  capability.type = railschema::CapabilityType::SWITCH;
  capability.value = "";
  capabilities.push_back(capability);
}

void Switch::On()
{
  digitalWrite(pin, 1);
}

void Switch::Off()
{
  digitalWrite(pin, 0);
}

std::shared_ptr<railschema::Event> Switch::Loop()
{
  return nullptr;
}

void Switch::DefaultAction()
{
  On();
}

std::shared_ptr<railschema::State> Switch::ProcessCommand(std::shared_ptr<railschema::Command> command)
{
  auto state = std::make_shared<railschema::State>();
  state->id = this->id;

  state->command = *command;
  state->ok = true;

  if (command->function == railschema::Function::ON || command->function == railschema::Function::OFF)
  {
    const auto action = command->function == railschema::Function::ON
      ? iotrains::SwitchAction::On : iotrains::SwitchAction::Off;
    state->ok = iotrains::applySwitch(action, [&](bool on) {
      if (on) On(); else Off();
      return true;
    });
  }
  else {
    state->ok = false;
    state->description = "Unsupported switch command";
  }

  return state;
}
