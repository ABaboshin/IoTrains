#include "TrainExample.h"
#include <ArduinoJson.h>
#include <cstring>

TrainExample::TrainExample(TrainHardware &hardware, const TrainNetwork &network)
    : hardware(hardware), network(network), mqtt(wifi) {}

void TrainExample::begin()
{
  hardware_ready = hardware.begin();
  if (!hardware_ready)
    Serial.println("Hardware initialization failed; commands will be rejected");
  WiFi.mode(WIFI_STA);
  WiFi.begin(network.wifi_ssid, network.wifi_password);
  mqtt.setServer(network.mqtt_host, 1883);
  if (!mqtt.setBufferSize(2048))
    Serial.println("Failed to allocate MQTT buffer");
  mqtt.setCallback([this](char *topic, byte *payload, unsigned int length) {
    onMessage(topic, payload, length);
  });
}

void TrainExample::reconnect()
{
  if (WiFi.status() != WL_CONNECTED || mqtt.connected())
    return;
  if (millis() - last_attempt < 5000)
    return;
  last_attempt = millis();
  if (!mqtt.connect(network.control_id, network.mqtt_user, network.mqtt_password))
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
  report();
}

void TrainExample::loop()
{
  if (was_connected && (WiFi.status() != WL_CONNECTED || !mqtt.connected()))
  {
    hardware.motor(0);
    was_connected = false;
    Serial.println("Connection lost; motor stopped");
  }
  reconnect();
  if (mqtt.connected())
  {
    was_connected = true;
    mqtt.loop();
    if (millis() - last_report >= 5000)
      report();
  }
}

void TrainExample::report()
{
  StaticJsonDocument<768> doc;
  doc["id"] = network.control_id;
  JsonObject device = doc.createNestedArray("devices").createNestedObject();
  device["id"] = network.device_id;
  JsonArray capabilities = device.createNestedArray("capabilities");
  for (const char *name : {"train", "light", "light", "player", "play_id"})
  {
    JsonObject capability = capabilities.createNestedObject();
    capability["type"] = name;
    capability["value"] = "";
  }
  capabilities[1]["value"] = "fwd";
  capabilities[2]["value"] = "rev";
  capabilities[4]["value"] = "tone";
  char output[768];
  if (doc.overflowed() || measureJson(doc) >= sizeof(output) ||
      serializeJson(doc, output, sizeof(output)) == 0 || !mqtt.publish("report", output))
    Serial.println("Failed to publish report");
  last_report = millis();
}

void TrainExample::onMessage(char *topic, byte *payload, unsigned int length)
{
  if (std::strcmp(topic, network.device_id) != 0)
    return;
  StaticJsonDocument<512> input;
  const auto error = deserializeJson(input, payload, length);
  if (error)
  {
    Serial.printf("Invalid command JSON: %s\n", error.c_str());
    return;
  }
  const char *type = input["discriminator"] | "";
  const char *function = input["function"] | "";
  bool ok = false;
  bool train_command = false;
  int commanded_speed = 0;
  const char *direction = "stop";
  const char *description = "Unsupported or invalid command";
  if (!hardware_ready)
    description = "Hardware initialization failed";
  else if (std::strcmp(type, "TrainCommand") == 0)
  {
    train_command = true;
    if (std::strcmp(function, "break") == 0)
    {
      hardware.motor(0);
      ok = true;
    }
    else if (input["speed"].is<int>() &&
             (std::strcmp(function, "move_forward") == 0 || std::strcmp(function, "move_backward") == 0))
    {
      int speed = input["speed"].as<int>();
      if (speed >= 0 && speed <= 100)
      {
        bool forward = std::strcmp(function, "move_forward") == 0;
        hardware.motor(forward ? speed : -speed);
        commanded_speed = speed;
        direction = forward ? "forward" : "backward";
        ok = true;
      }
    }
  }
  else if (std::strcmp(type, "LightCommand") == 0)
  {
    const char *name = input["name"] | "";
    if ((std::strcmp(name, "fwd") == 0 || std::strcmp(name, "rev") == 0) &&
        (std::strcmp(function, "on") == 0 || std::strcmp(function, "off") == 0))
    {
      ok = hardware.light(std::strcmp(name, "fwd") == 0, std::strcmp(function, "on") == 0);
      if (!ok) description = "LED driver update failed";
    }
  }
  else if (std::strcmp(type, "Mp3Command") == 0 &&
           std::strcmp(function, "play_id") == 0 &&
           std::strcmp(input["url"] | "", "tone") == 0)
  {
    ok = hardware.sound();
    if (!ok) description = "Sound output failed";
  }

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
  if (state.overflowed() || measureJson(state) >= sizeof(output) ||
      serializeJson(state, output, sizeof(output)) == 0 || !mqtt.publish("state", output))
    Serial.println("Failed to publish command state");
}
