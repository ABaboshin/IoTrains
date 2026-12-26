import path from "path";
import express, { NextFunction, Request, RequestHandler, Response } from "express";
import { Command, Convert, ControlUnit, State, DeviceInfo, Device, Event, CapabilityType, Function as Operation } from "../../common";
import { connect } from "mqtt";
import { randomUUID } from "crypto";
import { registerFileRoutes } from "./files";
import { FileTransferError, loadFile, receiveFile, transferFile } from "./file-transfer";

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST || "127.0.0.1";
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  throw new Error("PORT must be an integer between 0 and 65535");
}
const MQTT_URL = process.env.MQTT_URL || "mqtt://192.168.31.208";
const MQTT_USERNAME = process.env.MQTT_USERNAME;
const MQTT_PASSWORD = process.env.MQTT_PASSWORD;
if ((MQTT_USERNAME === undefined) !== (MQTT_PASSWORD === undefined)) {
  throw new Error("Set both MQTT_USERNAME and MQTT_PASSWORD, or neither");
}
if (MQTT_USERNAME === undefined) {
  console.warn("MQTT credentials are not configured; ensure broker access is restricted");
}
const client = connect(MQTT_URL, { username: MQTT_USERNAME, password: MQTT_PASSWORD });

const reportQueue = "report";
const stateQueue = "state";
const eventQueue = "event";
const ackQueue = "ack";
const availabilityPrefix = "availability/";
const commandTimeout = Number(process.env.COMMAND_TIMEOUT_MS ?? 10000);
if (!Number.isInteger(commandTimeout) || commandTimeout < 1 || commandTimeout > 120000) {
  throw new Error("COMMAND_TIMEOUT_MS must be between 1 and 120000");
}
const reportTimeout = 15000;

interface PendingCommand {
  deviceId: string;
  finish: (status: number, body: object) => void;
}
const pending = new Map<string, PendingCommand>();
const activeTransfers = new Map<string, { kind: "audio" | "firmware"; controller: AbortController }>();
const availability = new Map<string, boolean>();
const lastSeen = new Map<string, number>();
let subscriptionsReady = false;

client.on("connect", () => {
  console.log("connected");
  subscriptionsReady = false;
  client.subscribe([`${reportQueue}/+`, `${stateQueue}/+`, `${eventQueue}/+`, `${ackQueue}/+`, `${availabilityPrefix}+`, "audioack/+", "firmwareack/+", "file/+"], (error, granted) => {
    if (error || !granted || granted.some(item => item.qos === 128)) {
      console.warn("MQTT subscriptions failed", error?.message ?? "subscription rejected");
      return;
    }
    subscriptionsReady = true;
  });
});

function onDisconnect() {
  subscriptionsReady = false;
  availability.clear();
  for (const command of Array.from(pending.values())) {
    command.finish(503, { error: "MQTT connection lost; execution is unknown" });
  }
  for (const transfer of activeTransfers.values()) transfer.controller.abort();
}
client.on("offline", onDisconnect);
client.on("close", onDisconnect);

client.on("error", (err) => {
  console.warn("MQTT error:", err.message);
});

let units = new Map<string, ControlUnit>();
let states = new Map<string, State>();
let events = new Array<Event>();

