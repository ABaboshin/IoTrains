#include "TrainExample.h"
#include <ArduinoJson.h>
#include <Capabilities.h>
#include <cstring>
#include <string>

TrainExample::TrainExample(TrainHardware &hardware, const TrainNetwork &network)
    : hardware(hardware), network(network), mqtt(wifi) {}

void TrainExample::begin()
{
  hardware_ready = hardware.begin();
  if (!hardware_ready)
    Serial.println("Hardware initialization failed; commands will be rejected");
  if (!iotrains::validTopicId(network.control_id) || !iotrains::validTopicId(network.device_id))
  {
    Serial.println("Invalid MQTT control or device ID");
    return;
  }
  network_ready = true;
  WiFi.mode(WIFI_STA);
  WiFi.begin(network.wifi_ssid, network.wifi_password);
  mqtt.setServer(network.mqtt_host, 1883);
  if (!mqtt.setBufferSize(4096))
    Serial.println("Failed to allocate MQTT buffer");
  mqtt.setCallback([this](char *topic, byte *payload, unsigned int length) {
    onMessage(topic, payload, length);
  });
}

void TrainExample::reconnect()
{
  if (!network_ready || WiFi.status() != WL_CONNECTED || mqtt.connected())
    return;
  if (millis() - last_attempt < 5000)
    return;
  last_attempt = millis();
  const std::string availability = std::string("availability/") + network.control_id;
  if (!mqtt.connect(network.control_id, network.mqtt_user, network.mqtt_password,
                    availability.c_str(), 0, true, "offline"))
  {
    Serial.printf("MQTT connection failed: %d\n", mqtt.state());
    return;
  }
  if (!mqtt.subscribe(network.device_id))
  {
    Serial.println("MQTT subscription failed");
    mqtt.disconnect();
    return;
  }
  if (!mqtt.publish(availability.c_str(), "online", true))
  {
    Serial.println("Failed to publish availability");
    mqtt.disconnect();
    return;
  }
  report();
}

void TrainExample::loop()
{
  if (was_connected && (WiFi.status() != WL_CONNECTED || !mqtt.connected()))
  {
    hardware.motor(0);
    hardware.stopSound();
    was_connected = false;
    if (mqtt.connected())
    {
      const std::string availability = std::string("availability/") + network.control_id;
      if (!mqtt.publish(availability.c_str(), "offline", true))
        Serial.println("Failed to publish offline availability");
      mqtt.disconnect();
    }
    Serial.println("Connection lost; motor stopped");
  }
  reconnect();
  if (mqtt.connected())
  {
    was_connected = true;
    mqtt.loop();
    AudioResult result{};
    while (hardware.soundResult(result))
      sendResult(result.command_id, result.function, result.ok, result.error);
    if (millis() - last_report >= 5000)
      report();
  }
  else
  {
    AudioResult discarded{};
    while (hardware.soundResult(discarded)) {}
  }
}

void TrainExample::report()
{
  StaticJsonDocument<1536> doc;
  doc["id"] = network.control_id;
  JsonObject device = doc.createNestedArray("devices").createNestedObject();
  device["id"] = network.device_id;
  JsonArray capabilities = device.createNestedArray("capabilities");
  for (const char *name : {"train", "light", "light", "player"})
  {
    JsonObject capability = capabilities.createNestedObject();
    capability["type"] = name;
    capability["value"] = "";
  }
  capabilities[1]["value"] = "fwd";
  capabilities[2]["value"] = "rev";
  capabilities[0]["id"] = "motor";
  capabilities[1]["id"] = "light:fwd";
  capabilities[2]["id"] = "light:rev";
  capabilities[3]["id"] = "sound";
  for (size_t i = 0; i < capabilities.size(); ++i)
  {
    capabilities[i].createNestedArray("operations");
    capabilities[i].createNestedObject("parameters");
  }
  capabilities[0]["operations"].add("move_forward");
  capabilities[0]["operations"].add("move_backward");
  capabilities[0]["operations"].add("break");
  capabilities[0]["parameters"]["speed"]["minimum"] = 0;
  capabilities[0]["parameters"]["speed"]["maximum"] = 100;
  for (size_t i : {1u, 2u})
  {
    capabilities[i]["operations"].add("on");
    capabilities[i]["operations"].add("off");
  }
  capabilities[3]["operations"].add("play_id");
  capabilities[3]["operations"].add("play_url");
  capabilities[3]["operations"].add("stop_play");
  JsonArray sounds = capabilities[3]["parameters"].createNestedArray("soundIds");
  sounds.add("tone");
  sounds.add("sample");
  char output[1536];
  const std::string report_topic = std::string("report/") + network.control_id;
  if (doc.overflowed() || measureJson(doc) >= sizeof(output) ||
      serializeJson(doc, output, sizeof(output)) == 0 || !mqtt.publish(report_topic.c_str(), output))
    Serial.println("Failed to publish report");
  last_report = millis();
}

