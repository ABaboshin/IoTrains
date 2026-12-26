"use strict";

const mqtt = require("mqtt");
const fs = require("node:fs");
const path = require("node:path");

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId = id => typeof id === "string" && id.length > 0 &&
  Buffer.byteLength(id, "utf8") <= 128 && !/[\/+#\u0000]/.test(id);

function createSimulator(options = {}) {
  const controlId = options.controlId ?? "simulator";
  const deviceId = options.deviceId ?? "simulated_train";
  if (!validId(controlId) || !validId(deviceId)) throw new Error("Invalid control or device ID");
  if ((options.username === undefined) !== (options.password === undefined))
    throw new Error("Set both MQTT username and password, or neither");

  const availability = `availability/${controlId}`;
  const audioDirectory = options.audioDirectory ?? path.join(__dirname, "..", "sounds");
  const soundIds = fs.readdirSync(audioDirectory, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^(?!\.)[A-Za-z0-9_.-]{1,26}\.mp3$/.test(entry.name))
    .slice(0, 16).map(entry => entry.name).sort();
  console.log(`Creating simulator with controlId=${controlId} and deviceId=${deviceId} [url=${options.url ?? "mqtt://127.0.0.1:1883"}]`);
  const client = mqtt.connect(options.url ?? "mqtt://127.0.0.1:1883", {
    clientId: controlId,
    username: options.username,
    password: options.password,
    will: { topic: availability, payload: "offline", qos: 0, retain: true }
  });
  let speed = 0;
  let direction = "stop";
  const lights = { fwd: false, rev: false };
  let sound = null;
  let audioData = null;
  let firmwareData = null;
  let transfer = null;
  const capabilities = [
    { id: "motor", type: "train", value: "", operations: ["move_forward", "move_backward", "break"], parameters: { speed: { minimum: 0, maximum: 100 } } },
    ...["fwd", "rev"].map(name => ({ id: `light:${name}`, type: "light", value: name, operations: ["on", "off"], parameters: {} })),
    { id: "sound", type: "player", value: "", operations: ["play_id", "play_url", "stop_play"], parameters: { soundIds } },
    { id: "ota", type: "ota", value: "", operations: ["update"], parameters: { transport: "mqtt", maximumSize: 2 * 1024 * 1024 } }
  ];

  const publish = (topic, payload) => client.publish(topic, JSON.stringify(payload), error => {
    if (error) console.error(`Simulator publish failed on ${topic}:`, error.message);
  });
  const report = () => publish(`report/${controlId}`, {
    id: controlId, devices: [{ id: deviceId, category: "train", capabilities }]
  });
  const interval = setInterval(() => {
    if (transfer && Date.now() - transfer.lastActivity >= 15000) transfer = null;
    if (client.connected) report();
  }, 5000);
  client.on("connect", () => {
    client.subscribe([deviceId, `audio/${deviceId}`, `firmware/${deviceId}`], (error, granted) => {
      if (error || !granted || granted.some(item => item.qos === 128)) {
        console.error("Simulator subscription failed:", error?.message || "subscription rejected");
        client.end(true);
        return;
      }
      client.publish(availability, "online", { retain: true }, error => {
        if (error) console.error("Failed to publish simulator availability:", error.message);
        else report();
      });
    });
  });
  client.on("offline", () => { speed = 0; direction = "stop"; sound = null; transfer = null; });
  client.on("error", error => console.error("Simulator MQTT error:", error.message));
  client.on("message", (topic, payload) => {
    if (topic === `audio/${deviceId}` || topic === `firmware/${deviceId}`) {
      const transferKind = topic === `audio/${deviceId}` ? "audio" : "firmware";
      const kind = payload.toString("ascii", 0, 1);
      if (kind === "B") {
        let start;
        try { start = JSON.parse(payload.subarray(1).toString()); }
        catch { console.warn("Ignoring malformed audio transfer"); return; }
        if (!start || typeof start.commandId !== "string" || !uuid.test(start.commandId)) return;
        const limit = transferKind === "firmware" ? 2 * 1024 * 1024 : 0x3f0000 - 64 * 1024;
        const valid = Number.isSafeInteger(start.size) && start.size > 0 && start.size <= limit && !transfer;
        if (valid) {
          transfer = { kind: transferKind, id: start.commandId, size: start.size, received: 0, parts: [], lastActivity: Date.now() };
          if (transferKind === "firmware") { speed = 0; direction = "stop"; sound = null; }
        }
        publish(`${transferKind}ack/${deviceId}`, { commandId: start.commandId, offset: 0, ok: valid,
          ...(!valid ? { error: `${transferKind} transfer is busy or exceeds available space` } : {}) });
        return;
      }
      const id = payload.toString("ascii", 1, 37);
      if (!uuid.test(id)) return;
      if (kind === "X") { if (transfer?.kind === transferKind && transfer.id === id) transfer = null; return; }
      if (kind === "D") {
        const offset = payload.length >= 41 ? payload.readUInt32BE(37) : -1;
        const bytes = payload.subarray(41);
        const valid = transfer?.kind === transferKind && transfer.id === id && offset === transfer.received && bytes.length > 0 &&
          bytes.length <= 2048 && offset + bytes.length <= transfer.size;
        if (valid) {
          transfer.parts.push(Buffer.from(bytes));
          transfer.received += bytes.length;
          transfer.lastActivity = Date.now();
        }
        publish(`${transferKind}ack/${deviceId}`, { commandId: id, offset: valid ? transfer.received : Math.max(offset, 0), ok: !!valid,
          ...(!valid ? { error: `Invalid ${transferKind} transfer chunk` } : {}) });
        if (!valid && transfer?.kind === transferKind && transfer.id === id) transfer = null;
        return;
      }
      if (kind === "E" && payload.length === 37) {
        const valid = transfer?.kind === transferKind && transfer.id === id && transfer.received === transfer.size;
        if (valid) {
          const bytes = Buffer.concat(transfer.parts, transfer.size);
          if (transferKind === "audio") { audioData = bytes; sound = "transferred"; }
          else firmwareData = bytes;
        }
        if (transfer?.kind === transferKind && transfer.id === id) transfer = null;
        const operation = transferKind === "audio" ? "play_url" : "update";
        publish(`state/${deviceId}`, { id: deviceId, discriminator: "State", ok: !!valid,
          command: { function: operation }, ...(!valid ? { description: `Incomplete ${transferKind} transfer` } : {}) });
        publish(`ack/${deviceId}`, { deviceId, commandId: id, ok: !!valid,
          ...(!valid ? { error: `Incomplete ${transferKind} transfer` } : {}) });
        return;
      }
      return;
    }
    if (topic !== deviceId) return;
    let command;
    try { command = JSON.parse(payload.toString()); }
    catch { console.warn("Ignoring malformed command"); return; }
    if (!command || typeof command.commandId !== "string" || !uuid.test(command.commandId)) {
      console.warn("Ignoring command without valid command ID");
      return;
    }

    let error = "Unsupported or invalid command";
    let ok = false;
    let trainCommand = false;
    if (transfer?.kind === "firmware") {
      error = "Firmware update in progress";
    } else if (command.discriminator === "TrainCommand" && command.capabilityId === "motor") {
      trainCommand = true;
      if (command.function === "break") {
        speed = 0; direction = "stop"; ok = true;
      } else if (["move_forward", "move_backward"].includes(command.function) &&
                 Number.isInteger(command.speed) && command.speed >= 0 && command.speed <= 100) {
        speed = command.speed;
        direction = command.function === "move_forward" ? "forward" : "backward";
        ok = true;
      }
    } else if (command.discriminator === "LightCommand" &&
               (command.name === "fwd" || command.name === "rev") &&
               command.capabilityId === `light:${command.name}` &&
               ["on", "off"].includes(command.function)) {
      lights[command.name] = command.function === "on";
      ok = true;
    } else if (command.discriminator === "Mp3Command" && command.capabilityId === "sound") {
      if (command.function === "stop_play" && command.url === "") {
        sound = null; transfer = null; ok = true;
      } else if (command.function === "play_id" && soundIds.includes(command.url)) {
        sound = command.url; ok = true;
      }
    }
    const state = {
      id: deviceId, discriminator: trainCommand && ok ? "TrainState" : "State",
      ok, command: { function: command.function },
      ...(trainCommand && ok ? { speed, direction } : {}),
      ...(!ok ? { description: error } : {})
    };
    publish(`state/${deviceId}`, state);
    publish(`ack/${deviceId}`, {
      deviceId, commandId: command.commandId, ok, ...(!ok ? { error } : {})
    });
  });
  return {
    client,
    snapshot: () => ({ speed, direction, lights: { ...lights }, sound, audioData, firmwareData }),
    close: () => new Promise(resolve => {
      clearInterval(interval);
      if (!client.connected) return client.end(true, resolve);
      client.publish(availability, "offline", { retain: true }, error => {
        if (error) console.error("Failed to publish simulator offline status:", error.message);
        client.end(false, resolve);
      });
    })
  };
}

if (require.main === module) {
  const simulator = createSimulator({
    url: process.env.MQTT_URL,
    username: process.env.MQTT_USERNAME,
    password: process.env.MQTT_PASSWORD,
    controlId: process.env.CONTROL_ID,
    deviceId: process.env.DEVICE_ID,
    audioDirectory: process.env.AUDIO_DIRECTORY
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => simulator.close().then(() => process.exit(0)));
  }
}

module.exports = { createSimulator };
