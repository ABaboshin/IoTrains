#pragma once

#include <Arduino.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <atomic>
#include "AudioResult.h"

class Mp3Player
{
public:
  Mp3Player(int data, int bclk, int lrclk, int mute)
      : data(data), bclk(bclk), lrclk(lrclk), mute(mute) {}
  bool begin(const char *root_ca);
  bool submit(const char *function, const char *url, const char *command_id);
  void stop();
  bool poll(AudioResult &result);
  bool tempBusy() const { return temp_busy.load(); }

private:
  struct Request
  {
    char command_id[37];
    char function[16];
    char url[max_sound_filename_length + 2];
  };
  static void taskEntry(void *arg);
  void run();
  void finish(const Request &request, const char *error, bool wait = true);
  bool play(const Request &request);
  void silence();

  int data, bclk, lrclk, mute;
  std::atomic<bool> temp_busy{false};
  QueueHandle_t requests = nullptr;
  QueueHandle_t results = nullptr;
};
