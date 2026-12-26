#pragma once
#include <atomic>
#include <fstream>
#include <memory>
#include <string>

#define FILE_READ "r"
extern std::atomic<int> removed_temp;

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

struct FakeSPIFFS
{
  File open(const char *path, const char *)
  {
    if (std::string(path) == "/song.mp3" || std::string(path) == "/.transfer.mp3")
      return File("firmware\\train_ai\\data\\seoul_metro.mp3");
    return {};
  }
  bool remove(const char *path)
  {
    if (std::string(path) == "/.transfer.mp3") ++removed_temp;
    return true;
  }
};
inline FakeSPIFFS SPIFFS;
