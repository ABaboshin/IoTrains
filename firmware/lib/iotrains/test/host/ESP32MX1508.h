#pragma once
extern int fakeMotor;
struct MX1508 {
  MX1508(int, int, int, int) {}
  void motorGo(int speed) { fakeMotor = speed; }
  void motorRev(int speed) { fakeMotor = -speed; }
  void motorStop() { fakeMotor = 0; }
};
