#include <Arduino.h>
#include <old.h>
#include <TrainExample.h>
#include <Tlc5940.h>

namespace pins = iotrains_config::old_board;

class OldHardware : public TrainHardware
{
  TrainMotor drive{pins::motor::input_a_gpio, pins::motor::input_b_gpio,
                   pins::motor::input_a_ledc_channel, pins::motor::input_b_ledc_channel};
  Tlc5940 lights;

public:
  bool begin() override
  {
    if (!drive.begin()) return false;
    pinMode(pins::ledc::tlc5940_vprg_gpio, OUTPUT);
    digitalWrite(pins::ledc::tlc5940_vprg_gpio, LOW);
    lights.init();
    if (ledcSetup(pins::audio::piezo_ledc_channel, 2000, 8) == 0)
    {
      Serial.println("Piezo PWM setup failed");
      return false;
    }
    ledcAttachPin(pins::audio::piezo_gpio, pins::audio::piezo_ledc_channel);
    ledcWrite(pins::audio::piezo_ledc_channel, 0);
    return true;
  }
  void motor(int speed) override { drive.set(speed); }
  bool light(bool forward, bool on) override
  {
    lights.set(forward ? 0 : 1, on ? 4095 : 0);
    for (int i = 0; i < 10; ++i)
    {
      if (lights.update() == 0) return true;
      delay(1);
    }
    Serial.println("TLC5940 latch timed out");
    return false;
  }
  bool sound() override
  {
    if (ledcWriteTone(pins::audio::piezo_ledc_channel, 2000) == 0) return false;
    delay(200);
    ledcWriteTone(pins::audio::piezo_ledc_channel, 0);
    return true;
  }
};

#if __has_include("train_network.h")
#include "train_network.h"
#else
#define TRAIN_NETWORK_UNCONFIGURED
const TrainNetwork network{"YOUR_WIFI_SSID", "YOUR_WIFI_PASSWORD", "192.168.1.2",
                           "YOUR_MQTT_USER", "YOUR_MQTT_PASSWORD", "train_old", "train_old"};
#endif
OldHardware hardware;
TrainExample train(hardware, network);

void setup()
{
  Serial.begin(115200);
#ifdef TRAIN_NETWORK_UNCONFIGURED
  Serial.println("Set up src/train_network.h before connecting to Wi-Fi");
#endif
  train.begin();
}

void loop()
{
  train.loop();
  delay(10);
}
