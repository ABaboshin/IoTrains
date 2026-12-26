#pragma once
#include <cstdio>
#include <string>
#include <vector>

#define TRAIN_AUDIO_TRANSFER_PATH "firmware\\lib\\train_example\\test\\host\\transfer.tmp"
#define FILE_READ "r"

class File
{
public:
  File() = default;
  File(const std::vector<std::string> *names) : names(names), directory(true), valid(true) {}
  File(const std::string &name) : filename(name), valid(true) {}
  explicit operator bool() const { return valid; }
  bool isDirectory() const { return directory; }
  const char *name() const { return filename.c_str(); }
  const char *path() const { return filename.c_str(); }
  File openNextFile()
  {
    if (!names || index >= names->size()) return {};
    return File((*names)[index++]);
  }
  size_t size() const
  {
    FILE *f = std::fopen(TRAIN_AUDIO_TRANSFER_PATH, "rb");
    if (!f) return 0;
    std::fseek(f, 0, SEEK_END);
    auto result = std::ftell(f);
    std::fclose(f);
    return static_cast<size_t>(result);
  }
  void close() { valid = false; }
private:
  const std::vector<std::string> *names = nullptr;
  size_t index = 0;
  std::string filename;
  bool directory = false;
  bool valid = false;
};

struct FakeSPIFFS
{
  std::vector<std::string> files{"/seoul_metro.mp3", "/.hidden.mp3", "/not-mp3.txt"};
  bool begin(bool) { return true; }
  File open(const char *path, const char * = nullptr)
  {
    if (std::string(path) == "/") return File(&files);
    FILE *f = std::fopen(TRAIN_AUDIO_TRANSFER_PATH, "rb");
    if (!f) return {};
    std::fclose(f);
    return File(path);
  }
  bool remove(const char *) { return std::remove(TRAIN_AUDIO_TRANSFER_PATH) == 0; }
  size_t totalBytes() { return 0x3f0000; }
  size_t usedBytes() { return 0; }
};
inline FakeSPIFFS SPIFFS;
