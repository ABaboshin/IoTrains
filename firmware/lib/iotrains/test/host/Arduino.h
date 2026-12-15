#pragma once
#include <cstdint>
#include <cstdio>

using byte = uint8_t;
constexpr int OUTPUT = 1;
extern unsigned long fakeMillis;
extern int pinValues[64];
inline unsigned long millis() { return fakeMillis; }
inline void delay(unsigned long) {}
inline void pinMode(int, int) {}
inline void digitalWrite(int pin, int value) { pinValues[pin] = value; }
struct FakeSerial {
  void println() {}
  void println(const char *) {}
  void print(const char *) {}
  template<class... Args> void printf(const char *, Args...) {}
};
extern FakeSerial Serial;
