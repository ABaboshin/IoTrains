# Development

Use Node.js 24. From `webui`, install dependencies once:

```sh
npm install
npm --prefix client install
npm --prefix server install
```

Run `npm start` from `webui`, then open http://127.0.0.1:3000. No production
build is required: the client reloads after edits and the server restarts after
changes in `server/src` or `server/.env`. Press Ctrl+C to stop both. The client
proxies API requests to the server at `127.0.0.1:3001`; keep the server's `HOST`
and `PORT` at these defaults when using this development setup. Configure MQTT
and hosted files in `server/.env` as described below. Dependency or development
configuration changes require restarting `npm start`.

# Web server deployment

The server listens on `127.0.0.1:3001` by default. Put it behind a reverse
proxy that authenticates and authorizes every API and web request, and serves
HTTPS. Do not expose the server's port directly to untrusted networks. Only
override `HOST` when network isolation ensures that clients cannot bypass the
proxy. Other local processes can reach a loopback listener.

For Docker, build from `webui` with `docker build -t iotrains-webui .`. Supply
configuration as container environment variables (or Docker's `--env-file`);
the image does not load the server's local `.env` file. To publish the port,
set `HOST=0.0.0.0` and restrict access to an authenticated reverse proxy, for
example by publishing only to the host loopback interface.

Set `MQTT_URL`, `MQTT_USERNAME` and `MQTT_PASSWORD` for the broker. Both
credential variables must be supplied together. If neither is set, the server
connects anonymously; the broker must still enforce appropriate access controls.
Configure broker ACLs by device identity: each control unit may publish only
its own `availability/<control-id>` and `report/<control-id>`, plus
`state/<device-id>`, `event/<device-id>` and `ack/<device-id>` for its devices.
It should subscribe only to its own device command topics. The server needs
access to those topics and permission to publish commands. IDs must be 1-128
bytes and cannot contain `/`, `+` or `#`. These scoped topics replace the
previous shared report, state, event and acknowledgement topics.

`PUT /api/v1/device/:id` waits for a matching device acknowledgement. It returns
200 for execution, 422 for a device rejection, 409 for an offline device, 503
for an MQTT failure, and 504 on timeout. A timeout or disconnect means execution
is **unknown**, not that it failed. `COMMAND_TIMEOUT_MS` controls the timeout
(default 10000). Device reports refresh last-seen; retained availability and a
15-second report expiry determine online status. Configure broker ACLs so only
the corresponding device can publish its availability, reports and acks.

## Hosted sound and firmware files

Set `PUBLIC_FILE_BASE_URL` to an HTTP(S) base URL reachable by the devices,
for example `http://192.168.1.10:3001`. It may include a reverse-proxy path
prefix. The address must not contain credentials, a query or a fragment; the
server does not infer it from browser headers or `localhost`. The UI can still
send manually entered URLs when it is not configured.

The UI uploads `.mp3` sound and `.bin` firmware files (up to 32 MiB each) to
`FILES_DIRECTORY`, defaulting to `files` under the server's working directory.
Files persist there across restarts. In Docker, mount a persistent volume and
set `FILES_DIRECTORY` to its mount path. The file names are sanitized and
given unique IDs; uploaded binaries are not validated or signed.
Uploads use multipart field `file` and require `X-IoTrains-Upload: 1`; this
header is not a substitute for authentication.

Keep all UI and `/api/v1/files` operations behind the authenticated proxy,
and allow uploads only to trusted operators. Devices fetch read-only
`GET /files/audio/...` or `GET /files/firmware/...` without authentication,
so make only those paths reachable from the trusted device network. The MP3
firmware requires a configured root CA for HTTPS, and does not support
redirects or chunked transfer encoding. Ensure any proxy preserves
`Content-Length` and does not redirect device requests.
