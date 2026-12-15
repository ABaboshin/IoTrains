# MQTT train simulator

Run `npm install` and `npm start`. The simulator connects to
`mqtt://127.0.0.1:1883` by default; set `MQTT_URL`, `MQTT_USERNAME` and
`MQTT_PASSWORD` as needed. Set `CONTROL_ID` and `DEVICE_ID` to unique MQTT
topic identifiers when running multiple instances. Use the same broker as the
web server and configure the broker ACLs described in the server README.

The simulated motor, lights and sound accept commands and send state and
acknowledgements; sound is simulated, not played or downloaded. Reports and
retained availability follow the firmware protocol, including an offline last
will. Run `npm test` for a broker-backed web server integration test.
