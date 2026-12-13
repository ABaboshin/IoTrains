#pragma once
#include <cstddef>
#include <cstdint>
#include <cstring>
class WiFiClient {
public:
  const uint8_t *data = nullptr;
  size_t length = 0;
  int available() { return static_cast<int>(length); }
  int read(uint8_t *out, size_t count) {
    count = count < length ? count : length;
    std::memcpy(out, data, count);
    data += count;
    length -= count;
    return static_cast<int>(count);
  }
};
class WiFiClientSecure : public WiFiClient {
public:
  void setCACert(const char *) {}
  void setHandshakeTimeout(unsigned long) {}
};
