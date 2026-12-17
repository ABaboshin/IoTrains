#pragma once
#include <atomic>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <thread>
using esp_err_t = int;
using i2s_mode_t = int;
struct i2s_config_t {
  int mode, sample_rate, bits_per_sample, channel_format, communication_format;
  int intr_alloc_flags, dma_buf_count, dma_buf_len;
  bool tx_desc_auto_clear;
};
struct i2s_pin_config_t { int mck_io_num, bck_io_num, ws_io_num, data_out_num, data_in_num; };
constexpr int ESP_OK = 0, I2S_NUM_0 = 0, I2S_MODE_MASTER = 1, I2S_MODE_TX = 2,
  I2S_MODE_PDM = 4, I2S_BITS_PER_SAMPLE_16BIT = 16, I2S_CHANNEL_FMT_ONLY_LEFT = 1,
  I2S_CHANNEL_FMT_RIGHT_LEFT = 2, I2S_COMM_FORMAT_STAND_I2S = 0, ESP_INTR_FLAG_LEVEL1 = 1,
  I2S_PIN_NO_CHANGE = -1, I2S_CHANNEL_MONO = 1, I2S_CHANNEL_STEREO = 2;
extern std::atomic<int> writes, nonzero_samples, silences;
inline const char *esp_err_to_name(int) { return "error"; }
inline int i2s_driver_install(int, i2s_config_t *, int, void *) { return ESP_OK; }
inline int i2s_set_pin(int, i2s_pin_config_t *) { return ESP_OK; }
inline int i2s_driver_uninstall(int) { return ESP_OK; }
inline int i2s_zero_dma_buffer(int) { ++silences; return ESP_OK; }
inline int i2s_set_clk(int, int, int, int) { return ESP_OK; }
inline int i2s_write(int, const void *data, size_t bytes, size_t *written, unsigned) {
  auto samples = static_cast<const int16_t *>(data);
  for (size_t i = 0; i < bytes / sizeof(int16_t); ++i) if (samples[i]) ++nonzero_samples;
  ++writes;
  *written = bytes;
  std::this_thread::sleep_for(std::chrono::milliseconds(1));
  return ESP_OK;
}
