#include <Arduino.h>
#include <old.h>
#include <TrainExample.h>
#include <Mp3Player.h>
#include <Tlc5940.h>

namespace pins = iotrains_config::old_board;

class OldHardware : public TrainHardware
{
  TrainMotor drive{pins::motor::input_a_gpio, pins::motor::input_b_gpio,
                   pins::motor::input_a_ledc_channel, pins::motor::input_b_ledc_channel};
  Tlc5940 lights;
  Mp3Player audio{pins::audio::piezo_gpio, -1, -1, -1};
  const char *root_ca = nullptr;

public:
  void setAudioRootCa(const char *ca) { root_ca = ca; }
  bool begin() override
  {
    if (!drive.begin()) return false;
    pinMode(pins::ledc::tlc5940_vprg_gpio, OUTPUT);
    digitalWrite(pins::ledc::tlc5940_vprg_gpio, LOW);
    lights.init();
    return audio.begin(root_ca);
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
  bool sound(const char *function, const char *url, const char *id) override { return audio.submit(function, url, id); }
  bool soundResult(AudioResult &result) override { return audio.poll(result); }
  void stopSound() override { audio.stop(); }
};

#if __has_include("config.h")
#include "config.h"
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
  delay(1000);
#ifdef TRAIN_NETWORK_UNCONFIGURED
  Serial.println("Set up src/train_network.h before connecting to Wi-Fi");
#endif
  hardware.setAudioRootCa(network.audio_ca_cert);
  train.begin();
}

void loop()
{
  train.loop();
  delay(10);
}
