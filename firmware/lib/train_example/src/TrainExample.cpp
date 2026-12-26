#include "TrainExample.h"
#include <ArduinoJson.h>
#include <Capabilities.h>
#include <Update.h>
#include <cerrno>
#include <cstring>
#include <string>
#include <algorithm>

#ifndef TRAIN_AUDIO_TRANSFER_PATH
#define TRAIN_AUDIO_TRANSFER_PATH "/littlefs/.transfer.mp3"
#endif

namespace
{
constexpr char temporary_path[] = "/.transfer.mp3";
constexpr size_t filesystem_reserve = 64 * 1024;
constexpr unsigned long transfer_timeout_ms = 15000;
constexpr uint32_t max_firmware_size = 2 * 1024 * 1024;

bool validSoundName(const char *name)
{
  const size_t length = std::strlen(name);
  if (length < 5 || length > max_sound_filename_length || name[0] == '.' ||
      std::strcmp(name + length - 4, ".mp3") != 0) return false;
  for (size_t i = 0; i < length; ++i)
  {
    const char c = name[i];
    if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
          (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.'))
      return false;
  }
  return true;
}
}

TrainExample::TrainExample(TrainHardware &hardware, const TrainNetwork &network)
    : hardware(hardware), network(network), mqtt(wifi) {}

void TrainExample::begin()
{
  filesystem_ready = LittleFS.begin(false);
  if (filesystem_ready)
  {
    LittleFS.remove(temporary_path);
    catalogSounds();
  }
  else
    Serial.println("LittleFS mount failed; back up existing files before uploading a LittleFS filesystem image");
  hardware_ready = hardware.begin();
  if (!hardware_ready)
    Serial.println("Hardware initialization failed");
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
  const std::string audio_topic = std::string("audio/") + network.device_id;
  const std::string firmware_topic = std::string("firmware/") + network.device_id;
  const std::string file_ack_topic = std::string("fileack/") + network.device_id;
  if (!mqtt.subscribe(network.device_id) || !mqtt.subscribe(audio_topic.c_str()) ||
      !mqtt.subscribe(firmware_topic.c_str()) || !mqtt.subscribe(file_ack_topic.c_str()))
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
    cancelTransfer("Connection lost", false);
    cancelFirmware("Connection lost", false);
    cancelOutgoing("Connection lost", false);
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
    if (transfer_id[0] && millis() - transfer_activity >= transfer_timeout_ms)
      cancelTransfer("Transfer timed out", true);
    if (firmware_id[0] && millis() - firmware_activity >= transfer_timeout_ms)
      cancelFirmware("Transfer timed out", true);
    if (outgoing_id[0] && millis() - outgoing_activity >= transfer_timeout_ms)
      cancelOutgoing("File retrieval timed out", true);
    mqtt.loop();
    AudioResult result{};
    while (hardware.soundResult(result))
    {
      if (result.ok && std::strcmp(result.function, "delete_file") == 0)
      {
        catalogSounds();
        report();
      }
      sendResult(result.command_id, result.function, result.ok, result.error);
    }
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
  auto &doc = report_document;
  doc.clear();
  doc["id"] = network.control_id;
  JsonObject device = doc.createNestedArray("devices").createNestedObject();
  device["id"] = network.device_id;
  device["category"] = "train";
  JsonArray capabilities = device.createNestedArray("capabilities");
  for (const char *name : {"train", "light", "light", "player", "ota"})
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
  capabilities[4]["id"] = "ota";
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
  capabilities[3]["operations"].add("save_file");
  capabilities[3]["operations"].add("get_file");
  capabilities[3]["operations"].add("delete_file");
  JsonArray sounds = capabilities[3]["parameters"].createNestedArray("soundIds");
  for (size_t i = 0; i < sound_count; ++i) sounds.add(this->sounds[i]);
  capabilities[4]["operations"].add("update");
  capabilities[4]["parameters"]["transport"] = "mqtt";
  capabilities[4]["parameters"]["maximumSize"] = max_firmware_size;
  auto &output = report_output;
  const std::string report_topic = std::string("report/") + network.control_id;
  if (doc.overflowed() || measureJson(doc) >= sizeof(output) ||
      serializeJson(doc, output, sizeof(output)) == 0 || !mqtt.publish(report_topic.c_str(), output))
    Serial.println("Failed to publish report");
  last_report = millis();
}

void TrainExample::catalogSounds()
{
  sound_count = 0;
  File root = LittleFS.open("/");
  if (!root || !root.isDirectory())
  {
    Serial.println("Cannot read sound catalog");
    return;
  }
  for (File file = root.openNextFile(); file; file = root.openNextFile())
  {
    const char *name = file.path();
    while (*name == '/') ++name;
    if (!file.isDirectory() && validSoundName(name) && sound_count < max_sounds)
      std::strcpy(sounds[sound_count++], name);
    file.close();
  }
}

bool TrainExample::knownSound(const char *name) const
{
  for (size_t i = 0; i < sound_count; ++i)
    if (std::strcmp(sounds[i], name) == 0) return true;
  return false;
}

void TrainExample::audioAck(const char *id, uint32_t offset, const char *error)
{
  transferAck("audioack/", id, offset, error);
}

void TrainExample::transferAck(const char *topic_prefix, const char *id, uint32_t offset, const char *error)
{
  StaticJsonDocument<256> ack;
  ack["commandId"] = id;
  ack["offset"] = offset;
  ack["ok"] = error == nullptr;
  if (error) ack["error"] = error;
  char output[256];
  const std::string topic = std::string(topic_prefix) + network.device_id;
  if (serializeJson(ack, output, sizeof(output)) == 0 || !mqtt.publish(topic.c_str(), output))
    Serial.println("Failed to publish transfer acknowledgement");
}

void TrainExample::cancelTransfer(const char *error, bool notify)
{
  if (!transfer_id[0]) return;
  if (notify) audioAck(transfer_id, transfer_offset, error);
  if (transfer_file) std::fclose(transfer_file);
  transfer_file = nullptr;
  LittleFS.remove(temporary_path);
  transfer_id[0] = '\0';
  transfer_name[0] = '\0';
  transfer_size = transfer_offset = 0;
}

void TrainExample::audioMessage(byte *payload, unsigned int length)
{
  if (!length)
  {
    cancelTransfer("Malformed audio frame", true);
    return;
  }
  if (payload[0] == 'B')
  {
    StaticJsonDocument<256> start;
    if (deserializeJson(start, payload + 1, length - 1))
    {
      cancelTransfer("Malformed audio start", true);
      return;
    }
    const char *id = start["commandId"] | "";
    if (!iotrains::validCommandId(id)) return;
    if (firmware_id[0] || transfer_id[0] || outgoing_id[0] || hardware.temporarySoundBusy())
    {
      audioAck(id, 0, "Audio transfer or playback busy");
      return;
    }
    if (!filesystem_ready || !hardware_ready)
    {
      audioAck(id, 0, "Audio unavailable");
      return;
    }
    if (!start["size"].is<uint32_t>() || start["size"].as<uint32_t>() == 0)
    {
      audioAck(id, 0, "Invalid audio size");
      return;
    }
    const char *function = start["function"] | "play_url";
    const char *name = start["name"] | "";
    const bool save = std::strcmp(function, "save_file") == 0;
    if ((!save && std::strcmp(function, "play_url") != 0) || (save && !validSoundName(name)))
    {
      audioAck(id, 0, "Invalid audio operation or filename");
      return;
    }
    const std::string destination = std::string("/") + name;
    if (save && (LittleFS.exists(destination.c_str()) || sound_count >= max_sounds))
    {
      audioAck(id, 0, "File already exists or sound catalog is full");
      return;
    }
    const uint32_t size = start["size"].as<uint32_t>();
    const size_t total = LittleFS.totalBytes(), used = LittleFS.usedBytes();
    if (used > total || total - used < filesystem_reserve ||
        size > total - used - filesystem_reserve)
    {
      audioAck(id, 0, "Insufficient filesystem space");
      return;
    }
    transfer_file = std::fopen(TRAIN_AUDIO_TRANSFER_PATH, "wb");
    if (!transfer_file)
    {
      audioAck(id, 0, "Cannot create audio file");
      return;
    }
    std::strcpy(transfer_id, id);
    transfer_size = size;
    transfer_offset = 0;
    transfer_activity = millis();
    std::strcpy(transfer_name, save ? name : "");
    audioAck(transfer_id, 0);
    return;
  }

  if (length < 37)
  {
    cancelTransfer("Malformed audio frame", true);
    return;
  }
  char id[37]{};
  std::memcpy(id, payload + 1, 36);
  if (!iotrains::validCommandId(id))
  {
    cancelTransfer("Malformed audio command ID", true);
    return;
  }
  if (!transfer_id[0] || std::strcmp(id, transfer_id) != 0)
  {
    audioAck(id, 0, "No matching audio transfer");
    return;
  }
  if (payload[0] == 'X' && length == 37)
  {
    cancelTransfer("Transfer aborted", false);
    return;
  }
  if (payload[0] == 'D' && length >= 42 && length <= 41 + 2048)
  {
    const uint32_t offset = (uint32_t(payload[37]) << 24) | (uint32_t(payload[38]) << 16) |
                            (uint32_t(payload[39]) << 8) | uint32_t(payload[40]);
    const size_t count = length - 41;
    if (offset != transfer_offset || count > transfer_size - transfer_offset)
    {
      cancelTransfer("Invalid audio offset or length", true);
      return;
    }
    const size_t written = std::fwrite(payload + 41, 1, count, transfer_file);
    if (written != count)
    {
      Serial.printf("Audio file write failed at %u (%u of %u bytes): %s\n",
                    transfer_offset, static_cast<unsigned>(written),
                    static_cast<unsigned>(count), std::strerror(errno));
      cancelTransfer("Audio file write failed", true);
      return;
    }
    if (std::fflush(transfer_file) != 0)
    {
      Serial.printf("Audio file flush failed at %u: %s\n", transfer_offset, std::strerror(errno));
      cancelTransfer("Audio file write failed", true);
      return;
    }
    transfer_offset += count;
    transfer_activity = millis();
    audioAck(transfer_id, transfer_offset);
    return;
  }
  if (payload[0] == 'E' && length == 37)
  {
    const bool save = transfer_name[0] != '\0';
    const char *operation = save ? "save_file" : "play_url";
    if (transfer_offset != transfer_size)
    {
      cancelTransfer("Incomplete audio transfer", true);
      sendResult(id, operation, false, "Incomplete audio transfer");
      return;
    }
    bool complete = true;
    if (std::fflush(transfer_file) != 0)
    {
      Serial.printf("Audio file final flush failed: %s\n", std::strerror(errno));
      complete = false;
    }
    if (std::fclose(transfer_file) != 0)
    {
      Serial.printf("Audio file close failed: %s\n", std::strerror(errno));
      complete = false;
    }
    transfer_file = nullptr;
    File check = LittleFS.open(temporary_path, FILE_READ);
    if (!check)
    {
      Serial.println("Cannot reopen transferred audio file");
      complete = false;
    }
    else if (check.size() != transfer_size)
    {
      Serial.printf("Transferred audio size mismatch: %u instead of %u\n",
                    static_cast<unsigned>(check.size()), transfer_size);
      complete = false;
    }
    check.close();
    char command_id[37];
    std::strcpy(command_id, transfer_id);
    transfer_id[0] = '\0';
    transfer_offset = transfer_size = 0;
    if (save)
    {
      const std::string destination = std::string("/") + transfer_name;
      transfer_name[0] = '\0';
      const bool saved = complete && !LittleFS.exists(destination.c_str()) &&
                         LittleFS.rename(temporary_path, destination.c_str());
      if (!saved) LittleFS.remove(temporary_path);
      if (saved) { catalogSounds(); report(); }
      sendResult(command_id, "save_file", saved, "Could not save audio file");
    }
    else if (!complete || !hardware.sound("play_url", temporary_path, command_id))
    {
      LittleFS.remove(temporary_path);
      sendResult(command_id, "play_url", false, complete ? "Sound queue is full" : "Audio file write failed");
    }
    return;
  }
  cancelTransfer("Malformed audio frame", true);
}

void TrainExample::cancelOutgoing(const char *error, bool notify)
{
  if (!outgoing_id[0]) return;
  char id[37];
  std::strcpy(id, outgoing_id);
  outgoing_file.close();
  outgoing_id[0] = '\0';
  outgoing_size = outgoing_offset = 0;
  if (notify) sendResult(id, "get_file", false, error);
}

void TrainExample::sendFileFrame()
{
  size_t length = 37;
  outgoing_frame[0] = outgoing_stage;
  std::memcpy(outgoing_frame + 1, outgoing_id, 36);
  if (outgoing_stage == 'B')
  {
    StaticJsonDocument<256> start;
    start["commandId"] = outgoing_id;
    start["name"] = outgoing_name;
    start["size"] = outgoing_size;
    length = 1 + serializeJson(start, reinterpret_cast<char *>(outgoing_frame + 1), sizeof(outgoing_frame) - 1);
  }
  else if (outgoing_stage == 'D')
  {
    const size_t count = std::min(size_t(2048), size_t(outgoing_size - outgoing_offset));
    for (int i = 0; i < 4; ++i) outgoing_frame[37 + i] = outgoing_offset >> (24 - 8 * i);
    if (outgoing_file.read(outgoing_frame + 41, count) != count)
    {
      cancelOutgoing("Could not read audio file", true);
      return;
    }
    length = 41 + count;
    outgoing_offset += count;
  }
  const std::string topic = std::string("file/") + network.device_id;
  outgoing_activity = millis();
  if (!mqtt.publish(topic.c_str(), outgoing_frame, static_cast<unsigned>(length)))
    cancelOutgoing("Could not publish audio file", true);
}

void TrainExample::fileAck(byte *payload, unsigned int length)
{
  if (!outgoing_id[0]) return;
  StaticJsonDocument<256> ack;
  if (deserializeJson(ack, payload, length))
  {
    cancelOutgoing("Malformed file acknowledgement", true);
    return;
  }
  const char *id = ack["commandId"] | "";
  if (std::strcmp(id, outgoing_id) != 0) return;
  if (!ack["ok"].is<bool>() || !ack["ok"].as<bool>() ||
      !ack["offset"].is<uint32_t>() || ack["offset"].as<uint32_t>() != outgoing_offset)
  {
    cancelOutgoing("Server rejected file transfer", true);
    return;
  }
  if (outgoing_stage == 'E')
  {
    char command_id[37];
    std::strcpy(command_id, outgoing_id);
    cancelOutgoing("", false);
    sendResult(command_id, "get_file", true, "");
    return;
  }
  outgoing_stage = outgoing_offset < outgoing_size ? 'D' : 'E';
  sendFileFrame();
}

void TrainExample::firmwareAck(const char *id, uint32_t offset, const char *error)
{
  transferAck("firmwareack/", id, offset, error);
}

void TrainExample::cancelFirmware(const char *error, bool notify)
{
  if (!firmware_id[0]) return;
  if (notify) firmwareAck(firmware_id, firmware_offset, error);
  Update.abort();
  firmware_id[0] = '\0';
  firmware_size = firmware_offset = 0;
}

void TrainExample::firmwareMessage(byte *payload, unsigned int length)
{
  if (!length)
  {
    cancelFirmware("Malformed firmware frame", true);
    return;
  }
  if (payload[0] == 'B')
  {
    StaticJsonDocument<256> start;
    if (deserializeJson(start, payload + 1, length - 1))
    {
      cancelFirmware("Malformed firmware start", true);
      return;
    }
    const char *id = start["commandId"] | "";
    if (!iotrains::validCommandId(id)) return;
    if (firmware_id[0])
    {
      firmwareAck(id, 0, "Firmware update busy");
      return;
    }
    if (!hardware_ready)
    {
      firmwareAck(id, 0, "Hardware unavailable");
      return;
    }
    if (!start["size"].is<uint32_t>() || start["size"].as<uint32_t>() == 0 ||
        start["size"].as<uint32_t>() > max_firmware_size)
    {
      firmwareAck(id, 0, "Invalid firmware size");
      return;
    }
    hardware.motor(0);
    hardware.stopSound();
    cancelTransfer("Firmware update started", true);
    cancelOutgoing("Firmware update started", true);
    const uint32_t size = start["size"].as<uint32_t>();
    if (!Update.begin(size, U_FLASH))
    {
      Serial.printf("Firmware update begin failed: %s\n", Update.errorString());
      firmwareAck(id, 0, "Cannot start firmware update");
      return;
    }
    std::strcpy(firmware_id, id);
    firmware_size = size;
    firmware_offset = 0;
    firmware_activity = millis();
    firmwareAck(id, 0);
    return;
  }
  if (length < 37)
  {
    cancelFirmware("Malformed firmware frame", true);
    return;
  }
  char id[37]{};
  std::memcpy(id, payload + 1, 36);
  if (!iotrains::validCommandId(id))
  {
    cancelFirmware("Malformed firmware command ID", true);
    return;
  }
  if (!firmware_id[0] || std::strcmp(id, firmware_id) != 0)
  {
    firmwareAck(id, 0, "No matching firmware transfer");
    return;
  }
  if (payload[0] == 'X' && length == 37)
  {
    cancelFirmware("Transfer aborted", false);
    return;
  }
  if (payload[0] == 'D' && length >= 42 && length <= 41 + 2048)
  {
    const uint32_t offset = (uint32_t(payload[37]) << 24) | (uint32_t(payload[38]) << 16) |
                            (uint32_t(payload[39]) << 8) | uint32_t(payload[40]);
    const size_t count = length - 41;
    if (offset != firmware_offset || count > firmware_size - firmware_offset)
    {
      cancelFirmware("Invalid firmware offset or length", true);
      return;
    }
    if (Update.write(payload + 41, count) != count)
    {
      Serial.printf("Firmware write failed: %s\n", Update.errorString());
      cancelFirmware("Firmware write failed", true);
      return;
    }
    firmware_offset += count;
    firmware_activity = millis();
    firmwareAck(id, firmware_offset);
    return;
  }
  if (payload[0] == 'E' && length == 37)
  {
    if (firmware_offset != firmware_size)
    {
      cancelFirmware("Incomplete firmware transfer", false);
      sendResult(id, "update", false, "Incomplete firmware transfer");
      return;
    }
    if (!Update.end())
    {
      Serial.printf("Firmware validation failed: %s\n", Update.errorString());
      cancelFirmware("Firmware validation failed", false);
      sendResult(id, "update", false, "Firmware validation failed");
      return;
    }
    firmware_id[0] = '\0';
    firmware_size = firmware_offset = 0;
    sendResult(id, "update", true, "");
    delay(250);
    ESP.restart();
    return;
  }
  cancelFirmware("Malformed firmware frame", true);
}

void TrainExample::onMessage(char *topic, byte *payload, unsigned int length)
{
  const std::string audio_topic = std::string("audio/") + network.device_id;
  const std::string firmware_topic = std::string("firmware/") + network.device_id;
  const std::string file_ack_topic = std::string("fileack/") + network.device_id;
  if (file_ack_topic == topic)
  {
    fileAck(payload, length);
    return;
  }
  if (firmware_topic == topic)
  {
    firmwareMessage(payload, length);
    return;
  }
  if (audio_topic == topic)
  {
    audioMessage(payload, length);
    return;
  }
  if (std::strcmp(topic, network.device_id) != 0)
    return;
  onCommand(payload, length);
}

void TrainExample::onCommand(byte *payload, unsigned int length)
{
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
  char stable_command_id[37];
  std::strcpy(stable_command_id, command_id);
  command_id = stable_command_id;
  bool ok = false;
  bool train_command = false;
  int commanded_speed = 0;
  const char *direction = "stop";
  const char *description = "Unsupported or invalid command";
  if (firmware_id[0])
    description = "Firmware update in progress";
  else if (!hardware_ready)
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
  else if (std::strcmp(type, "FileCommand") == 0 && std::strcmp(capability_id, "sound") == 0 &&
           std::strcmp(function, "delete_file") == 0)
  {
    const char *name = input["name"] | "";
    if (!filesystem_ready || !validSoundName(name))
      description = "Invalid audio filename or filesystem unavailable";
    else if (outgoing_id[0] || transfer_id[0])
      description = "File transfer busy";
    else
    {
      const std::string path = std::string("/") + name;
      if (!LittleFS.exists(path.c_str()))
        description = "Audio file not found";
      else if (hardware.sound("delete_file", path.c_str(), command_id))
        return;
      else
        description = "Sound queue is full";
    }
  }
  else if (std::strcmp(type, "FileCommand") == 0 && std::strcmp(capability_id, "sound") == 0 &&
           std::strcmp(function, "get_file") == 0)
  {
    const char *name = input["name"] | "";
    if (!filesystem_ready || !validSoundName(name))
      description = "Invalid audio filename or filesystem unavailable";
    else if (outgoing_id[0] || transfer_id[0])
      description = "File transfer busy";
    else
    {
      const std::string path = std::string("/") + name;
      outgoing_file = LittleFS.open(path.c_str(), FILE_READ);
      if (!outgoing_file || outgoing_file.isDirectory() || outgoing_file.size() == 0 ||
          outgoing_file.size() > 32u * 1024u * 1024u)
      {
        outgoing_file.close();
        description = "Audio file not found or invalid";
      }
      else
      {
        std::strcpy(outgoing_id, command_id);
        std::strcpy(outgoing_name, name);
        outgoing_size = outgoing_file.size();
        outgoing_offset = 0;
        outgoing_stage = 'B';
        sendFileFrame();
        return;
      }
    }
  }
  else if (std::strcmp(type, "Mp3Command") == 0 && std::strcmp(capability_id, "sound") == 0)
  {
    const char *url = input["url"] | "";
    const bool valid = (std::strcmp(function, "play_id") == 0 && knownSound(url)) ||
                       (std::strcmp(function, "stop_play") == 0 && !*url);
    char path[max_sound_filename_length + 2]{};
    const char *sound_path = url;
    if (std::strcmp(function, "play_id") == 0 && valid)
    {
      path[0] = '/';
      std::strcpy(path + 1, url);
      sound_path = path;
    }
    if (valid && std::strcmp(function, "stop_play") == 0)
      cancelTransfer("Playback stopped", true);
    if (valid && hardware.sound(function, sound_path, command_id))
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