client.on("message", (topic, message) => {
  try {
    if (topic.startsWith(`${reportQueue}/`)) {
      const cu = Convert.toControlUnit(message.toString());
      if (!validTopicId(cu.id) || topic !== `${reportQueue}/${cu.id}` ||
          cu.devices.some(device => !validTopicId(device.id)))
        throw new Error("Invalid report ID");
      const categories = new Map<string, Device["category"]>();
      for (const device of cu.devices) {
        const category = categories.get(device.id);
        if (category && device.category && category !== device.category)
          throw new Error("Conflicting device categories");
        if (device.category) categories.set(device.id, device.category);
      }
      units.set(cu.id, cu);
      lastSeen.set(cu.id, Date.now());
    } else if (topic.startsWith(`${stateQueue}/`)) {
      const state = Convert.toState(message.toString());
      if (topic !== `${stateQueue}/${state.id}`) throw new Error("State ID does not match topic");
      states.set(state.id, state);
    } else if (topic.startsWith(`${eventQueue}/`)) {
      const event = Convert.toEvent(message.toString());
      if (topic !== `${eventQueue}/${event.source}`) throw new Error("Event ID does not match topic");
      events.push(event);
      if (events.length > 1000) events.shift();
    } else if (topic.startsWith(`${ackQueue}/`)) {
      const ack = Convert.toAcknowledgement(message.toString());
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ack.commandId) ||
          !ack.deviceId || topic !== `${ackQueue}/${ack.deviceId}` ||
          (ack.error !== undefined && !ack.error)) {
        throw new Error("Invalid acknowledgement");
      }
      const command = pending.get(ack.commandId);
      if (command && command.deviceId === ack.deviceId) {
        command.finish(ack.ok ? 200 : 422, ack.ok
          ? { commandId: ack.commandId, status: "executed" }
          : { commandId: ack.commandId, error: ack.error ?? "Device rejected command" });
      }
    } else if (topic.startsWith(availabilityPrefix)) {
      const unitId = topic.slice(availabilityPrefix.length);
      const status = message.toString();
      if (!unitId || unitId.includes("/") || (status !== "online" && status !== "offline"))
        throw new Error("Invalid availability");
      availability.set(unitId, status === "online");
      if (status === "offline") {
        const unit = units.get(unitId);
        for (const command of Array.from(pending.values())) {
          if (unit?.devices.some(device => device.id === command.deviceId)) {
            command.finish(503, { error: "Device went offline; execution is unknown" });
          }
        }
        for (const device of unit?.devices ?? []) activeTransfers.get(device.id)?.controller.abort();
      }
    }
  } catch {
    console.warn(`Ignoring invalid MQTT message on ${topic}`);
  }
});

const app = express();

app.use(express.json({ limit: "32kb" }) as RequestHandler);
registerFileRoutes(app);

app.get("/api/v1/event", (req, res) => {
  res.json(events);
});

app.get("/api/v1/device", (req, res) => {
  const devices: DeviceInfo[] = Array.from(units.values()).flatMap(unit => {
    const combined = new Map<string, Device>();
    for (const device of unit.devices) {
      const existing = combined.get(device.id);
      if (existing) {
        existing.capabilities.push(...device.capabilities);
        if (!existing.category && device.category) existing.category = device.category;
      }
      else combined.set(device.id, { ...device, capabilities: [...device.capabilities] });
    }
    return Array.from(combined.values()).map(device => ({
      device,
      state: states.get(device.id),
      online: isOnline(unit.id),
      lastSeen: lastSeen.get(unit.id) ?? 0
    }));
  });
  res.json(devices);
});

function isOnline(unitId: string): boolean {
  const seen = lastSeen.get(unitId);
  return client.connected && subscriptionsReady && availability.get(unitId) === true &&
    seen !== undefined && Date.now() - seen <= reportTimeout;
}

