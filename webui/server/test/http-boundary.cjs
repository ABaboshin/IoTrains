const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { once } = require("node:events");

async function main() {
  const listener = net.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));

  const child = spawn(process.execPath, [
    "-r", "ts-node/register",
    "-r", path.join(__dirname, "mock-mqtt.cjs"),
    path.join(__dirname, "..", "src", "app.ts")
  ], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), MQTT_USERNAME: "", MQTT_PASSWORD: "", COMMAND_TIMEOUT_MS: "100" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  try {
    const base = `http://127.0.0.1:${port}`;
    let response;
    let devices;
    for (let attempt = 0; attempt < 100; ++attempt) {
      if (child.exitCode !== null) throw new Error(`Server exited: ${output}`);
      try {
        response = await fetch(`${base}/api/v1/device`);
        devices = await response.json();
        if (devices.length > 0 && devices[0].state) break;
      } catch {
        // The server may not have started yet.
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(response && devices?.[0]?.state, `Server or MQTT report not ready: ${output}`);
    assert.equal(devices[0].device.id, "train");
    assert.equal(devices.length, 1);
    assert.equal(devices[0].device.capabilities.length, 3);
    assert.equal(devices[0].state.speed, 50);
    assert.equal(devices[0].online, true);
    assert(devices[0].lastSeen > 0);
    const send = (device, body) => fetch(`${base}/api/v1/device/${device}`, {
      method: "PUT", headers: { "Content-Type": "application/json", Origin: "https://untrusted.example" },
      body: JSON.stringify(body)
    });
    response = await send("train", { discriminator: "TrainCommand", function: "move_backward", speed: 50 });
    assert.equal(response.status, 200);
    const acknowledgement = await response.json();
    assert.equal(acknowledgement.status, "executed");
    assert.match(acknowledgement.commandId, /^[0-9a-f-]{36}$/);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    response = await send("train", { discriminator: "TrainCommand", function: "break", speed: 0 });
    assert.equal(response.status, 422);
    assert.equal((await response.json()).error, "Motor error");
    response = await send("train", { discriminator: "TrainCommand", function: "move_forward", speed: 20 });
    assert.equal(response.status, 504);
    assert.equal((await send("train", { discriminator: "TrainCommand", function: "move_forward", speed: 101 })).status, 400);
    assert.equal((await send("unknown", { discriminator: "Command", function: "on" })).status, 404);
    assert.equal((await send("train", { discriminator: "Command", function: "unknown" })).status, 400);
    response = await send("train", { discriminator: "Command", function: "off" });
    assert.equal(response.status, 503);
    assert.equal((await send("train", { discriminator: "Command", function: "on" })).status, 409);
  } finally {
    child.kill();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
