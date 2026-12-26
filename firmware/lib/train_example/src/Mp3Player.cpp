#include "Mp3Player.h"
#include <LittleFS.h>
#include <driver/i2s.h>
#include <algorithm>
#include <cstring>
#include <memory>
#include <new>

#define MINIMP3_ONLY_MP3
#define MINIMP3_NO_STDIO
#define MINIMP3_IMPLEMENTATION
#include <minimp3.h>

namespace
{
constexpr size_t input_size = 16 * 1024;
class Mp3Source
{
public:
  bool open(const char *path) { file = LittleFS.open(path, FILE_READ); return !!file; }
  size_t read(uint8_t *buffer, size_t count, QueueHandle_t) { return file.read(buffer, count); }
  bool error() const { return false; }
private:
  File file;
};
}

bool Mp3Player::begin(const char *ca)
{
  (void)ca;
  const bool pdm = bclk < 0;
  if (mute >= 0) { pinMode(mute, OUTPUT); digitalWrite(mute, LOW); }
  i2s_config_t config{};
  config.mode = static_cast<i2s_mode_t>(I2S_MODE_MASTER | I2S_MODE_TX | (pdm ? I2S_MODE_PDM : 0));
  config.sample_rate = 44100;
  config.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
  config.channel_format = pdm ? I2S_CHANNEL_FMT_ONLY_LEFT : I2S_CHANNEL_FMT_RIGHT_LEFT;
  config.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  config.intr_alloc_flags = ESP_INTR_FLAG_LEVEL1;
  config.dma_buf_count = 4;
  config.dma_buf_len = 128;
  config.tx_desc_auto_clear = true;
  i2s_pin_config_t pins{};
  pins.mck_io_num = I2S_PIN_NO_CHANGE;
  pins.bck_io_num = pdm ? I2S_PIN_NO_CHANGE : bclk;
  pins.ws_io_num = pdm ? I2S_PIN_NO_CHANGE : lrclk;
  pins.data_out_num = data;
  pins.data_in_num = I2S_PIN_NO_CHANGE;
  esp_err_t error = i2s_driver_install(I2S_NUM_0, &config, 0, nullptr);
  if (error == ESP_OK)
  {
    error = i2s_set_pin(I2S_NUM_0, &pins);
    if (error != ESP_OK) i2s_driver_uninstall(I2S_NUM_0);
  }
  if (error != ESP_OK)
  {
    Serial.printf("MP3 I2S initialization failed: %s\n", esp_err_to_name(error));
    return false;
  }
  requests = xQueueCreate(4, sizeof(Request));
  results = xQueueCreate(4, sizeof(AudioResult));
  if (!requests || !results || xTaskCreate(taskEntry, "mp3", 32768, this, 1, nullptr) != pdPASS)
  {
    Serial.println("MP3 task initialization failed");
    if (requests) vQueueDelete(requests);
    if (results) vQueueDelete(results);
    requests = results = nullptr;
    i2s_driver_uninstall(I2S_NUM_0);
    return false;
  }
  return true;
}

bool Mp3Player::submit(const char *function, const char *url, const char *command_id)
{
  if (!requests || !function || !url || !command_id ||
      std::strlen(function) >= sizeof(Request::function) ||
      std::strlen(url) >= sizeof(Request::url) ||
      std::strlen(command_id) != 36) return false;
  Request request{};
  std::strcpy(request.function, function);
  std::strcpy(request.url, url);
  std::strcpy(request.command_id, command_id);
  const bool temporary = std::strcmp(function, "play_url") == 0;
  if (temporary && temp_busy.exchange(true)) return false;
  if (xQueueSend(requests, &request, 0) == pdTRUE) return true;
  if (temporary) temp_busy.store(false);
  return false;
}

bool Mp3Player::poll(AudioResult &result)
{
  return results && xQueueReceive(results, &result, 0) == pdTRUE;
}

void Mp3Player::stop()
{
  if (!requests) return;
  Request request{};
  std::strcpy(request.function, "stop_play");
  Request pending{};
  while (xQueueReceive(requests, &pending, 0) == pdTRUE)
  {
    finish(pending, "MP3 playback interrupted", false);
    if (std::strcmp(pending.function, "play_url") == 0)
    {
      LittleFS.remove("/.transfer.mp3");
      temp_busy.store(false);
    }
  }
  if (xQueueSend(requests, &request, 0) != pdTRUE)
    Serial.println("Unable to stop sound: audio queue is full");
}

void Mp3Player::taskEntry(void *arg) { static_cast<Mp3Player *>(arg)->run(); }

