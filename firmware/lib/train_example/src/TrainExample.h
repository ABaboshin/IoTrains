#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <LittleFS.h>
#include <cstdio>
#include "AudioResult.h"

class TrainHardware
{
public:
  virtual ~TrainHardware() = default;
  virtual bool begin() = 0;
  virtual void motor(int speed) = 0;
  virtual bool light(bool forward, bool on) = 0;
  virtual bool sound(const char *function, const char *url, const char *command_id) = 0;
  virtual bool soundResult(AudioResult &result) = 0;
  virtual void stopSound() = 0;
  virtual bool temporarySoundBusy() const { return false; }
};

class TrainMotor
{
public:
  TrainMotor(int pin_a, int pin_b, int channel_a, int channel_b)
      : pin_a(pin_a), pin_b(pin_b), channel_a(channel_a), channel_b(channel_b) {}

  bool begin()
  {
    if (ledcSetup(channel_a, 2500, 8) == 0 || ledcSetup(channel_b, 2500, 8) == 0)
    {
      Serial.println("Motor PWM setup failed");
      return false;
    }
    ledcAttachPin(pin_a, channel_a);
    ledcAttachPin(pin_b, channel_b);
    ledcWrite(channel_a, 0);
    ledcWrite(channel_b, 0);
    return true;
  }

  void set(int speed)
  {
    // Disable both inputs before changing direction.
    ledcWrite(channel_a, 0);
    ledcWrite(channel_b, 0);
    if (speed > 0) ledcWrite(channel_a, speed * 255 / 100);
    if (speed < 0) ledcWrite(channel_b, -speed * 255 / 100);
  }

private:
  int pin_a, pin_b, channel_a, channel_b;
};

struct TrainNetwork
{
  const char *wifi_ssid;
  const char *wifi_password;
  const char *mqtt_host;
  const char *mqtt_user;
  const char *mqtt_password;
  const char *control_id;
  const char *device_id;
  const char *audio_ca_cert = nullptr;
};

class TrainExample
{
public:
  TrainExample(TrainHardware &hardware, const TrainNetwork &network);
  void begin();
  void loop();

private:
  void onMessage(char *topic, byte *payload, unsigned int length);
  void onCommand(byte *payload, unsigned int length);
  void report();
  void reconnect();
  void audioMessage(byte *payload, unsigned int length);
  void audioAck(const char *id, uint32_t offset, const char *error = nullptr);
  void transferAck(const char *topic_prefix, const char *id, uint32_t offset, const char *error);
  void cancelTransfer(const char *error, bool notify);
  void firmwareMessage(byte *payload, unsigned int length);
  void firmwareAck(const char *id, uint32_t offset, const char *error = nullptr);
  void cancelFirmware(const char *error, bool notify);
  void catalogSounds();
  void fileAck(byte *payload, unsigned int length);
  void sendFileFrame();
  void cancelOutgoing(const char *error, bool notify);
  bool knownSound(const char *name) const;
  void sendResult(const char *command_id, const char *function, bool ok,
                  const char *description, bool train_command = false,
                  int commanded_speed = 0, const char *direction = "stop");
  TrainHardware &hardware;
  TrainNetwork network;
  WiFiClient wifi;
  PubSubClient mqtt;
  unsigned long last_attempt = 0;
  unsigned long last_report = 0;
  bool hardware_ready = false;
  bool network_ready = false;
  bool was_connected = false;
  bool filesystem_ready = false;
  StaticJsonDocument<3072> report_document;
  char report_output[3072]{};
  static constexpr size_t max_sounds = 16;
  char sounds[max_sounds][max_sound_filename_length + 1]{};
  size_t sound_count = 0;
  FILE *transfer_file = nullptr;
  char transfer_id[37]{};
  uint32_t transfer_size = 0;
  uint32_t transfer_offset = 0;
  unsigned long transfer_activity = 0;
  char transfer_name[max_sound_filename_length + 1]{};
  File outgoing_file;
  char outgoing_id[37]{};
  char outgoing_name[max_sound_filename_length + 1]{};
  uint32_t outgoing_size = 0;
  uint32_t outgoing_offset = 0;
  unsigned long outgoing_activity = 0;
  char outgoing_stage = 'B';
  uint8_t outgoing_frame[41 + 2048]{};
  char firmware_id[37]{};
  uint32_t firmware_size = 0;
  uint32_t firmware_offset = 0;
  unsigned long firmware_activity = 0;
};
