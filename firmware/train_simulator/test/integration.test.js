"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const net = require("node:net");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const aedes = require("aedes");
const mqtt = require("mqtt");
const { createSimulator } = require("../src/train");

test("rejects invalid MQTT identities", () => {
  assert.throws(() => createSimulator({ deviceId: "" }), /Invalid control or device ID/);
  assert.throws(() => createSimulator({ controlId: "bad/id" }), /Invalid control or device ID/);
});

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

async function waitFor(fn, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await fn();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error("Timed out waiting for integration test condition");
}

test("simulator rejects out-of-order audio and accepts a new transfer", { timeout: 10000 }, async t => {
  const broker = aedes();
  const brokerServer = net.createServer(broker.handle);
  const port = await listen(brokerServer);
  const url = `mqtt://127.0.0.1:${port}`;
  const ready = new Promise(resolve => broker.on("subscribe", subscriptions => {
    if (subscriptions.some(subscription => subscription.topic === "audio/audio-test")) resolve();
  }));
  const simulator = createSimulator({ url, controlId: "unit", deviceId: "audio-test" });
  const client = mqtt.connect(url);
  t.after(async () => {
    await simulator.close();
    await new Promise(resolve => client.end(true, resolve));
    await new Promise(resolve => broker.close(resolve));
    await new Promise(resolve => brokerServer.close(resolve));
  });
  await once(client, "connect");
  await new Promise((resolve, reject) => client.subscribe(["audioack/audio-test", "firmwareack/audio-test"], error => error ? reject(error) : resolve()));
  await ready;
  const id = "12345678-1234-1234-1234-123456789abc";
  async function exchange(frame, topic = "audio/audio-test") {
    const response = once(client, "message");
    client.publish(topic, frame);
    const [, payload] = await response;
    return JSON.parse(payload.toString());
  }
  const start = Buffer.from(`B${JSON.stringify({ commandId: id, size: 4 })}`);
  assert.equal((await exchange(start)).ok, true);
  const bad = Buffer.alloc(42);
  bad.write("D", 0); bad.write(id, 1); bad.writeUInt32BE(3, 37); bad[41] = 9;
  assert.equal((await exchange(bad)).ok, false);
  assert.equal((await exchange(start)).ok, true);
  client.publish("audio/audio-test", Buffer.from(`X${id}`));
  assert.equal((await exchange(start, "firmware/audio-test")).ok, true);
  assert.equal((await exchange(bad, "firmware/audio-test")).ok, false);
  assert.equal((await exchange(start, "firmware/audio-test")).ok, true);
  client.publish("firmware/audio-test", Buffer.from(`X${id}`));
});

