# AI-board train example

See the [MQTT train examples](../train_old/README.md) for setup, wiring,
filesystem upload, and protocol details.

`data/seoul_metro.mp3` is uploaded separately to LittleFS and advertised as
`seoul_metro.mp3`; it is not embedded in the application.

Existing SPIFFS devices need a backup and a serial filesystem re-upload before
using this firmware; see the shared migration instructions above.
