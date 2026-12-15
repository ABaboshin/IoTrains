#include <Arduino.h>
#include <Mp3Player.h>
#include <atomic>
#include <cassert>
#include <cstring>
#include "../../../../basic_train/src/mp3.h"

FakeSerial Serial;
std::atomic<int> writes{0}, nonzero_samples{0};
const uint8_t *validAudio = outputmp3;
size_t validAudioSize = sizeof(outputmp3);
const char *id = "12345678-1234-1234-1234-123456789abc";

AudioResult waitResult(Mp3Player &player)
{
  AudioResult result{};
  for (int i = 0; i < 5000 && !player.poll(result); ++i) delay(1);
  assert(result.command_id[0]);
  return result;
}

int main()
{
  auto *player = new Mp3Player(47, 33, 34, 21);
  assert(player->begin(nullptr));
  assert(player->submit("play_id", "sample", id));
  auto result = waitResult(*player);
  if (!result.ok) std::fprintf(stderr, "MP3 playback failed: %s\n", result.error);
  assert(result.ok && writes > 0);
  for (int i = 0; i < 2000 && nonzero_samples == 0; ++i) delay(1);
  assert(nonzero_samples > 0);
  assert(player->submit("stop_play", "", id));
  result = waitResult(*player);
  assert(result.ok && std::strcmp(result.function, "stop_play") == 0);
  assert(player->submit("play_url", "http://example.test/valid.mp3", id));
  result = waitResult(*player);
  assert(result.ok);
  assert(player->submit("stop_play", "", id));
  assert(waitResult(*player).ok);
  assert(player->submit("play_url", "http://example.test/invalid.mp3", id));
  result = waitResult(*player);
  assert(!result.ok);
  assert(player->submit("play_url", "https://example.test/audio.mp3", id));
  result = waitResult(*player);
  assert(!result.ok);
  assert(player->submit("play_url", "http://example.test/slow.mp3", id));
  delay(10);
  assert(player->submit("stop_play", "", id));
  result = waitResult(*player);
  assert(!result.ok && std::strcmp(result.function, "play_url") == 0);
  result = waitResult(*player);
  assert(result.ok && std::strcmp(result.function, "stop_play") == 0);
  auto *pdm = new Mp3Player(47, -1, -1, -1);
  assert(pdm->begin("test root certificate"));
  assert(pdm->submit("play_id", "sample", id));
  result = waitResult(*pdm);
  assert(result.ok);
  assert(pdm->submit("play_url", "https://example.test/valid.mp3", id));
  assert(waitResult(*pdm).ok);
}
