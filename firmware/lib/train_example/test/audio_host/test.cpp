#include <Arduino.h>
#include <Mp3Player.h>
#include <atomic>
#include <cassert>
#include <cstring>
#include <string>

FakeSerial Serial;
std::atomic<int> writes{0}, nonzero_samples{0}, silences{0}, removed_temp{0}, removed_songs{0};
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
  const std::string longest_path = "/" + std::string(max_sound_filename_length, 'x');
  assert(player->submit("play_id", longest_path.c_str(), id));
  assert(!waitResult(*player).ok);
  assert(!player->submit("play_id", (longest_path + "x").c_str(), id));
  assert(player->submit("play_id", "/missing.mp3", id));
  assert(!waitResult(*player).ok);
  assert(player->submit("play_id", "/song.mp3", id));
  assert(waitResult(*player).ok);
  for (int i = 0; i < 5000 && nonzero_samples == 0; ++i) delay(1);
  assert(writes > 0 && nonzero_samples > 0);
  assert(player->submit("play_url", "/.transfer.mp3", id));
  assert(!player->submit("play_url", "/.transfer.mp3", id));
  assert(waitResult(*player).ok);
  assert(player->tempBusy());
  assert(player->submit("stop_play", "", id));
  auto result = waitResult(*player);
  assert(result.ok && std::strcmp(result.function, "stop_play") == 0);
  for (int i = 0; i < 5000 && player->tempBusy(); ++i) delay(1);
  assert(!player->tempBusy() && removed_temp == 1);
  assert(player->submit("play_url", "/.transfer.mp3", id));
  assert(waitResult(*player).ok);
  player->stop();
  for (int i = 0; i < 5000 && player->tempBusy(); ++i) delay(1);
  assert(!player->tempBusy() && removed_temp == 2);
  auto *pdm = new Mp3Player(47, -1, -1, -1);
  assert(pdm->begin(nullptr));
  assert(pdm->submit("play_id", "/song.mp3", id));
  assert(waitResult(*pdm).ok);
  assert(player->submit("play_id", "/song.mp3", id));
  assert(waitResult(*player).ok);
  assert(player->submit("delete_file", "/song.mp3", id));
  result = waitResult(*player);
  assert(result.ok && std::strcmp(result.function, "delete_file") == 0 && removed_songs == 1);
  assert(player->submit("play_id", "/song.mp3", id));
  assert(!waitResult(*player).ok);
  assert(player->submit("delete_file", "/missing.mp3", id));
  result = waitResult(*player);
  assert(!result.ok && std::strcmp(result.function, "delete_file") == 0);
}
