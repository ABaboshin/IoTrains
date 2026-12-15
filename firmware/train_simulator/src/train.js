"use strict";

const mqtt = require("mqtt");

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
  const capabilities = [
    { id: "motor", type: "train", value: "", operations: ["move_forward", "move_backward", "break"], parameters: { speed: { minimum: 0, maximum: 100 } } },
    ...["fwd", "rev"].map(name => ({ id: `light:${name}`, type: "light", value: name, operations: ["on", "off"], parameters: {} })),
    { id: "sound", type: "player", value: "", operations: ["play_id", "play_url", "stop_play"], parameters: { soundIds: ["tone", "sample"] } }
  ];

  const publish = (topic, payload) => client.publish(topic, JSON.stringify(payload), error => {
    if (error) console.error(`Simulator publish failed on ${topic}:`, error.message);
  });
  const report = () => publish(`report/${controlId}`, {
    id: controlId, devices: [{ id: deviceId, capabilities }]
  });
  const interval = setInterval(() => { if (client.connected) report(); }, 5000);
  client.on("connect", () => {
    client.subscribe(deviceId, (error, granted) => {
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
  client.on("offline", () => { speed = 0; direction = "stop"; sound = null; });
  client.on("error", error => console.error("Simulator MQTT error:", error.message));
  client.on("message", (topic, payload) => {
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
    if (command.discriminator === "TrainCommand" && command.capabilityId === "motor") {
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
        sound = null; ok = true;
      } else if (command.function === "play_id" && ["tone", "sample"].includes(command.url)) {
        sound = command.url; ok = true;
      } else if (command.function === "play_url" && typeof command.url === "string") {
        try {
          const parsed = new URL(command.url);
          if (parsed.protocol === "http:" || parsed.protocol === "https:") {
            sound = command.url; ok = true;
          }
        } catch { error = "Invalid sound URL"; }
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
    snapshot: () => ({ speed, direction, lights: { ...lights }, sound }),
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
    deviceId: process.env.DEVICE_ID
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => simulator.close().then(() => process.exit(0)));
  }
}

module.exports = { createSimulator };
