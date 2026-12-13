#pragma once

#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>

class TrainHardware
{
public:
  virtual ~TrainHardware() = default;
  virtual bool begin() = 0;
  virtual void motor(int speed) = 0;
  virtual bool light(bool forward, bool on) = 0;
  virtual bool sound() = 0;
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
};

class TrainExample
{
public:
  TrainExample(TrainHardware &hardware, const TrainNetwork &network);
  void begin();
  void loop();

private:
  void onMessage(char *topic, byte *payload, unsigned int length);
  void report();
  void reconnect();
  TrainHardware &hardware;
  TrainNetwork network;
  WiFiClient wifi;
  PubSubClient mqtt;
  unsigned long last_attempt = 0;
  unsigned long last_report = 0;
  bool hardware_ready = false;
  bool was_connected = false;
};
