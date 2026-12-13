"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const net = require("node:net");
const path = require("node:path");
const test = require("node:test");
const aedes = require("aedes");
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

test("web server discovers and controls a real MQTT train simulator", { timeout: 30000 }, async t => {
  const broker = aedes();
  const brokerServer = net.createServer(broker.handle);
  const mqttPort = await listen(brokerServer);
  const portReservation = net.createServer();
  const httpPort = await listen(portReservation);
  await new Promise(resolve => portReservation.close(resolve));
  const serverDir = path.resolve(__dirname, "..", "..", "..", "webui", "server");
  const child = spawn(process.execPath, ["-r", "ts-node/register", path.join(serverDir, "src", "app.ts")], {
    cwd: serverDir,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(httpPort), MQTT_URL: `mqtt://127.0.0.1:${mqttPort}`, COMMAND_TIMEOUT_MS: "1000" },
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
  });
  const base = `http://127.0.0.1:${httpPort}`;
  await waitFor(async () => {
    if (child.exitCode !== null) throw new Error(`Web server exited: ${log}`);
    try { return (await fetch(`${base}/api/v1/device`)).ok; } catch { return false; }
  });
  simulator = createSimulator({ url: `mqtt://127.0.0.1:${mqttPort}`, controlId: "test-unit", deviceId: "test-train" });
  await waitFor(async () => {
    const devices = await (await fetch(`${base}/api/v1/device`)).json();
    return devices.some(info => info.device.id === "test-train" && info.online);
  });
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
  response = await command({ discriminator: "LightCommand", function: "on", name: "fwd" });
  assert.equal(response.status, 200);
  assert.equal(simulator.snapshot().lights.fwd, true);
  response = await command({ discriminator: "Mp3Command", function: "play_id", url: "tone" });
  assert.equal(response.status, 200);
  assert.equal(simulator.snapshot().sound, "tone");
  response = await command({ discriminator: "Mp3Command", function: "play_url", url: "http://example.test/test.mp3" });
  assert.equal(response.status, 200);
  assert.equal(simulator.snapshot().sound, "http://example.test/test.mp3");
  response = await command({ discriminator: "Mp3Command", function: "stop_play", url: "" });
  assert.equal(response.status, 200);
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
});
