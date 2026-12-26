#pragma once
#include <cstddef>
#include <cstdint>
#include <vector>

#define U_FLASH 0

struct FakeUpdate
{
  bool begin_ok = true;
  bool write_ok = true;
  bool end_ok = true;
  bool active = false;
  int aborted = 0;
  size_t size = 0;
  std::vector<uint8_t> bytes;
  bool begin(size_t value, int)
  {
    size = value;
    bytes.clear();
    active = begin_ok;
    return active;
  }
  size_t write(uint8_t *data, size_t count)
  {
    if (!active || !write_ok) return 0;
    bytes.insert(bytes.end(), data, data + count);
    return count;
  }
  bool end() { active = false; return end_ok && bytes.size() == size; }
  void abort() { active = false; ++aborted; }
  const char *errorString() const { return "test error"; }
};
inline FakeUpdate Update;
