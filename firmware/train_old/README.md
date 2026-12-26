# MQTT train examples

Both `train_old` and `train_ai` target the ESP32-S3-MINI-1-N8 (8 MB flash).
Copy the project's `src/config.example.h` to `src/config.h` and set Wi-Fi and
MQTT values. Use distinct control and device IDs.

The old board requires the motor inputs **rewired to GPIO17 and GPIO18**.
Connect the TLC5940 pins according to `old.h`, including GPIO16 to VPRG, and
connect a **passive piezo transducer**, not a low-impedance loudspeaker, between
GPIO47 and ground. GPIO47 is not routed to a connector: use a wire to module
pad 27 or a board revision. GPIO11/12 are reserved for the TLC5940. The AI board
uses its MAX98357A and TLC59116 at I2C address 0x60; connect a speaker to its
speaker connector. Both use LED outputs 0 and 1 for `fwd` and `rev`.

## Build and upload

Put MP3 files in the chosen project's `data` directory. From the repository
root, with the appropriate board connected:

```powershell
pio run -d firmware\train_ai -t upload_all
# Or replace train_ai with train_old.
```

`upload_all` builds the application and filesystem, then flashes both in one
serial operation. It replaces the existing filesystem, including files
transferred to the train. For separate build and upload steps, use:

```powershell
pio run -d firmware\train_ai
pio run -d firmware\train_ai -t upload
pio run -d firmware\train_ai -t buildfs
pio run -d firmware\train_ai -t uploadfs
# Or replace train_ai with train_old in each command.
```

The AI image includes `seoul_metro.mp3`; the old image starts empty. `uploadfs`
also replaces the entire filesystem image, so include all desired files each time.
The partition table changes the flash layout. **The first installation of this
OTA layout requires a serial `upload_all`**; it replaces the previous
filesystem. Back up files first and include them in `data`. It allocates two
2 MiB application slots at `0x10000` and `0x210000`, OTA metadata at `0xE000`,
and SPIFFS at `0x410000` with size `0x3F0000`. SPIFFS is never automatically
formatted on mount failure. The NVS partition also changes size; stored
settings may need to be reconfigured.

## Firmware updates

After the initial serial installation, build the matching board project and
upload its `.pio\build\<environment>\firmware.bin` in the UI's firmware update
section. The server sends the image over MQTT; the train stops its motor and
audio, writes to the inactive slot, validates the image, acknowledges it, and
restarts. The acknowledgement confirms that the image was accepted and selected
for boot, **not** that the new application started successfully. If the
connection fails or acknowledgement times out, the outcome is unknown. A
partial or invalid image is not selected for boot. The Arduino framework marks
an image valid before application health checks, so a valid but nonfunctional
application may require serial recovery.

Only install firmware built for the correct board and this partition layout.
Images are not signed or authenticated by the train: protect the web server and
MQTT broker as described in the [server security guidance](../../webui/server/README.md).

## Local sounds

Devices advertise a `category` of `train`, `station`, or `turnout` independently
of their capabilities. The train examples and simulator report `train`.
The field may be omitted or null for older or uncategorized devices.
Multiple report entries for one device must not specify conflicting categories.

At boot the first 16 eligible root files found are advertised in
`capability.parameters.soundIds`; enumeration order is filesystem-dependent.
Names must be 5–30 ASCII bytes, start with a character other than `.`, contain
only `A-Z`, `a-z`, `0-9`, `_`, `-`, `.`, and end in lowercase `.mp3`.
Subdirectories and other files are ignored. `play_id` accepts only an exact
advertised filename. Restart after changing the filesystem. MP3 decoding uses
I2S PDM on the old board and standard I2S on the AI board.

## Commands and audio transfers

The HTTP server assigns each command a UUID and selects its advertised
capability ID. Direct MQTT publishers subscribe to `ack/<device-id>` and
publish to the configured device ID:

```json
{"commandId":"12345678-1234-1234-1234-123456789abc","capabilityId":"motor","discriminator":"TrainCommand","function":"move_forward","speed":50}
{"commandId":"12345678-1234-1234-1234-123456789abd","capabilityId":"motor","discriminator":"TrainCommand","function":"break","speed":0}
{"commandId":"12345678-1234-1234-1234-123456789abe","capabilityId":"light:fwd","discriminator":"LightCommand","function":"on","name":"fwd"}
{"commandId":"12345678-1234-1234-1234-123456789abf","capabilityId":"sound","discriminator":"Mp3Command","function":"play_id","url":"seoul_metro.mp3"}
{"commandId":"12345678-1234-1234-1234-123456789ac1","capabilityId":"sound","discriminator":"Mp3Command","function":"stop_play","url":""}
```

Use a new UUID for every command. `move_backward`, `off`, and `rev` are also
supported. A successful play acknowledgement means playback started, not that
it finished; later output errors are logged to serial. Stop and new play
commands interrupt current playback.

`play_url` remains advertised for the server, which downloads the URL and sends
bytes to the device; the device never fetches URLs. A direct publisher sends
binary messages to `audio/<device-id>` and listens on `audioack/<device-id>`:

* `B` followed by UTF-8 JSON `{"commandId":"<UUID>","size":<bytes>}` starts.
* `D` followed by the 36 ASCII UUID bytes, a four-byte unsigned big-endian
  offset, and 1–2048 raw bytes writes sequentially.
* `E` followed by the UUID completes; `X` followed by the UUID aborts.

Each accepted `B` or `D` receives JSON `{commandId,offset,ok:true}` with the
next expected offset. Errors receive `{commandId,offset,ok:false,error}`. Only
one transfer or temporary-file playback is allowed at a time; transfers must
fit with at least 64 KiB SPIFFS space left. A
15-second inactivity timeout, disconnect, stop, abort, invalid framing, wrong
offset, or write error cancels the affected transfer. A frame for a different
UUID is rejected without modifying the active transfer. Transfers use a
non-catalogued temporary file, and playback begins only after a complete file
is closed successfully. `E` produces the normal `ack/<device-id>` and
`state/<device-id>` with function `play_url` after playback starts or fails;
subscribe before sending `E`. No chunk retries are supported. Temporary files
are removed after playback, abort, disconnect during transfer, or on reboot.

Reports are published to `report/<control-id>`, states to `state/<device-id>`,
and acknowledgements to `ack/<device-id>`. MQTT connection loss stops the motor
and audio. Availability is retained on `availability/<control-id>` with an
offline last will; IDs must not contain `/`, `+` or `#`. The PDM output and
sound quality have not been tested on physical hardware.
