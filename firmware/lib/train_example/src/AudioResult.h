#pragma once

struct AudioResult
{
  char command_id[37];
  char function[16];
  char error[96];
  bool ok;
};
