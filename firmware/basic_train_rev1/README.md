# Basic train

 - esp32 c3 super mini
 - sound amplifier / speaker on gpio 0
 - motor driver on gpios 1 and 2
 - forward led on gpio 3
 - reverse led on gpio 4
 - see [config.example.h](./src/config.example.h) for configuration

The current `main.cpp` is a motor bench test, not an MQTT-controlled train.
Automatic motor movement is disabled by default. To run the bench test, add
`-DIOTRAINS_ENABLE_MOTOR_BENCH_TEST` to the build flags after checking the
wiring. Its hard-coded GPIO 11/12 do not match the old or AI board motor
configuration and conflict with those boards' LED connections. The bench test
runs independently of MQTT and has no network-disconnect stop.
