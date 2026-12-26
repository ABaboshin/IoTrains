#pragma once
#include <cstdio>
#include <string>
#include <vector>
#include <map>
#include <memory>
#include <cstring>
#include <cstdint>
#include <algorithm>

#define TRAIN_AUDIO_TRANSFER_PATH "firmware\\lib\\train_example\\test\\host\\transfer.tmp"
#define FILE_READ "r"

class File
{
public:
  File() = default;
  File(const std::vector<std::string> *names) : names(names), directory(true), valid(true) {}
  File(const std::string &name) : filename(name), valid(true) {}
  File(const std::string &name, std::shared_ptr<std::string> bytes) : filename(name), valid(true), bytes(bytes) {}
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
    if (bytes) return bytes->size();
    FILE *f = std::fopen(TRAIN_AUDIO_TRANSFER_PATH, "rb");
    if (!f) return 0;
    std::fseek(f, 0, SEEK_END);
    auto result = std::ftell(f);
    std::fclose(f);
    return static_cast<size_t>(result);
  }
  size_t read(uint8_t *buffer, size_t count)
  {
    if (!bytes) return 0;
    count = std::min(count, bytes->size() - position);
    std::memcpy(buffer, bytes->data() + position, count);
    position += count;
    return count;
  }
  void close() { valid = false; }
private:
  const std::vector<std::string> *names = nullptr;
  size_t index = 0;
  std::string filename;
  bool directory = false;
  bool valid = false;
  std::shared_ptr<std::string> bytes;
  size_t position = 0;
};

struct FakeLittleFS
{
  std::vector<std::string> files{"/seoul_metro.mp3", "/.hidden.mp3", "/not-mp3.txt"};
  std::map<std::string, std::shared_ptr<std::string>> saved;
  bool rename_ok = true;
  bool remove_ok = true;
  bool begin(bool) { return true; }
  File open(const char *path, const char * = nullptr)
  {
    if (std::string(path) == "/") return File(&files);
    if (saved.count(path)) return File(path, saved[path]);
    FILE *f = std::fopen(TRAIN_AUDIO_TRANSFER_PATH, "rb");
    if (!f) return {};
    std::fclose(f);
    return File(path);
  }
  bool remove(const char *path)
  {
    if (std::string(path) == "/.transfer.mp3") return std::remove(TRAIN_AUDIO_TRANSFER_PATH) == 0;
    if (!remove_ok || !exists(path)) return false;
    saved.erase(path);
    files.erase(std::remove(files.begin(), files.end(), path), files.end());
    return true;
  }
  bool exists(const char *path) { return std::find(files.begin(), files.end(), path) != files.end(); }
  bool rename(const char *, const char *destination)
  {
    if (!rename_ok || exists(destination)) return false;
    FILE *f = std::fopen(TRAIN_AUDIO_TRANSFER_PATH, "rb");
    if (!f) return false;
    std::fseek(f, 0, SEEK_END);
    std::string data(static_cast<size_t>(std::ftell(f)), '\0');
    std::rewind(f);
    std::fread(&data[0], 1, data.size(), f);
    std::fclose(f);
    saved[destination] = std::make_shared<std::string>(data);
    files.push_back(destination);
    std::remove(TRAIN_AUDIO_TRANSFER_PATH);
    return true;
  }
  size_t totalBytes() { return 0x3f0000; }
  size_t usedBytes() { return 0; }
};
inline FakeLittleFS LittleFS;
