#pragma once
struct FakeTimer {
  void every(unsigned long, bool (*)(void *)) {}
  void tick() {}
};
inline FakeTimer timer_create_default() { return {}; }
