#pragma once
#include "FreeRTOS.h"
#include <condition_variable>
#include <cstring>
#include <deque>
#include <mutex>
#include <vector>
struct FakeQueue {
  size_t capacity, size;
  std::mutex mutex;
  std::condition_variable changed;
  std::deque<std::vector<unsigned char>> entries;
  FakeQueue(size_t capacity, size_t size) : capacity(capacity), size(size) {}
};
using QueueHandle_t = FakeQueue *;
inline QueueHandle_t xQueueCreate(size_t n, size_t size) { return new FakeQueue(n, size); }
inline void vQueueDelete(QueueHandle_t queue) { delete queue; }
inline int xQueueSend(QueueHandle_t queue, const void *value, unsigned timeout) {
  std::unique_lock<std::mutex> lock(queue->mutex);
  if (timeout == portMAX_DELAY) queue->changed.wait(lock, [&] { return queue->entries.size() < queue->capacity; });
  if (queue->entries.size() >= queue->capacity) return 0;
  const auto *bytes = static_cast<const unsigned char *>(value);
  queue->entries.emplace_back(bytes, bytes + queue->size);
  queue->changed.notify_all();
  return 1;
}
inline int xQueueReceive(QueueHandle_t queue, void *value, unsigned timeout) {
  std::unique_lock<std::mutex> lock(queue->mutex);
  if (timeout == portMAX_DELAY) queue->changed.wait(lock, [&] { return !queue->entries.empty(); });
  if (queue->entries.empty()) return 0;
  std::memcpy(value, queue->entries.front().data(), queue->size);
  queue->entries.pop_front();
  queue->changed.notify_all();
  return 1;
}
inline size_t uxQueueMessagesWaiting(QueueHandle_t queue) {
  std::lock_guard<std::mutex> lock(queue->mutex);
  return queue->entries.size();
}
inline void xQueueReset(QueueHandle_t queue) {
  std::lock_guard<std::mutex> lock(queue->mutex);
  queue->entries.clear();
  queue->changed.notify_all();
}
