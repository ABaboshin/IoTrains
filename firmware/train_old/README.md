# MQTT train examples

Both `train_old` and `train_ai` target the ESP32-S3-MINI-1-N8. Copy the relevant `src/config.example.h` to `src/train_network.h`, set the Wi-Fi and MQTT values there, then build and upload that project's PlatformIO environment. `train_network.h` is gitignored. Use distinct control and device IDs when both trains are online.

The old board requires the motor inputs to be **rewired to GPIO17 and GPIO18**. Connect the TLC5940 control pins according to `old.h`, including GPIO16 to VPRG, and connect a **passive piezo transducer**, not a low-impedance loudspeaker, between GPIO47 and ground. On the old ESP32 board GPIO47 is not routed to a connector: this requires a wire to module pad 27 or a board revision. GPIO11/12 are reserved for the TLC5940. The AI board uses its MAX98357A and TLC59116 at I2C address 0x60; connect a speaker to its speaker connector.

Both examples use LED outputs 0 and 1 for `fwd` and `rev`. Publish JSON to the configured device ID:

```json
{"discriminator":"TrainCommand","function":"move_forward","speed":50}
{"discriminator":"TrainCommand","function":"break","speed":0}
{"discriminator":"LightCommand","function":"on","name":"fwd"}
{"discriminator":"Mp3Command","function":"play_id","url":"tone"}
```

`move_backward`, `off`, and `rev` are also supported. The `tone` is a short built-in test sound, not MP3 playback. The examples implement this subset of the MQTT protocol (not OTA), publish `report` and `state` messages, and stop the motor if the MQTT connection is lost. No hardware testing is implied by a successful build.