test("web server discovers and controls a real MQTT train simulator", { timeout: 60000 }, async t => {
  const broker = aedes();
  const brokerServer = net.createServer(broker.handle);
  const mqttPort = await listen(brokerServer);
  const audio = Buffer.alloc(210695);
  for (let i = 0; i < audio.length; ++i) audio[i] = i % 251;
  const firmware = Buffer.alloc(9000, 0x55);
  firmware[0] = 0xe9;
  const maximumFirmware = Buffer.alloc(2 * 1024 * 1024, 0x55);
  maximumFirmware[0] = 0xe9;
  let resolveSlow;
  const slowStarted = new Promise(resolve => { resolveSlow = resolve; });
  let resolveSlowFirmware;
  const slowFirmwareStarted = new Promise(resolve => { resolveSlowFirmware = resolve; });
  const audioServer = http.createServer((req, res) => {
    if (req.url === "/sound.mp3") { res.writeHead(200); res.end(audio); }
    else if (req.url === "/firmware.bin") { res.writeHead(200); res.end(firmware); }
    else if (req.url === "/maximum.bin") { res.writeHead(200); res.end(maximumFirmware); }
    else if (req.url === "/too-large.bin") { res.writeHead(200, { "Content-Length": 2 * 1024 * 1024 + 1 }); res.flushHeaders(); }
    else if (req.url === "/large.mp3") { res.writeHead(200); res.end(Buffer.alloc(6 * 1024 * 1024 + 1)); }
    else if (req.url === "/slow.mp3") { res.writeHead(200); res.flushHeaders(); resolveSlow(); }
    else if (req.url === "/slow-firmware") { res.writeHead(200); res.flushHeaders(); resolveSlowFirmware(); }
    else if (req.url === "/redirect") { res.writeHead(302, { Location: "/sound.mp3" }); res.end(); }
    else if (req.url === "/oversize") { res.writeHead(200, { "Content-Length": 32 * 1024 * 1024 + 1 }); res.flushHeaders(); }
    else { res.writeHead(404); res.end(); }
  });
  const audioPort = await listen(audioServer);
  const files = fs.mkdtempSync(path.join(os.tmpdir(), "iotrains-integration-"));
  const sounds = path.join(files, "train-sounds");
  fs.mkdirSync(sounds);
  fs.writeFileSync(path.join(sounds, "whistle.mp3"), audio);
  fs.writeFileSync(path.join(sounds, "invalid name.mp3"), audio);
  fs.writeFileSync(path.join(sounds, "uppercase.MP3"), audio);
  const portReservation = net.createServer();
  const httpPort = await listen(portReservation);
  await new Promise(resolve => portReservation.close(resolve));
  const serverDir = path.resolve(__dirname, "..", "..", "..", "webui", "server");
  const child = spawn(process.execPath, ["-r", "ts-node/register", path.join(serverDir, "src", "app.ts")], {
    cwd: serverDir,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(httpPort), MQTT_URL: `mqtt://127.0.0.1:${mqttPort}`,
      COMMAND_TIMEOUT_MS: "1000", FILES_DIRECTORY: path.join(files, "hosted"), PUBLIC_FILE_BASE_URL: "" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", chunk => { log += chunk; });
  child.stderr.on("data", chunk => { log += chunk; });
  let simulator;
  t.after(async () => {
    if (simulator) await simulator.close();
    if (child.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
    await new Promise(resolve => broker.close(resolve));
    await new Promise(resolve => brokerServer.close(resolve));
    await new Promise(resolve => audioServer.close(resolve));
    fs.rmSync(files, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${httpPort}`;
  await waitFor(async () => {
    if (child.exitCode !== null) throw new Error(`Web server exited: ${log}`);
    try { return (await fetch(`${base}/api/v1/device`)).ok; } catch { return false; }
  });
  simulator = createSimulator({ url: `mqtt://127.0.0.1:${mqttPort}`, controlId: "test-unit", deviceId: "test-train", audioDirectory: sounds });
  await waitFor(async () => {
    const devices = await (await fetch(`${base}/api/v1/device`)).json();
    return devices.some(info => info.device.id === "test-train" && info.online);
  });
  const devices = await (await fetch(`${base}/api/v1/device`)).json();
  assert.equal(devices[0].device.category, "train");
  assert.deepEqual(devices[0].device.capabilities.find(capability => capability.id === "sound").parameters.soundIds,
    ["whistle.mp3"]);
  const command = body => fetch(`${base}/api/v1/device/test-train`, {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  });
  let response = await command({ discriminator: "TrainCommand", function: "move_backward", speed: 42 });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "executed");
  assert.equal(simulator.snapshot().speed, 42);
  assert.equal(simulator.snapshot().direction, "backward");
  await waitFor(async () => {
    const devices = await (await fetch(`${base}/api/v1/device`)).json();
    return devices[0]?.state?.speed === 42;
  });
  const firmwareForm = new FormData();
  firmwareForm.append("file", new Blob([firmware]), "train.bin");
  response = await fetch(`${base}/api/v1/files/firmware`, {
    method: "POST", headers: { "X-IoTrains-Upload": "1" }, body: firmwareForm
  });
  assert.equal(response.status, 201);
  const hostedFirmware = await response.json();
  assert.match(hostedFirmware.id, /^server-file:/);
  response = await command({ discriminator: "OtaCommand", function: "update", url: hostedFirmware.id });
  assert.equal(response.status, 200);
  assert.equal(simulator.snapshot().speed, 0);
  assert.deepEqual(simulator.snapshot().firmwareData, firmware);
  response = await command({ discriminator: "OtaCommand", function: "update", url: `http://127.0.0.1:${audioPort}/firmware.bin` });
  assert.equal(response.status, 200);
  assert.deepEqual(simulator.snapshot().firmwareData, firmware);
  response = await command({ discriminator: "OtaCommand", function: "update", url: `http://127.0.0.1:${audioPort}/maximum.bin` });
  assert.equal(response.status, 200);
  assert.deepEqual(simulator.snapshot().firmwareData, maximumFirmware);
  response = await command({ discriminator: "OtaCommand", function: "update", url: `http://127.0.0.1:${audioPort}/too-large.bin` });
  assert.equal(response.status, 413);
  response = await command({ discriminator: "OtaCommand", function: "update", url: "server-file:../../bad.bin" });
  assert.equal(response.status, 400);
  const cancelled = new AbortController();
  const pendingFirmware = fetch(`${base}/api/v1/device/test-train`, {
    method: "PUT", headers: { "content-type": "application/json" }, signal: cancelled.signal,
    body: JSON.stringify({ discriminator: "OtaCommand", function: "update", url: `http://127.0.0.1:${audioPort}/slow-firmware` })
  }).then(() => null, error => error.name);
  await slowFirmwareStarted;
  response = await command({ discriminator: "TrainCommand", function: "move_forward", speed: 20 });
  assert.equal(response.status, 409);
  cancelled.abort();
  assert.equal(await pendingFirmware, "AbortError");
  await waitFor(async () => (await command({ discriminator: "LightCommand", function: "off", name: "fwd" })).status === 200);
  response = await command({ discriminator: "LightCommand", function: "on", name: "fwd" });
  assert.equal(response.status, 200);
  assert.equal(simulator.snapshot().lights.fwd, true);
  response = await command({ discriminator: "Mp3Command", function: "play_id", url: "whistle.mp3" });
  assert.equal(response.status, 200);
  assert.equal(simulator.snapshot().sound, "whistle.mp3");
  response = await command({ discriminator: "Mp3Command", function: "play_id", url: "unknown.mp3" });
  assert.equal(response.status, 422);
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: `http://127.0.0.1:${audioPort}/sound.mp3` });
  assert.equal(response.status, 200);
  assert.equal(simulator.snapshot().sound, "transferred");
  assert.deepEqual(simulator.snapshot().audioData, audio);
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: `http://127.0.0.1:${audioPort}/redirect` });
  assert.equal(response.status, 200);
  assert.deepEqual(simulator.snapshot().audioData, audio);
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: `http://127.0.0.1:${audioPort}/missing.mp3` });
  assert.equal(response.status, 502);
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: `http://127.0.0.1:${audioPort}/oversize` });
  assert.equal(response.status, 413);
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: `http://127.0.0.1:${audioPort}/large.mp3` });
  assert.equal(response.status, 422);
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: "server-file:../../bad.mp3" });
  assert.equal(response.status, 400);
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: "server-file:12345678-1234-1234-1234-123456789abc--missing.mp3" });
  assert.equal(response.status, 404);
  const form = new FormData();
  const uploadedAudio = fs.readFileSync(path.join(__dirname, "..", "..", "train_ai", "data", "seoul_metro.mp3"));
  form.append("file", new Blob([uploadedAudio]), "hosted.mp3");
  response = await fetch(`${base}/api/v1/files/audio`, { method: "POST", headers: { "X-IoTrains-Upload": "1" }, body: form });
  assert.equal(response.status, 201);
  const hosted = await response.json();
  assert.match(hosted.id, /^server-file:/);
  const hostedAudio = fs.readFileSync(path.join(files, "hosted", "audio", hosted.id.slice("server-file:".length)));
  const stored = await (await fetch(`${base}/api/v1/files/audio`)).json();
  assert.deepEqual(stored, [hosted]);
  const previousSound = simulator.snapshot().sound;
  response = await command({ discriminator: "FileCommand", function: "save_file", url: hosted.id, name: "saved.mp3" });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "executed");
  assert.equal(simulator.snapshot().sound, previousSound);
  assert.deepEqual(fs.readFileSync(path.join(sounds, "saved.mp3")), hostedAudio);
  await waitFor(async () => (await (await fetch(`${base}/api/v1/device`)).json())[0].device.capabilities
    .find(capability => capability.id === "sound").parameters.soundIds.includes("saved.mp3"));
  response = await command({ discriminator: "FileCommand", function: "save_file", url: hosted.id, name: "saved.mp3" });
  assert.equal(response.status, 422);
  assert.deepEqual(fs.readFileSync(path.join(sounds, "saved.mp3")), hostedAudio);
  response = await command({ discriminator: "FileCommand", function: "get_file", name: "saved.mp3" });
  assert.equal(response.status, 200);
  const received = await response.json();
  assert.equal(received.status, "executed");
  assert.equal(received.file.name, "saved.mp3");
  assert.deepEqual(fs.readFileSync(path.join(files, "hosted", "audio", received.file.id.slice("server-file:".length))), hostedAudio);
  assert.equal(simulator.snapshot().sound, previousSound);
  response = await command({ discriminator: "FileCommand", function: "get_file", name: "../saved.mp3" });
  assert.equal(response.status, 400);
  response = await command({ discriminator: "FileCommand", function: "get_file", name: "missing.mp3" });
  assert.equal(response.status, 422);
  const filePublish = simulator.client.publish;
  const countBeforeMalformed = (await (await fetch(`${base}/api/v1/files/audio`)).json()).length;
  for (const malformed of ["offset", "incomplete"]) {
    let corrupted = false;
    simulator.client.publish = function(topic, payload, ...args) {
      if (topic === "file/test-train" && payload[0] === 68 && !corrupted) {
        corrupted = true;
        if (malformed === "offset") {
          payload = Buffer.from(payload);
          payload.writeUInt32BE(1, 37);
        } else payload = Buffer.from(`E${payload.toString("ascii", 1, 37)}`);
      }
      return filePublish.call(this, topic, payload, ...args);
    };
    try {
      response = await command({ discriminator: "FileCommand", function: "get_file", name: "saved.mp3" });
      assert.equal(response.status, 422);
      assert.equal((await (await fetch(`${base}/api/v1/files/audio`)).json()).length, countBeforeMalformed);
    } finally { simulator.client.publish = filePublish; }
  }
  response = await command({ discriminator: "FileCommand", function: "get_file", name: "saved.mp3" });
  assert.equal(response.status, 200);
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: hosted.id });
  assert.equal(response.status, 200);
  assert.deepEqual(simulator.snapshot().audioData, hostedAudio);
  const originalPublish = simulator.client.publish;
  simulator.client.publish = function(topic, ...args) {
    if (topic === "audioack/test-train") return this;
    return originalPublish.call(this, topic, ...args);
  };
  try {
    response = await command({ discriminator: "Mp3Command", function: "play_url", url: hosted.id });
    assert.equal(response.status, 504);
  } finally {
    simulator.client.publish = originalPublish;
  }
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: hosted.id });
  assert.equal(response.status, 200);
  let resolveFinalAck;
  const finalAckSuppressed = new Promise(resolve => { resolveFinalAck = resolve; });
  simulator.client.publish = function(topic, ...args) {
    if (topic === "ack/test-train") {
      simulator.client.publish = originalPublish;
      resolveFinalAck();
      return this;
    }
    return originalPublish.call(this, topic, ...args);
  };
  const awaitingPlayback = command({ discriminator: "Mp3Command", function: "play_url", url: hosted.id });
  await finalAckSuppressed;
  response = await command({ discriminator: "Mp3Command", function: "stop_play", url: "" });
  assert.equal(response.status, 200);
  assert.equal((await awaitingPlayback).status, 499);
  const slow = command({ discriminator: "Mp3Command", function: "play_url", url: `http://127.0.0.1:${audioPort}/slow.mp3` });
  await slowStarted;
  response = await command({ discriminator: "FileCommand", function: "delete_file", name: "saved.mp3" });
  assert.equal(response.status, 409);
  assert(fs.existsSync(path.join(sounds, "saved.mp3")));
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: hosted.id });
  assert.equal(response.status, 409);
  response = await command({ discriminator: "Mp3Command", function: "stop_play", url: "" });
  assert.equal(response.status, 200);
  assert.equal((await slow).status, 499);
  assert.equal(simulator.snapshot().sound, null);
  response = await command({ discriminator: "TrainCommand", function: "move_forward", speed: 101 });
  assert.equal(response.status, 400);
  await simulator.close();
  simulator = null;
  await waitFor(async () => {
    const devices = await (await fetch(`${base}/api/v1/device`)).json();
    return devices[0] && !devices[0].online;
  });
  response = await command({ discriminator: "TrainCommand", function: "break", speed: 0 });
  assert.equal(response.status, 409);
  simulator = createSimulator({ url: `mqtt://127.0.0.1:${mqttPort}`, controlId: "test-unit", deviceId: "test-train", audioDirectory: sounds });
  await waitFor(async () => (await (await fetch(`${base}/api/v1/device`)).json())[0]?.online);
  response = await command({ discriminator: "Mp3Command", function: "play_id", url: "saved.mp3" });
  assert.equal(response.status, 200);
  assert.equal(simulator.snapshot().sound, "saved.mp3");
  const serverFilesBeforeDelete = await (await fetch(`${base}/api/v1/files/audio`)).json();
  response = await command({ discriminator: "FileCommand", function: "delete_file", name: "../saved.mp3" });
  assert.equal(response.status, 400);
  assert.equal(simulator.snapshot().sound, "saved.mp3");
  response = await command({ discriminator: "FileCommand", function: "delete_file", name: "missing.mp3" });
  assert.equal(response.status, 422);
  assert.equal(simulator.snapshot().sound, "saved.mp3");
  response = await command({ discriminator: "FileCommand", function: "delete_file", name: "saved.mp3" });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "executed");
  assert.equal(simulator.snapshot().sound, null);
  assert(!fs.existsSync(path.join(sounds, "saved.mp3")));
  assert.deepEqual(await (await fetch(`${base}/api/v1/files/audio`)).json(), serverFilesBeforeDelete);
  await waitFor(async () => !(await (await fetch(`${base}/api/v1/device`)).json())[0].device.capabilities
    .find(capability => capability.id === "sound").parameters.soundIds.includes("saved.mp3"));
  response = await command({ discriminator: "Mp3Command", function: "play_id", url: "saved.mp3" });
  assert.equal(response.status, 422);
  response = await command({ discriminator: "FileCommand", function: "save_file", name: "saved.mp3", url: hosted.id });
  assert.equal(response.status, 200);
  assert.deepEqual(fs.readFileSync(path.join(sounds, "saved.mp3")), hostedAudio);
});
