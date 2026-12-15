# MQTT train examples

Both `train_old` and `train_ai` target the ESP32-S3-MINI-1-N8. Copy the relevant `src/config.example.h` to `src/train_network.h`, set the Wi-Fi and MQTT values there, then build and upload that project's PlatformIO environment. `train_network.h` is gitignored. Use distinct control and device IDs when both trains are online.

The old board requires the motor inputs to be **rewired to GPIO17 and GPIO18**. Connect the TLC5940 control pins according to `old.h`, including GPIO16 to VPRG, and connect a **passive piezo transducer**, not a low-impedance loudspeaker, between GPIO47 and ground. On the old ESP32 board GPIO47 is not routed to a connector: this requires a wire to module pad 27 or a board revision. GPIO11/12 are reserved for the TLC5940. The AI board uses its MAX98357A and TLC59116 at I2C address 0x60; connect a speaker to its speaker connector.

Both examples use LED outputs 0 and 1 for `fwd` and `rev`. The HTTP server assigns each command a UUID and selects its advertised capability ID. Direct MQTT publishers must provide both fields and subscribe to `ack/<device-id>`. Publish to the configured device ID:

```json
{"commandId":"12345678-1234-1234-1234-123456789abc","capabilityId":"motor","discriminator":"TrainCommand","function":"move_forward","speed":50}
{"commandId":"12345678-1234-1234-1234-123456789abd","capabilityId":"motor","discriminator":"TrainCommand","function":"break","speed":0}
{"commandId":"12345678-1234-1234-1234-123456789abe","capabilityId":"light:fwd","discriminator":"LightCommand","function":"on","name":"fwd"}
{"commandId":"12345678-1234-1234-1234-123456789abf","capabilityId":"sound","discriminator":"Mp3Command","function":"play_id","url":"sample"}
{"commandId":"12345678-1234-1234-1234-123456789ac0","capabilityId":"sound","discriminator":"Mp3Command","function":"play_url","url":"http://192.168.1.2/sound.mp3"}
{"commandId":"12345678-1234-1234-1234-123456789ac1","capabilityId":"sound","discriminator":"Mp3Command","function":"stop_play","url":""}
```

Use a new UUID for every command. `move_backward`, `off`, and `rev` are also supported. `sample` is the existing built-in MP3; `tone` remains available as a test sound. MP3 decoding runs in a separate task, using I2S PDM on the old board and standard I2S on the AI board. A successful play acknowledgement means playback started, not that it finished; subsequent stream or output errors are logged to serial. Stop and new play commands interrupt current playback.

URL playback supports HTTP and HTTPS without redirects or transfer encoding, up to 32 MiB. HTTP is unencrypted; use it only on a trusted network. For HTTPS, add a PEM root CA string to `train_network.h` and pass it as the final `TrainNetwork` initializer:

```cpp
const char audio_root_ca[] = R"PEM(
-----BEGIN CERTIFICATE-----
REPLACE WITH THE SERVER'S TRUSTED ROOT CA
-----END CERTIFICATE-----
)PEM";
const TrainNetwork network{"SSID", "PASSWORD", "BROKER", "USER", "PASSWORD",
                           "control_id", "device_id", audio_root_ca};
```

HTTPS requests are rejected if no CA is configured; certificate verification is never disabled. Only authorized clients should be able to issue commands, because URLs are fetched from the device's network. The PlatformIO examples ignore the decoder's unrelated desktop sources and include its pinned, CC0 header directly.

The examples implement this subset of the MQTT protocol (not OTA), publish reports to `report/<control-id>`, states to `state/<device-id>` and acknowledgements to `ack/<device-id>`, and stop the motor and audio if the MQTT connection is lost. They publish retained availability on `availability/<control-id>` with an offline last will; IDs must not contain `/`, `+` or `#`. The PDM output and sound quality have not been tested on physical hardware.
