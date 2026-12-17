#include "Mp3Player.h"
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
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
constexpr size_t max_download = 32 * 1024 * 1024;
constexpr unsigned long read_timeout_ms = 3000;

class Mp3Source
{
public:
  bool open(const char *function, const char *url, const char *root_ca,
            const uint8_t *builtin_tone, size_t builtin_tone_size)
  {
  Serial.print("url ");
  Serial.println(url);
    if (std::strcmp(function, "play_id") == 0)
    {
      if (std::strcmp(url, "sample") == 0)
      {
        memory = builtin_tone;
        remaining = builtin_tone_size;
        return true;
      }
      return false;
    }
    if (std::strncmp(url, "https://", 8) == 0)
    {
      if (!root_ca || !*root_ca) return false;
      secure.setCACert(root_ca);
      secure.setHandshakeTimeout(3);
      connection = &secure;
    }
    else if (std::strncmp(url, "http://", 7) == 0)
      connection = &plain;
    else
      return false;

    http.setConnectTimeout(3000);
    http.setTimeout(3000);
    http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
    if (!http.begin(*connection, url)) return false;
    const char *headers[] = {"Transfer-Encoding"};
    http.collectHeaders(headers, 1);
    if (http.GET() != HTTP_CODE_OK || http.header("Transfer-Encoding").length() != 0)
      return false;
    const int size = http.getSize();
    if (size > static_cast<int>(max_download)) return false;
    remaining = size < 0 ? max_download : static_cast<size_t>(size);
    bounded = size >= 0;
    stream = http.getStreamPtr();
    return stream != nullptr;
  }

  size_t read(uint8_t *buffer, size_t count, QueueHandle_t requests)
  {
    count = std::min(count, remaining);
    if (memory)
    {
      std::memcpy(buffer, memory, count);
      memory += count;
      remaining -= count;
      return count;
    }
    size_t read_count = 0;
    const unsigned long started = millis();
    unsigned long last_data = started;
    while (read_count < count && uxQueueMessagesWaiting(requests) == 0)
    {
      const int available = stream->available();
      if (available > 0)
      {
        const int n = stream->read(buffer + read_count, std::min(count - read_count, static_cast<size_t>(available)));
        if (n > 0)
        {
          read_count += static_cast<size_t>(n);
          last_data = millis();
          continue;
        }
      }
      if (!http.connected()) break;
      if (millis() - last_data >= read_timeout_ms || millis() - started >= 5000) { failed = true; break; }
      delay(5);
    }
    remaining -= read_count;
    if (!bounded && remaining == 0) failed = true;
    if (bounded && read_count < count && uxQueueMessagesWaiting(requests) == 0)
      failed = true;
    return read_count;
  }

  bool error() const { return failed; }
  ~Mp3Source() { http.end(); }

private:
  HTTPClient http;
  WiFiClient plain;
  WiFiClientSecure secure;
  WiFiClient *connection = nullptr;
  WiFiClient *stream = nullptr;
  const uint8_t *memory = nullptr;
  size_t remaining = 0;
  bool bounded = false;
  bool failed = false;
};
}

bool Mp3Player::begin(const char *ca)
{
  root_ca = ca;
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
  return xQueueSend(requests, &request, 0) == pdTRUE;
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
  xQueueReset(requests);
  if (xQueueSend(requests, &request, 0) != pdTRUE)
    Serial.println("Unable to stop sound: audio queue is full");
}

void Mp3Player::taskEntry(void *arg) { static_cast<Mp3Player *>(arg)->run(); }

void Mp3Player::finish(const Request &request, const char *error)
{
  if (!request.command_id[0]) return;
  AudioResult result{};
  std::strcpy(result.command_id, request.command_id);
  std::strcpy(result.function, request.function);
  result.ok = !error;
  if (error) std::strncpy(result.error, error, sizeof(result.error) - 1);
  xQueueSend(results, &result, portMAX_DELAY);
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
    else if (std::strcmp(request.function, "play_id") == 0 && std::strcmp(request.url, "tone") == 0 && !builtin_tone)
      tone(request);
    else
      play(request);
  }
}

void Mp3Player::tone(const Request &request)
{
  const bool pdm = bclk < 0;
  if (i2s_set_clk(I2S_NUM_0, 16000, I2S_BITS_PER_SAMPLE_16BIT, pdm ? I2S_CHANNEL_MONO : I2S_CHANNEL_STEREO) != ESP_OK)
  {
    finish(request, "Sound output setup failed");
    return;
  }
  int16_t samples[256];
  for (int i = 0; i < 128; ++i)
  {
    const int16_t value = i % 16 < 8 ? 3000 : -3000;
    if (pdm) samples[i] = value;
    else samples[2 * i] = samples[2 * i + 1] = value;
  }
  bool started = false;
  if (mute >= 0) digitalWrite(mute, HIGH);
  for (int i = 0; i < 25 && uxQueueMessagesWaiting(requests) == 0; ++i)
  {
    size_t written = 0;
    const size_t bytes = 128 * (pdm ? 1 : 2) * sizeof(int16_t);
    if (i2s_write(I2S_NUM_0, samples, bytes, &written, pdMS_TO_TICKS(200)) != ESP_OK || written != bytes)
    {
      if (started) Serial.println("Sound output failed during playback");
      break;
    }
    if (!started) { finish(request, nullptr); started = true; }
  }
  if (!started) finish(request, "Sound output failed or interrupted");
  if (started && uxQueueMessagesWaiting(requests) == 0) delay(50);
  silence();
}

bool Mp3Player::play(const Request &request)
{
  Mp3Source source;
  if (!source.open(request.function, request.url, root_ca, builtin_tone, builtin_tone_size))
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
