# Development

Install FFmpeg (including `ffprobe`) on the server's PATH for sound uploads and
server HTTP tests. The Docker runtime already includes it; no npm conversion
package is needed.

Use Node.js 24. From `webui`, install dependencies once:

```sh
npm install
npm --prefix client install
npm --prefix server install
```

Run `npm start` from `webui`, then open http://127.0.0.1:3000. No manual build
is required: the shared package is built automatically, the client reloads
after edits, and the server restarts after changes in `server/src` or
`server/.env`. Changes to `common/index.ts` rebuild the shared package and
restart both development processes. Press Ctrl+C to stop them. The client
proxies API requests to the server at `127.0.0.1:3001`; keep the server's `HOST`
and `PORT` at these defaults when using this development setup. Configure MQTT
and hosted files in `server/.env` as described below. Dependency or development
configuration changes require restarting `npm start`.

The dashboard URL records the Files/Devices view (`page=files`), device
category (`category=train`, `station`, `turnout`, or `other`), and name search
(`search`). Use a device's **Share link** to open that device by its exact ID
(`device`); the link works for trains and other device categories. Selecting
another category or editing the search exits the individual-device view.

# Web server deployment

The server listens on `127.0.0.1:3001` by default. Put it behind a reverse
proxy that authenticates and authorizes every API and web request, and serves
HTTPS. Do not expose the server's port directly to untrusted networks. Only
override `HOST` when network isolation ensures that clients cannot bypass the
proxy. Other local processes can reach a loopback listener.

To run the published `ababoshin/iotrains:v20261226` image, copy
`webui/.env.example` to `webui/.env`, fill in the MQTT broker address and
credentials, and run `docker compose up -d` from `webui`. The `.env` file is
Git-ignored; do not commit secrets. Compose includes `emqx/emqx:latest` and
bootstraps an MQTT user from `MQTT_USERNAME` and `MQTT_PASSWORD` in `.env`.
Credentials must not contain commas, double quotes, or control characters. EMQX hashes
the password in its built-in database; this MQTT account is not a Dashboard
administrator. Bootstrap seeds missing users, but does not overwrite existing
passwords: change those through EMQX's Dashboard or API. Provision credentials
and topic ACLs for each device separately.

The web UI uses host networking on Linux (including Raspberry Pi OS) and
connects to EMQX through `MQTT_URL=mqtt://127.0.0.1:1883`. It listens on
`0.0.0.0:3001`; EMQX publishes MQTT (1883), MQTT/TLS (8883), WebSocket (8083),
secure WebSocket (8084), and Dashboard (18083) on `0.0.0.0`. Stop any existing
services using these ports first. These settings expose services on all host
interfaces: restrict them to a trusted network with a firewall, protect the
web UI and Dashboard with authenticated HTTPS, change default Dashboard
credentials, and configure trusted certificates before using TLS listeners.

Server-hosted files persist in `webui/files`, bind-mounted at `/webui/files`.
On the Pi, create it with `mkdir -p files` and `sudo chown 1000:1000 files`
from `webui` before starting Compose, so the non-root web UI can write there.
EMQX data and logs persist in named volumes. Do not remove the data volume
unless you intend to discard broker configuration and credentials.

### EMQX configuration-generator failure

If startup reports `unknown_fields` for `bootstrap_file,bootstrap_type`
followed by `call_hocon_failed`, an older cached EMQX image is being used.
These authentication settings are supported by the current `latest` image
(verified with 6.3.4 on the published AMD64/ARM64 image index), but not by
older releases such as 5.5. Compose explicitly pulls EMQX on startup.
From `webui`, refresh the image and recreate the services:

```sh
docker compose pull emqx
docker compose up -d --force-recreate emqx webui
docker compose logs --tail=100 emqx
```

Do not use `docker compose down -v`: that deletes persistent broker data.
If the data volume already contains an older broker database, back it up and
follow EMQX's supported upgrade procedure before starting the newer version.
The insecure Erlang-cookie warning is separate from the schema error.

