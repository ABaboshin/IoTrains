#include <Arduino.h>
#include <Wire.h>
#include <ai.h>
#include <TrainExample.h>
#include <Mp3Player.h>

namespace pins = iotrains_config::ai_board;

extern const uint8_t seoul_metro_start[] asm("_binary_assets_seoul_metro_mp3_start");
extern const uint8_t seoul_metro_end[] asm("_binary_assets_seoul_metro_mp3_end");

class AiHardware : public TrainHardware
{
  static constexpr uint8_t address = 0x60;
  TrainMotor drive{pins::motor::input_a_gpio, pins::motor::input_b_gpio,
                   pins::motor::input_a_ledc_channel, pins::motor::input_b_ledc_channel};
  uint8_t ledout = 0;
  Mp3Player audio{pins::audio::data_out_gpio, pins::audio::bclk_gpio,
                  pins::audio::lrclk_gpio, pins::audio::mute_gpio,
                  seoul_metro_start, reinterpret_cast<uintptr_t>(seoul_metro_end) -
                                         reinterpret_cast<uintptr_t>(seoul_metro_start)};
  const char *root_ca = nullptr;
  bool lights_ready = false;

  bool writeRegister(uint8_t reg, uint8_t value)
  {
    Wire.beginTransmission(address);
    Wire.write(reg);
    Wire.write(value);
    uint8_t result = Wire.endTransmission();
    if (result != 0) Serial.printf("TLC59116 I2C error: %u\n", result);
    return result == 0;
  }

public:
  void setAudioRootCa(const char *ca) { root_ca = ca; }
  bool beginLights()
  {
    if (lights_ready) return true;
    pinMode(pins::ledc::led_reset_gpio, OUTPUT);
    digitalWrite(pins::ledc::led_reset_gpio, LOW);
    delay(2);
    digitalWrite(pins::ledc::led_reset_gpio, HIGH);
    delay(2);
    if (!Wire.begin(pins::ledc::led_i2c_sda_gpio, pins::ledc::led_i2c_scl_gpio))
    {
      Serial.println("I2C setup failed");
      return false;
    }
    if (!writeRegister(0x00, 0x00) || !writeRegister(0x14, 0x00))
      return false;
    lights_ready = true;
    return true;
  }

  bool begin() override
  {
    if (!drive.begin() || !beginLights()) return false;
    return audio.begin(root_ca);
  }

  void motor(int speed) override { drive.set(speed); }
  bool light(bool forward, bool on) override
  {
    uint8_t shift = forward ? 0 : 2;
    uint8_t next = (ledout & ~(3u << shift)) | (on ? 1u << shift : 0);
    if (!writeRegister(0x14, next)) return false;
    ledout = next;
    return true;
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
                           "YOUR_MQTT_USER", "YOUR_MQTT_PASSWORD", "train_ai", "train_ai"};
#endif

TrainExample* train;

void setup()
{
  Serial.begin(115200);
  delay(5000);
  Serial.println("test start");
  delay(5000);
  Serial.println("ok");

  static AiHardware hardware;
  // while (true)
  // {

  // const bool lights_ready = hardware.beginLights();
  // if (!lights_ready)
  //   Serial.println("Startup LED initialization failed");
  // else if (!hardware.light(true, true))
  //   Serial.println("Failed to turn on forward LED");
  //   else
  //     Serial.println("Forward LED turned on successfully");
  // delay(5000);
  // if (lights_ready && !hardware.light(true, false))
  //   Serial.println("Failed to turn off forward LED");
  // else if (lights_ready)
  //   Serial.println("Forward LED turned off successfully");

  // delay(5000);
  // }

  train = new TrainExample(hardware, network);

#ifdef TRAIN_NETWORK_UNCONFIGURED
  Serial.println("Set up src/train_network.h before connecting to Wi-Fi");
#endif
  // hardware.setAudioRootCa(network.audio_ca_cert);
  train->begin();
}

void loop()
{
  if (train)
    train->loop();
  delay(10);
}
