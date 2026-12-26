#include <Arduino.h>
#include <algorithm>
#include <Capabilities.h>
#ifdef ESP32
#include <esp_system.h>
#endif

#include "ControlUnit.h"

ControlUnit *instance;

auto timer = timer_create_default();

bool ControlUnit::send_report(void *argument)
{
  if (!instance->client.connected())
    return true;
  nlohmann::json j;

  railschema::ControlUnit cu;
  cu.id = instance->id;
  for (auto it = instance->devices.begin(); it != instance->devices.end(); it++)
  {
    railschema::Device d;
    d.capabilities = it->get()->capabilities;
    d.category = it->get()->category;
    d.id = it->get()->id;
    cu.devices.push_back(d);
  }

  railschema::Device otaDevice;
  otaDevice.id = instance->id;
  otaDevice.capabilities = instance->ota.capabilities;
  cu.devices.push_back(otaDevice);

  to_json(j, cu);
  const std::string reportTopic = "report/" + instance->id;
  if (!instance->client.publish(reportTopic.c_str(), j.dump().c_str()))
    Serial.println("Failed to publish device report");
  return true;
}

ControlUnit::ControlUnit(std::string wifiNetwork, std::string wifiPassword, std::string mqttServer, std::string mqttClientId, std::string mqttLogin, std::string mqttPassword, std::uint32_t connectionTimeoutMs) : client(espClient),
                                                                                                                                                                                                                    wifiNetwork(wifiNetwork),
                                                                                                                                                                                                                    wifiPassword(wifiPassword),
                                                                                                                                                                                                                    mqttServer(mqttServer),
                                                                                                                                                                                                                    mqttClientId(mqttClientId),
                                                                                                                                                                                                                    mqttLogin(mqttLogin),
                                                                                                                                                                                                                    mqttPassword(mqttPassword),
                                                                                                                                                                                                                    connectionTimeoutMs(connectionTimeoutMs),
                                                                                                                                                                                                                    ota("built-in"), id(mqttClientId)
{
  instance = this;
}

void ControlUnit::Setup()
{
  for (const auto &device : devices)
  {
    device->Init();
    device->OnDisconnect();
  }
  if (!iotrains::validTopicId(id.c_str()) ||
      std::any_of(devices.begin(), devices.end(), [](const std::shared_ptr<BaseDevice> &device) {
        return !iotrains::validTopicId(device->id.c_str());
      }))
  {
    Serial.println("Invalid MQTT control or device ID");
    return;
  }
  networkReady = true;
  Serial.println();
  Serial.print("Connecting to ");
  Serial.println(wifiNetwork.c_str());

  WiFi.mode(WIFI_STA);
  WiFi.begin(wifiNetwork.c_str(), wifiPassword.c_str());

  if (!client.setBufferSize(16 * 1024))
    Serial.println("Failed to allocate MQTT buffer");
  client.setServer(mqttServer.c_str(), 1883);
  client.setCallback(callback);

  timer.every(5000, ControlUnit::send_report);
}