void Mp3Player::finish(const Request &request, const char *error, bool wait)
{
  if (!request.command_id[0]) return;
  AudioResult result{};
  std::strcpy(result.command_id, request.command_id);
  std::strcpy(result.function, request.function);
  result.ok = !error;
  if (error) std::strncpy(result.error, error, sizeof(result.error) - 1);
  if (xQueueSend(results, &result, wait ? portMAX_DELAY : 0) != pdTRUE)
    Serial.println("Unable to queue audio result");
}

void Mp3Player::silence()
{
  if (mute >= 0) digitalWrite(mute, LOW);
  if (i2s_zero_dma_buffer(I2S_NUM_0) != ESP_OK)
    Serial.println("Failed to clear audio output");
}

void Mp3Player::run()
{
  Request request{};
  for (;;)
  {
    if (xQueueReceive(requests, &request, portMAX_DELAY) != pdTRUE) continue;
    silence();
    if (std::strcmp(request.function, "stop_play") == 0)
      finish(request, nullptr);
    else if (std::strcmp(request.function, "delete_file") == 0)
      finish(request, LittleFS.remove(request.url) ? nullptr : "Could not delete audio file");
    else
    {
      play(request);
      if (std::strcmp(request.function, "play_url") == 0)
      {
        LittleFS.remove("/.transfer.mp3");
        temp_busy.store(false);
      }
    }
  }
}

bool Mp3Player::play(const Request &request)
{
  Mp3Source source;
  if (!source.open(request.url))
  {
    finish(request, "Cannot open MP3 source");
    return false;
  }
  std::unique_ptr<uint8_t[]> input(new (std::nothrow) uint8_t[input_size]);
  std::unique_ptr<int16_t[]> pcm(new (std::nothrow) int16_t[MINIMP3_MAX_SAMPLES_PER_FRAME]);
  std::unique_ptr<int16_t[]> output(new (std::nothrow) int16_t[MINIMP3_MAX_SAMPLES_PER_FRAME]);
  std::unique_ptr<mp3dec_t> decoder(new (std::nothrow) mp3dec_t);
  if (!input || !pcm || !output || !decoder)
  {
    finish(request, "Insufficient memory for MP3");
    return false;
  }
  mp3dec_init(decoder.get());
  size_t filled = 0;
  bool eof = false, started = false;
  const char *playback_error = nullptr;
  int rate = 0;
  const bool pdm = bclk < 0;
  while (uxQueueMessagesWaiting(requests) == 0)
  {
    if (!eof)
    {
      const size_t count = source.read(input.get() + filled, input_size - filled, requests);
      filled += count;
      eof = count == 0 || filled < input_size;
    }
    if (filled == 0) break;
    mp3dec_frame_info_t info{};
    const int samples = mp3dec_decode_frame(decoder.get(), input.get(), static_cast<int>(filled), pcm.get(), &info);
    if (info.frame_bytes <= 0 || static_cast<size_t>(info.frame_bytes) > filled)
    {
      if (!eof) playback_error = "MP3 stream decode failed";
      break;
    }
    filled -= static_cast<size_t>(info.frame_bytes);
    std::memmove(input.get(), input.get() + info.frame_bytes, filled);
    if (samples <= 0) continue;
    if (info.hz != rate)
    {
      if (i2s_set_clk(I2S_NUM_0, info.hz, I2S_BITS_PER_SAMPLE_16BIT, pdm ? I2S_CHANNEL_MONO : I2S_CHANNEL_STEREO) != ESP_OK)
      {
        playback_error = "MP3 output setup failed";
        break;
      }
      rate = info.hz;
    }
    for (int i = 0; i < samples; ++i)
    {
      const int16_t left = pcm[i * info.channels];
      const int16_t right = info.channels == 2 ? pcm[i * 2 + 1] : left;
      if (pdm) output[i] = static_cast<int16_t>((static_cast<int>(left) + right) / 2);
      else { output[2 * i] = left; output[2 * i + 1] = right; }
    }
    const size_t bytes = samples * (pdm ? 1 : 2) * sizeof(int16_t);
    size_t written = 0;
    if (mute >= 0) digitalWrite(mute, HIGH);
    if (i2s_write(I2S_NUM_0, output.get(), bytes, &written, pdMS_TO_TICKS(200)) != ESP_OK || written != bytes)
    {
      playback_error = "MP3 output write failed";
      break;
    }
    if (!started) { finish(request, nullptr); started = true; }
  }
  if (!started)
    finish(request, uxQueueMessagesWaiting(requests) ? "MP3 playback interrupted" : "MP3 decode or output failed");
  else if (source.error())
    Serial.println("MP3 source read failed during playback");
  else if (playback_error)
    Serial.println(playback_error);
  if (started && uxQueueMessagesWaiting(requests) == 0)
    delay(5 + (512000 / rate));
  silence();
  return started;
}