function validTopicId(id: string): boolean {
  return id.length > 0 && Buffer.byteLength(id, "utf8") <= 128 && !/[\/+#\u0000]/.test(id);
}

app.put("/api/v1/device/:id", async (req, res) => {
  const matchingUnits = Array.from(units.values()).filter(unit =>
    unit.devices.some(device => device.id === req.params.id));
  if (matchingUnits.length === 0) {
    res.status(404).json({ error: "Unknown device" });
    return;
  }
  if (matchingUnits.length !== 1) {
    res.status(409).json({ error: "Device ID is advertised by multiple control units" });
    return;
  }
  if (!isCommand(req.body)) {
    res.status(400).json({ error: "Invalid command" });
    return;
  }
  const command: Command = req.body;
  const capabilities = matchingUnits[0].devices.filter(device => device.id === req.params.id)
    .flatMap(device => device.capabilities)
    .filter(capability => {
      if (!capability.operations.includes(command.function)) return false;
      switch (command.discriminator) {
        case "TrainCommand":
          return capability.type === CapabilityType.Train &&
            (!capability.parameters.speed ||
              (command.speed >= capability.parameters.speed.minimum && command.speed <= capability.parameters.speed.maximum));
        case "LightCommand": return capability.type === CapabilityType.Light && capability.value === command.name;
        case "Command": return capability.type === CapabilityType.Switch || capability.type === CapabilityType.Turnout;
        case "Mp3Command":
          return capability.type === CapabilityType.Player &&
            (command.function !== Operation.PlayID || !!capability.parameters.soundIds?.includes(command.url));
        case "OtaCommand": return capability.type === CapabilityType.Ota;
        case "FileCommand": return capability.type === CapabilityType.Player;
        default: return false;
      }
    });
  if (capabilities.length !== 1) {
    res.status(422).json({ error: "Operation is not supported by this device" });
    return;
  }
  if (!client.connected) {
    res.status(503).json({ error: "MQTT broker is disconnected" });
    return;
  }
  if (!isOnline(matchingUnits[0].id)) {
    res.status(409).json({ error: "Device is offline" });
    return;
  }

  const commandId = randomUUID();
  const transferKind = (command.discriminator === "Mp3Command" && command.function === Operation.PlayURL) ||
    (command.discriminator === "FileCommand" && command.function !== Operation.DeleteFile)
    ? "audio" : command.discriminator === "OtaCommand" && capabilities[0].parameters.transport === "mqtt"
    ? "firmware" : undefined;
  if (command.discriminator === "OtaCommand" && !transferKind && command.url.startsWith("server-file:")) {
    res.status(400).json({ error: "Configure PUBLIC_FILE_BASE_URL for URL-based OTA devices" });
    return;
  }
  const controller = new AbortController();
  const active = activeTransfers.get(req.params.id);
  if (active?.kind === "audio" && command.discriminator === "Mp3Command" && command.function === Operation.StopPlay) {
    active.controller.abort();
  } else if (active && (active.kind === "firmware" || transferKind || command.discriminator === "Mp3Command" ||
                       command.discriminator === "OtaCommand" || command.discriminator === "FileCommand")) {
    res.status(409).json({ error: `A ${active.kind} transfer is already in progress` });
    return;
  }
  if (transferKind && (command.discriminator === "Mp3Command" || command.discriminator === "OtaCommand" || command.discriminator === "FileCommand")) {
    activeTransfers.set(req.params.id, { kind: transferKind, controller });
    res.once("close", () => {
      if (!res.writableEnded && client.connected)
        client.publish(`${transferKind}/${req.params.id}`, Buffer.from(`X${commandId}`));
      controller.abort();
      if (activeTransfers.get(req.params.id)?.controller === controller) activeTransfers.delete(req.params.id);
    });
    try {
      if (command.discriminator === "FileCommand" && command.function === Operation.GetFile) {
        const file = await receiveFile(client, req.params.id, commandId, command.name, capabilities[0].id, controller.signal);
        if (!res.destroyed) res.json({ commandId, status: "executed", file });
        return;
      }
      const file = await loadFile(command.url, transferKind, controller.signal);
      if (!client.connected || !isOnline(matchingUnits[0].id))
        throw new FileTransferError(`Device went offline before ${transferKind} transfer`, 409);
      await transferFile(client, transferKind, req.params.id, commandId, file, controller.signal,
        command.discriminator === "FileCommand" ? command.name : undefined);
      if (controller.signal.aborted) return;
    } catch (error) {
      if (!res.destroyed) {
        const disconnected = error instanceof FileTransferError && error.status === 499 &&
          !isOnline(matchingUnits[0].id);
        const status = disconnected ? 503 : error instanceof FileTransferError ? error.status : 500;
        if (!(error instanceof FileTransferError)) console.error(`${transferKind} transfer failed`, error);
        res.status(status).json({ error: disconnected ? `Device or MQTT disconnected during ${transferKind} transfer` :
          error instanceof FileTransferError ? error.message : `${transferKind} transfer failed` });
      }
      return;
    }
  }
  const timer = setTimeout(() => {
    const command = pending.get(commandId);
    if (command) command.finish(504, { commandId, error: "Device acknowledgement timed out; execution is unknown" });
  }, commandTimeout);
  pending.set(commandId, {
    deviceId: req.params.id,
    finish: (status, body) => {
      if (!pending.delete(commandId)) return;
      clearTimeout(timer);
      if (transferKind && status !== 200 && client.connected)
        client.publish(`${transferKind}/${req.params.id}`, Buffer.from(`X${commandId}`));
      res.status(status).json(body);
    }
  });
  if (transferKind) controller.signal.addEventListener("abort", () => {
    const command = pending.get(commandId);
    if (command && !res.destroyed)
      command.finish(499, { commandId, error: `${transferKind} request cancelled; execution status is unknown` });
  }, { once: true });
  res.on("close", () => {
    if (pending.delete(commandId)) clearTimeout(timer);
  });
  const topic = transferKind ? `${transferKind}/${req.params.id}` : req.params.id;
  const payload = transferKind ? Buffer.from(`E${commandId}`) :
    JSON.stringify({ ...req.body, commandId, capabilityId: capabilities[0].id });
  client.publish(topic, payload, (error) => {
    if (error) {
      console.warn("MQTT publish failed:", error.message);
      const command = pending.get(commandId);
      if (command) command.finish(503, { commandId, error: "MQTT publish failed" });
    }
  });
});

function isCommand(value: unknown): value is Command {
  if (typeof value !== "object" || value === null ||
      !("discriminator" in value) || !("function" in value) ||
      typeof value.discriminator !== "string" || typeof value.function !== "string") return false;
  switch (value.discriminator) {
    case "Command":
      return ["on", "off", "turnout_pos1", "turnout_pos2"].includes(value.function);
    case "TrainCommand":
      return ["move_forward", "move_backward", "break"].includes(value.function) &&
        "speed" in value && typeof value.speed === "number" &&
        Number.isInteger(value.speed) && value.speed >= 0 && value.speed <= 100;
    case "LightCommand":
      return ["on", "off"].includes(value.function) &&
        "name" in value && typeof value.name === "string" && value.name.length > 0 && value.name.length <= 128;
    case "Mp3Command":
      return ["play_url", "play_id", "stop_play"].includes(value.function) &&
        "url" in value && typeof value.url === "string" && value.url.length <= 2048;
    case "OtaCommand":
      return value.function === "update" &&
        "url" in value && typeof value.url === "string" && value.url.length > 0 && value.url.length <= 2048;
    case "FileCommand":
      return "name" in value && typeof value.name === "string" &&
        /^(?!\.)[A-Za-z0-9_.-]{1,26}\.mp3$/.test(value.name) &&
        (value.function === "get_file" || value.function === "delete_file" || (value.function === "save_file" &&
          "url" in value && typeof value.url === "string" && value.url.startsWith("server-file:") && value.url.length <= 2048));
    default:
      return false;
  }
}

app.use((req: Request, res: Response, next: NextFunction) => {
  if (/(.ico|.js|.css|.jpg|.png|.map|.svg|.json|.mp3)$/i.test(req.path)) {
    console.log(`request ${req.path}`);
    next();
  } else {
    res.header('Cache-Control', 'private, no-cache, no-store, must-revalidate');
    res.header('Expires', '-1');
    res.header('Pragma', 'no-cache');
    res.sendFile(path.join(__dirname, 'build', 'index.html'));
  }
});

app.use(express.static(path.join(__dirname, 'build')));

app.listen(PORT, HOST, () => {
  console.log(`Server listening on ${HOST}:${PORT}`);
});