void ControlUnit::callback(char *topic, byte *payload, unsigned int length)
{
  std::string s((const char *)payload, length);
  const auto j = nlohmann::json::parse(s, nullptr, false);
  if (j.is_discarded())
  {
    Serial.println("Invalid command JSON");
    return;
  }
  if (!j.is_object() || !j.contains("commandId") || !j["commandId"].is_string() ||
      !iotrains::validCommandId(j["commandId"].get_ref<const std::string &>().c_str()))
  {
    Serial.println("Command has no valid commandId");
    return;
  }
  const auto commandId = j["commandId"].get<std::string>();
  auto acknowledge = [&](const std::shared_ptr<railschema::State> &state) {
    nlohmann::json ack = {{"deviceId", topic}, {"commandId", commandId},
                          {"ok", state != nullptr && state->ok}};
    if (!state)
      ack["error"] = "Device did not return a result";
    else if (!state->ok)
      ack["error"] = state->description.value_or("Device rejected command");
    const std::string ackTopic = std::string("ack/") + topic;
    if (!instance->client.publish(ackTopic.c_str(), ack.dump().c_str()))
      Serial.println("Failed to publish command acknowledgement");
  };
  auto reject = [&](const char *reason) {
    auto state = std::make_shared<railschema::State>();
    state->id = topic;
    state->ok = false;
    state->description = reason;
    acknowledge(state);
  };
  if (!j.contains("capabilityId") || !j["capabilityId"].is_string())
  {
    Serial.println("Command has no capabilityId");
    reject("Command has no capabilityId");
    return;
  }
  const auto capabilityId = j["capabilityId"].get<std::string>();

  std::shared_ptr<railschema::Command> cmd;
  try
  {
    cmd = railschema::from_json<railschema::Command>(j);
  }
  catch (const std::exception &error)
  {
    Serial.printf("Invalid command: %s\n", error.what());
    reject("Invalid command");
    return;
  }
  if (!cmd)
  {
    Serial.println("Unknown command type");
    reject("Unknown command type");
    return;
  }

  auto supports = [&](const std::vector<railschema::Capability> &capabilities) {
    return std::any_of(capabilities.begin(), capabilities.end(), [&](const railschema::Capability &capability) {
      return capability.id == capabilityId &&
             std::find(capability.operations.begin(), capability.operations.end(), cmd->function) != capability.operations.end() &&
             (cmd->discriminator != "LightCommand" ||
              capability.value == static_cast<railschema::LightCommand &>(*cmd).name);
    });
  };
  if (cmd->discriminator == "OtaCommand")
  {
    if (instance->id != topic)
    {
      Serial.println("OTA command sent to wrong topic");
      reject("OTA command sent to wrong topic");
      return;
    }
    if (!supports(instance->ota.capabilities))
    {
      reject("Unsupported capability or operation");
      return;
    }
    auto otaState = instance->ota.ProcessCommand(cmd);
    if (otaState != nullptr)
    {
      otaState->id = topic;
      // delay(500);
      nlohmann::json j;
      railschema::to_json<railschema::State>(j, otaState);
      const std::string stateTopic = std::string("state/") + topic;
      if (!instance->client.publish(stateTopic.c_str(), j.dump().c_str()))
        Serial.println("Failed to publish state");
    }
    acknowledge(otaState);
#ifdef ESP32
    if (otaState && otaState->ok)
    {
      instance->client.loop();
      delay(200);
      esp_restart();
    }
#endif

    return;
  }

  for (auto i = 0; i < instance->devices.size(); i++)
  {
    if (instance->devices[i]->id == topic)
    {
      if (!supports(instance->devices[i]->capabilities))
      {
        reject("Unsupported capability or operation");
        return;
      }
      Serial.println("process");
      auto state = (*instance->devices[i]).ProcessCommand(cmd);
      if (state != nullptr)
      {
        // delay(500);
        nlohmann::json j;
        railschema::to_json<railschema::State>(j, state);
        const std::string stateTopic = std::string("state/") + topic;
        if (!instance->client.publish(stateTopic.c_str(), j.dump().c_str()))
          Serial.println("Failed to publish state");
      }
      acknowledge(state);

      return;
    }
    reject("Unknown device");
  }
}

void ControlUnit::Loop()
{
  if (WiFi.status() != WL_CONNECTED)
    mdnsAttempted = false;
  else if (!mdnsAttempted)
  {
    mdnsAttempted = true;
    if (!MDNS.begin("esp"))
      Serial.println("MDNS responder not started");
  }
  if (wasConnected && (WiFi.status() != WL_CONNECTED || !client.connected()))
  {
    for (const auto &device : devices)
      device->OnDisconnect();
    wasConnected = false;
    if (client.connected())
    {
      const std::string availability = "availability/" + id;
      if (!client.publish(availability.c_str(), "offline", true))
        Serial.println("Failed to publish offline availability");
      client.disconnect();
    }
    Serial.println("Connection lost; devices notified");
  }
  if (!client.subscribe(id.c_str()))
  {
    Serial.println("MQTT OTA subscription failed");
    client.disconnect();
    return;
  }
  if (!client.connected())
  {
    reconnect();
  }

  if (client.connected())
  {
    wasConnected = true;
    client.loop();
  }
  timer.tick();

  for (std::size_t i = 0; i < devices.size(); i++)
  {
    auto event = devices[i]->Loop();
    if (event != nullptr)
    {
      nlohmann::json j;
      railschema::to_json(j, *event);
      Serial.println(j.dump().c_str());
      const std::string eventTopic = "event/" + event->source;
      if (!client.publish(eventTopic.c_str(), j.dump().c_str()))
        Serial.println("Failed to publish event");
    }
  }

  delay(10);
}

void ControlUnit::reconnect()
{
  if (!networkReady || WiFi.status() != WL_CONNECTED || client.connected())
    return;
  if (millis() - lastConnectionAttempt < 5000)
    return;
  lastConnectionAttempt = millis();
  Serial.println("Attempting MQTT connection");
  const std::string availability = "availability/" + id;
  if (!client.connect(mqttClientId.c_str(), mqttLogin.c_str(), mqttPassword.c_str(),
                      availability.c_str(), 0, true, "offline"))
  {
    Serial.printf("MQTT connection failed: %d\n", client.state());
    return;
  }
  for (const auto &device : devices)
  {
    if (!client.subscribe(device->id.c_str()))
    {
      Serial.println("MQTT subscription failed");
      client.disconnect();
      return;
    }
  }
  if (!client.publish(availability.c_str(), "online", true))
  {
    Serial.println("Failed to publish availability");
    client.disconnect();
    return;
  }
  send_report(nullptr);
}
