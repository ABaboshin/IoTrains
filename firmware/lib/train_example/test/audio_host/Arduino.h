#pragma once
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <thread>
#define PROGMEM
#define OUTPUT 1
#define LOW 0
#define HIGH 1
struct FakeSerial {
  void println(const char *) {}
  template<typename... T> void printf(const char *, T...) {}
};
extern FakeSerial Serial;
inline void pinMode(int, int) {}
inline void digitalWrite(int, int) {}
inline void delay(unsigned long ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }
inline unsigned long millis() {
  return static_cast<unsigned long>(std::chrono::duration_cast<std::chrono::milliseconds>(
    std::chrono::steady_clock::now().time_since_epoch()).count());
}