void TrainExample::onMessage(char *topic, byte *payload, unsigned int length)
{
  if (std::strcmp(topic, network.device_id) != 0)
    return;
  StaticJsonDocument<3072> input;
  const auto error = deserializeJson(input, payload, length);
  if (error)
  {
    Serial.printf("Invalid command JSON: %s\n", error.c_str());
    return;
  }
  const char *type = input["discriminator"] | "";
  const char *function = input["function"] | "";
  const char *command_id = input["commandId"] | "";
  const char *capability_id = input["capabilityId"] | "";
    Serial.printf("type %s\n", type);
    Serial.printf("function %s\n", function);
    Serial.printf("command_id %s\n", command_id);
    Serial.printf("capability_id %s\n", capability_id);
    Serial.printf("payload %.*s\n", length, payload);
  if (!iotrains::validCommandId(command_id))
  {
    Serial.println("Command has no valid commandId");
    return;
  }
  bool ok = false;
  bool train_command = false;
  int commanded_speed = 0;
  const char *direction = "stop";
  const char *description = "Unsupported or invalid command";
  if (!hardware_ready)
    description = "Hardware initialization failed";
  else if (std::strcmp(type, "TrainCommand") == 0 && std::strcmp(capability_id, "motor") == 0)
  {
    train_command = true;
    if (std::strcmp(function, "break") == 0)
    {
      ok = iotrains::applyMotor(iotrains::MotorAction::Stop, 0,
                                [&](int speed) { hardware.motor(speed); });
    }
    else if (input["speed"].is<int>() &&
             (std::strcmp(function, "move_forward") == 0 || std::strcmp(function, "move_backward") == 0))
    {
      int speed = input["speed"].as<int>();
      if (speed >= 0 && speed <= 100)
      {
        bool forward = std::strcmp(function, "move_forward") == 0;
        ok = iotrains::applyMotor(forward ? iotrains::MotorAction::Forward : iotrains::MotorAction::Backward,
                                 speed, [&](int value) { hardware.motor(value); });
        commanded_speed = speed;
        direction = forward ? "forward" : "backward";
      }
    }
  }
  else if (std::strcmp(type, "LightCommand") == 0)
  {
    const char *name = input["name"] | "";
    if (((std::strcmp(name, "fwd") == 0 && std::strcmp(capability_id, "light:fwd") == 0) ||
         (std::strcmp(name, "rev") == 0 && std::strcmp(capability_id, "light:rev") == 0)) &&
        (std::strcmp(function, "on") == 0 || std::strcmp(function, "off") == 0))
    {
      ok = iotrains::applySwitch(std::strcmp(function, "on") == 0 ? iotrains::SwitchAction::On : iotrains::SwitchAction::Off,
                                 [&](bool on) { return hardware.light(std::strcmp(name, "fwd") == 0, on); });
      if (!ok) description = "LED driver update failed";
    }
  }
  else if (std::strcmp(type, "Mp3Command") == 0 && std::strcmp(capability_id, "sound") == 0)
  {
    const char *url = input["url"] | "";
    const bool valid = (std::strcmp(function, "play_id") == 0 &&
                        (std::strcmp(url, "tone") == 0 || std::strcmp(url, "sample") == 0)) ||
                       (std::strcmp(function, "play_url") == 0 &&
                        (std::strncmp(url, "http://", 7) == 0 || std::strncmp(url, "https://", 8) == 0)) ||
                       (std::strcmp(function, "stop_play") == 0 && !*url);
    if (valid && hardware.sound(function, url, command_id))
      return;
    if (valid) description = "Sound queue is full";
  }

  sendResult(command_id, function, ok, description, train_command, commanded_speed, direction);
}

void TrainExample::sendResult(const char *command_id, const char *function, bool ok,
                              const char *description, bool train_command,
                              int commanded_speed, const char *direction)
{
  StaticJsonDocument<384> state;
  state["id"] = network.device_id;
  state["discriminator"] = train_command && ok ? "TrainState" : "State";
  state["ok"] = ok;
  state["command"]["function"] = function;
  if (train_command && ok)
  {
    state["speed"] = commanded_speed;
    state["direction"] = direction;
  }
  if (!ok) state["description"] = description;
  char output[384];
  const std::string state_topic = std::string("state/") + network.device_id;
  if (state.overflowed() || measureJson(state) >= sizeof(output) ||
      serializeJson(state, output, sizeof(output)) == 0 || !mqtt.publish(state_topic.c_str(), output))
    Serial.println("Failed to publish command state");

  StaticJsonDocument<256> ack;
  ack["deviceId"] = network.device_id;
  ack["commandId"] = command_id;
  ack["ok"] = ok;
  if (!ok) ack["error"] = description;
  char ack_output[256];
  const std::string ack_topic = std::string("ack/") + network.device_id;
  if (ack.overflowed() || measureJson(ack) >= sizeof(ack_output) ||
      serializeJson(ack, ack_output, sizeof(ack_output)) == 0 || !mqtt.publish(ack_topic.c_str(), ack_output))
    Serial.println("Failed to publish command acknowledgement");
}