For the current application, build from `webui` with `docker build -t iotrains-webui .`. Supply
configuration as container environment variables (or Docker's `--env-file`);
the image does not load the server's local `.env` file. To publish the port,
set `HOST=0.0.0.0` and restrict access to an authenticated reverse proxy, for
example by publishing only to the host loopback interface.

## Raspberry Pi

Use **64-bit Raspberry Pi OS** (`linux/arm64`). The Dockerfile builds the UI
on the build host and installs runtime dependencies for the target architecture;
32-bit Raspberry Pi OS is not supported by this Node.js 24 image.

From `webui`, build locally on the Pi with `docker build -t iotrains-webui .`,
or cross-build and load an ARM64 image on a machine with Docker Buildx and ARM
emulation:

```sh
docker buildx build --platform linux/arm64 --load -t iotrains-webui:raspberry-pi .
docker save -o iotrains-webui.tar iotrains-webui:raspberry-pi
```

Transfer the archive to the Pi and run `docker load -i iotrains-webui.tar`.
Run the image with your filled-in `.env` and a persistent file volume:

```sh
docker run -d --name iotrains-webui --restart unless-stopped --env-file .env \
  -p 127.0.0.1:3001:3001 -v iotrains-files:/webui/files iotrains-webui:raspberry-pi
```

For a local build, use `iotrains-webui` as the image name instead. To use your
local ARM64 build with Compose, replace its image with your local image name.

Set `MQTT_URL`, `MQTT_USERNAME` and `MQTT_PASSWORD` for the broker. Both
credential variables must be supplied together. If neither is set, the server
connects anonymously; the broker must still enforce appropriate access controls.
Configure broker ACLs by device identity: each control unit may publish only
its own `availability/<control-id>` and `report/<control-id>`, plus
`state/<device-id>`, `event/<device-id>`, `ack/<device-id>` and
`audioack/<device-id>`, `firmwareack/<device-id>`, and `file/<device-id>` for its devices. It should
subscribe only to its own device command topics, `audio/<device-id>` and
`firmware/<device-id>` and `fileack/<device-id>`. The server needs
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

In each device's Sound controls, expand **Sync sound files between device and
server** to save an existing server MP3 on the device without playback, or
retrieve an advertised device MP3 into the server library. Save/get controls
appear only when the device advertises `save_file`/`get_file`. Devices advertising
`delete_file` also offer **Delete file from device**, with confirmation. Deletion
stops current sound playback and refreshes the catalog, without deleting the
server copy or affecting the motor or lights. Upload sounds
through the Files view; device sound controls have no upload button or manual
URL field. Firmware updates remain available in a collapsed section with their
existing upload and URL inputs.

`PUT /api/v1/device/:id` accepts `FileCommand` with `function:"save_file"`,
`name`, and a hosted `url` reference, or `function:"get_file"`/`"delete_file"` and
`name`. Deletion uses the normal acknowledged device command, not a binary
transfer, and is rejected while another file transfer is active.
Names must use 5-30 ASCII bytes, not start with `.`, contain only letters,
digits, dots, underscores, or hyphens, and end in `.mp3`. Saving never overwrites
an existing device file. A successful get response contains
`{commandId,status:"executed",file:{name,url,id}}`; the retrieved file is stored
with a new unique server reference, so existing server files are preserved.
Only complete, sequential MQTT transfers are accepted. Audio save/get and OTA
transfers are serialized per device.

The train examples receive audio and firmware over MQTT; hosted files do not
require `PUBLIC_FILE_BASE_URL`. Legacy URL-based OTA devices still require it
to be an HTTP(S) base URL reachable by the devices, for example
`http://192.168.1.10:3001`. It may include a reverse-proxy path prefix. The
address must not contain credentials, a query or a fragment.

The UI accepts `.mp3`, `.ogg`, and `.wav` sound files and `.bin` firmware files
(up to 4 MiB for sound and 2 MiB for firmware). On upload, the server converts
all sound files, including MP3s, to mono, 44.1 kHz, 64 kbit/s MP3 using FFmpeg.
This trades some audio fidelity for smaller files suitable for a small speaker.
The returned name, reference, and library entry use `.mp3`. Only the finished MP3 is
stored, so playback and synchronization continue to send MP3s to devices.
Both source and converted sound files are limited to 4 MiB; conversion has a two-minute
timeout. Invalid audio returns 422, oversized output 413, missing FFmpeg 503,
and conversion timeout 504, without retaining a partial library entry.
Conversion applies to uploads only, not arbitrary playback URLs.

Files are saved to
`FILES_DIRECTORY`, defaulting to `files` under the server's working directory.
Files persist there across restarts. MQTT OTA images are limited to 2 MiB.
In Docker, mount a persistent volume and
set `FILES_DIRECTORY` to its mount path. The file names are sanitized and
given unique IDs; uploaded binaries are not validated or signed.
Uploads use multipart field `file` and require `X-IoTrains-Upload: 1`; this
header is not a substitute for authentication. The Files view lists, uploads,
downloads, renames, and deletes server-hosted sound and firmware files; it does
not manage files stored on devices. **Download** saves the hosted file using its
displayed name. For sound uploads, this is the converted MP3.
Deletion requires confirmation and
`DELETE /api/v1/files/:kind/:filename` with `X-IoTrains-File-Action: 1`.
Deleting a server file does not remove copies stored on devices. Protect the
file APIs with the same authentication and authorization as uploads.
Rename with `PATCH /api/v1/files/:kind/:filename`, the same
`X-IoTrains-File-Action: 1` header, and JSON `{ "name": "new-name.mp3" }`
(or a `.bin` name for firmware). Names may contain up to 100 letters, digits,
spaces, dots, underscores, and hyphens, and must retain the file extension.
Renaming creates a new server reference and URL; previously saved references
and links stop working. It does not rename copies on devices.

For audio URL requests, the server downloads the entire file (including HTTP
redirects) and sends it to the train over MQTT in acknowledged chunks. A train
may reject a file that exceeds its available flash even if the server accepts
the upload. Playback begins only after the complete file arrives. The server
can access private network and loopback URLs: **any authorized user can make
the server request internal services**. Protect command and upload APIs with
an authenticating, authorizing proxy and restrict outbound network access
appropriately. MQTT broker ACLs must prevent other clients from forging audio
or firmware chunks or acknowledgements. Anyone who can publish firmware frames
can install code on a train: restrict both command and MQTT access. OTA images
are not signed; image-format validation does not establish authenticity or board
compatibility.

The audio transfer topic is `audio/<device-id>`. Its binary payloads are:
`B` followed by JSON `{commandId, size}`, `D` followed by the 36-byte command
ID, a four-byte big-endian offset, and up to 2048 audio bytes; `E` followed by
the command ID finishes the transfer, while `X` followed by the ID aborts it.
The train acknowledges the begin and each chunk on `audioack/<device-id>` as
JSON `{commandId, offset, ok, error?}`, where offset is the next expected byte.
The ordinary command acknowledgement reports whether playback started after
the complete transfer; it does not mean playback finished.

For `save_file`, the audio `B` metadata also contains `function:"save_file"` and
`name`; `E` saves to SPIFFS without playback. For `get_file`, the server first
subscribes to `file/<device-id>` and sends the command to the device. The device
sends `B` JSON `{commandId,name,size}`, the same binary `D` frame format, and
`E` on `file/<device-id>`. The server sends `{commandId,offset,ok,error?}` on
`fileack/<device-id>` after each frame and stores the complete file before
acknowledging `E`. Train examples now use LittleFS; existing SPIFFS devices require
a backup and serial filesystem re-upload, not just an app OTA update (see the
[migration instructions](../../firmware/train_old/README.md#migrating-existing-spiffs-devices)).
The device streams 2048-byte chunks rather than buffering a
whole file in RAM. The server caps received files at 32 MiB and times out after
15 seconds without progress. Broker ACLs must restrict these topics to the
appropriate device and server; do not grant device-wide wildcard access.

MQTT OTA uses the same framing on `firmware/<device-id>` and
`firmwareack/<device-id>`. After `E`, the ordinary acknowledgement confirms
the image was validated and selected for boot; it does not confirm the device
restarted successfully. The train stops its motor before writing and rejects
commands during the transfer. Reinstalling the new partition layout initially
requires a serial flash and replaces the filesystem.
