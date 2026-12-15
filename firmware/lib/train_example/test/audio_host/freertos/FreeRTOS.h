#pragma once
#include <thread>
#define pdTRUE 1
#define pdPASS 1
#define portMAX_DELAY 0xffffffffu
#define pdMS_TO_TICKS(x) (x)
inline int xTaskCreate(void (*entry)(void *), const char *, unsigned, void *arg, int, void *) {
  std::thread(entry, arg).detach();
  return pdPASS;
}
