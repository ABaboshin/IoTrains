#pragma once

#include <Arduino.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include "AudioResult.h"

class Mp3Player
{
public:
  Mp3Player(int data, int bclk, int lrclk, int mute,
            const uint8_t *builtin_tone = nullptr, size_t builtin_tone_size = 0)
      : data(data), bclk(bclk), lrclk(lrclk), mute(mute),
        builtin_tone(builtin_tone), builtin_tone_size(builtin_tone_size) {

  Serial.print("builtin_tone_size ");
  Serial.println(builtin_tone_size);
        }
  bool begin(const char *root_ca);
  bool submit(const char *function, const char *url, const char *command_id);
  void stop();
  bool poll(AudioResult &result);

private:
  struct Request
  {
    char command_id[37];
    char function[16];
    char url[2049];
  };
  static void taskEntry(void *arg);
  void run();
  void finish(const Request &request, const char *error);
  bool play(const Request &request);
  void tone(const Request &request);
  void silence();

  int data, bclk, lrclk, mute;
  const uint8_t *builtin_tone;
  size_t builtin_tone_size;
  const char *root_ca = nullptr;
  QueueHandle_t requests = nullptr;
  QueueHandle_t results = nullptr;
};
