# MQTT train simulator

Run `npm install` and `npm start`. The simulator connects to
`mqtt://127.0.0.1:1883` by default; set `MQTT_URL`, `MQTT_USERNAME` and
`MQTT_PASSWORD` as needed. Set `CONTROL_ID` and `DEVICE_ID` to unique MQTT
topic identifiers when running multiple instances. Use the same broker as the
web server and configure the broker ACLs described in the server README.

The simulated device reports category `train`. Its motor, lights and sound accept commands and send state and
acknowledgements. Set `AUDIO_DIRECTORY` to a local directory of `.mp3` files to
advertise those filenames as train files (the default `sounds` directory is
empty). The simulator applies the firmware's filename and 16-file catalog
limits, described in the [train example](../train_old/README.md). Audio
playback is simulated; files sent by the server are received and
validated as MQTT chunks, not fetched by the simulator. Reports and retained
availability follow the firmware protocol, including an offline last will.
The sound capability also advertises `save_file` and `get_file`. Saving writes
the full received MP3 to `AUDIO_DIRECTORY`, refreshes the catalog, and leaves
playback unchanged. Saved files persist when the simulator restarts. Existing
filenames and a full 16-file catalog are rejected. Retrieval sends stored MP3s
to the server on `file/<device-id>` in acknowledged chunks, without playback.
`delete_file` removes a named device MP3, stops current sound playback, and
refreshes the catalog. Missing files, invalid filenames, and deletion during
an active transfer are rejected; server-hosted files are not removed.
Firmware updates are received over MQTT and stored in the simulator snapshot;
image validation and reboot are simulated, not performed.
Run `npm test` for a broker-backed web server integration test.
