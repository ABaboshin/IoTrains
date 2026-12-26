#pragma once
#include <cstdint>
#include <cstdio>

using byte = uint8_t;
extern unsigned long fake_millis;
inline unsigned long millis() { return fake_millis; }
inline void delay(unsigned long) {}
struct FakeESP { int restarts = 0; void restart() { ++restarts; } };
inline FakeESP ESP;
inline uint32_t ledcSetup(uint8_t, uint32_t frequency, uint8_t) { return frequency; }
inline void ledcWrite(uint8_t, uint32_t) {}
inline void ledcAttachPin(uint8_t, uint8_t) {}
struct FakeSerial
{
  void println(const char *) {}
  template<typename... Args> void printf(const char *, Args...) {}
};
extern FakeSerial Serial;
