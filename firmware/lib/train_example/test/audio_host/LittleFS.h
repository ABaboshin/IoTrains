#pragma once
#include <atomic>
#include <fstream>
#include <memory>
#include <string>

#define FILE_READ "r"
extern std::atomic<int> removed_temp;
extern std::atomic<int> removed_songs;

class File
{
public:
  File() = default;
  explicit File(const char *path) : stream(std::make_shared<std::ifstream>(path, std::ios::binary)) {}
  explicit operator bool() const { return stream && stream->is_open(); }
  size_t read(uint8_t *buffer, size_t count)
  {
    stream->read(reinterpret_cast<char *>(buffer), count);
    return static_cast<size_t>(stream->gcount());
  }
private:
  std::shared_ptr<std::ifstream> stream;
};

struct FakeLittleFS
{
  File open(const char *path, const char *)
  {
    if ((std::string(path) == "/song.mp3" && removed_songs == 0) || std::string(path) == "/.transfer.mp3")
      return File("firmware\\train_ai\\data\\seoul_metro.mp3");
    return {};
  }
  bool remove(const char *path)
  {
    if (std::string(path) == "/.transfer.mp3") ++removed_temp;
    else if (std::string(path) == "/song.mp3") return removed_songs.exchange(1) == 0;
    else return false;
    return true;
  }
};
inline FakeLittleFS LittleFS;
