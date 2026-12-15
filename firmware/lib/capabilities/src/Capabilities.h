#pragma once
#include <cstring>

namespace iotrains
{
inline bool validTopicId(const char *id)
{
  if (!id) return false;
  const auto length = std::strlen(id);
  return length > 0 && length <= 128 && !std::strpbrk(id, "/+#");
}

inline bool validCommandId(const char *id)
{
  if (!id || std::strlen(id) != 36) return false;
  for (int i = 0; i < 36; ++i)
  {
    if (i == 8 || i == 13 || i == 18 || i == 23)
    {
      if (id[i] != '-') return false;
    }
    else if (!((id[i] >= '0' && id[i] <= '9') ||
               (id[i] >= 'a' && id[i] <= 'f') ||
               (id[i] >= 'A' && id[i] <= 'F'))) return false;
  }
  return true;
}

enum class MotorAction { Forward, Backward, Stop };
enum class SwitchAction { On, Off };

template <typename Apply>
bool applyMotor(MotorAction action, int speed, Apply apply)
{
  if (speed < 0 || speed > 100)
    return false;
  switch (action)
  {
  case MotorAction::Forward: apply(speed); return true;
  case MotorAction::Backward: apply(-speed); return true;
  case MotorAction::Stop: apply(0); return true;
  }
  return false;
}

template <typename Apply>
bool applySwitch(SwitchAction action, Apply apply)
{
  switch (action)
  {
  case SwitchAction::On: return apply(true);
  case SwitchAction::Off: return apply(false);
  }
  return false;
}
}
