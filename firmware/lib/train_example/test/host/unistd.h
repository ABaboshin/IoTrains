#pragma once
#include <cerrno>
#include <io.h>
// ESP32 SPIFFS does not implement the VFS fsync operation.
inline int fsync(int) { errno = ENOSYS; return -1; }
#define fileno _fileno
