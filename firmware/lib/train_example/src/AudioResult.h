#pragma once

#include <cstddef>

constexpr std::size_t max_sound_filename_length = 30;

struct AudioResult
{
  char command_id[37];
  char function[16];
  char error[96];
  bool ok;
};
