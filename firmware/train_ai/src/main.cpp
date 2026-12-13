#include <Arduino.h>
#include <Wire.h>
#include <driver/i2s.h>
#include <ai.h>
#include <TrainExample.h>

namespace pins = iotrains_config::ai_board;

class AiHardware : public TrainHardware
{
  static constexpr uint8_t address = 0x60;
  TrainMotor drive{pins::motor::input_a_gpio, pins::motor::input_b_gpio,
                   pins::motor::input_a_ledc_channel, pins::motor::input_b_ledc_channel};
  uint8_t ledout = 0;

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
  bool begin() override
  {
    if (!drive.begin()) return false;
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
    pinMode(pins::audio::mute_gpio, OUTPUT);
    digitalWrite(pins::audio::mute_gpio, LOW);
    i2s_config_t config{};
    config.mode = static_cast<i2s_mode_t>(I2S_MODE_MASTER | I2S_MODE_TX);
    config.sample_rate = 16000;
    config.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
    config.channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT;
    config.communication_format = I2S_COMM_FORMAT_STAND_I2S;
    config.intr_alloc_flags = ESP_INTR_FLAG_LEVEL1;
    config.dma_buf_count = 4;
    config.dma_buf_len = 128;
    config.use_apll = false;
    config.tx_desc_auto_clear = true;
    i2s_pin_config_t i2s_pins{};
    i2s_pins.mck_io_num = I2S_PIN_NO_CHANGE;
    i2s_pins.bck_io_num = pins::audio::bclk_gpio;
    i2s_pins.ws_io_num = pins::audio::lrclk_gpio;
    i2s_pins.data_out_num = pins::audio::data_out_gpio;
    i2s_pins.data_in_num = I2S_PIN_NO_CHANGE;
    esp_err_t error = i2s_driver_install(I2S_NUM_0, &config, 0, nullptr);
    if (error == ESP_OK)
    {
      error = i2s_set_pin(I2S_NUM_0, &i2s_pins);
      if (error != ESP_OK) i2s_driver_uninstall(I2S_NUM_0);
    }
    if (error != ESP_OK) Serial.printf("I2S initialization failed: %s\n", esp_err_to_name(error));
    return error == ESP_OK;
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

  bool sound() override
  {
    digitalWrite(pins::audio::mute_gpio, HIGH);
    // 1 kHz square wave in both I2S channels, 200 ms at 16 kHz.
    int16_t samples[256];
    for (int frame = 0; frame < 128; ++frame)
      samples[2 * frame] = samples[2 * frame + 1] = (frame % 16 < 8) ? 3000 : -3000;
    for (int chunk = 0; chunk < 25; ++chunk)
    {
      size_t written = 0;
      esp_err_t error = i2s_write(I2S_NUM_0, samples, sizeof(samples), &written, pdMS_TO_TICKS(100));
      if (error != ESP_OK || written != sizeof(samples))
      {
        Serial.printf("I2S write failed: %s (%u bytes)\n", esp_err_to_name(error), static_cast<unsigned>(written));
        digitalWrite(pins::audio::mute_gpio, LOW);
        return false;
      }
    }
    delay(50);
    digitalWrite(pins::audio::mute_gpio, LOW);
    i2s_zero_dma_buffer(I2S_NUM_0);
    return true;
  }
};

#if __has_include("train_network.h")
#include "train_network.h"
#else
#define TRAIN_NETWORK_UNCONFIGURED
const TrainNetwork network{"YOUR_WIFI_SSID", "YOUR_WIFI_PASSWORD", "192.168.1.2",
                           "YOUR_MQTT_USER", "YOUR_MQTT_PASSWORD", "train_ai", "train_ai"};
#endif
AiHardware hardware;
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
