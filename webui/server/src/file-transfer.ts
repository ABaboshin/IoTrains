import { MqttClient } from "mqtt";
import { InvalidHostedFileError, readStoredFile, storeDeviceAudio } from "./files";

const limits = { audio: 32 * 1024 * 1024, firmware: 2 * 1024 * 1024 };
const chunkSize = 2048;
type TransferKind = keyof typeof limits;

export class FileTransferError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function loadFile(source: string, kind: TransferKind, signal: AbortSignal): Promise<Buffer> {
  const maxSize = limits[kind];
  const label = kind === "audio" ? "Audio" : "Firmware";
  if (source.startsWith("server-file:")) {
    try {
      return await readStoredFile(source, kind, maxSize);
    } catch (error) {
      if (error instanceof InvalidHostedFileError)
        throw new FileTransferError(error.message, 400);
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")
        throw new FileTransferError(`Hosted ${kind} file not found`, 404);
      console.error(`Could not read hosted ${kind} file`, error);
      throw new FileTransferError(`Could not read hosted ${kind} file`, 500);
    }
  }
  let url: URL;
  try { url = new URL(source); }
  catch { throw new FileTransferError(`Invalid ${kind} URL`, 400); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw new FileTransferError(`${label} URL must be HTTP(S) without credentials`, 400);

  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 30000);
  try {
    if (signal.aborted) throw new FileTransferError("Request cancelled", 499);
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok || !response.body)
      throw new FileTransferError(`${label} download failed (HTTP ${response.status})`, 502);
    const size = Number(response.headers.get("content-length"));
    if (size > maxSize) throw new FileTransferError(`${label} exceeds ${maxSize / 1024 / 1024} MiB`, 413);
    const parts: Buffer[] = [];
    let total = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxSize) {
        controller.abort();
        throw new FileTransferError(`${label} exceeds ${maxSize / 1024 / 1024} MiB`, 413);
      }
      parts.push(Buffer.from(value));
    }
    if (!total) throw new FileTransferError(`${label} file is empty`, 400);
    return Buffer.concat(parts, total);
  } catch (error) {
    if (error instanceof FileTransferError) throw error;
    throw new FileTransferError(signal.aborted ? `${label} request cancelled` : `${label} download failed or timed out`,
                                 signal.aborted ? 499 : 502);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    controller.abort();
  }
}

function frameAck(client: MqttClient, kind: TransferKind, device: string, id: string, offset: number,
                  frame: Buffer, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const cleanup = () => {
      clearTimeout(timer);
      client.removeListener("message", onMessage);
      client.removeListener("offline", onOffline);
      signal.removeEventListener("abort", onAbort);
    };
    const fail = (error: FileTransferError) => { cleanup(); reject(error); };
    const onAbort = () => fail(new FileTransferError(`${kind} transfer cancelled`, 499));
    const onOffline = () => fail(new FileTransferError(`MQTT disconnected during ${kind} transfer`, 503));
    const onMessage = (topic: string, payload: Buffer) => {
      if (topic !== `${kind}ack/${device}`) return;
      let ack: { commandId?: unknown; offset?: unknown; ok?: unknown; error?: unknown };
      try { ack = JSON.parse(payload.toString()); }
      catch { return; }
      if (!ack || ack.commandId !== id) return;
      if (ack.ok === false) {
        fail(new FileTransferError(typeof ack.error === "string" ? ack.error : `Train rejected ${kind} transfer`, 422));
      } else if (ack.ok === true && ack.offset === offset) {
        cleanup();
        resolve();
      }
    };
    if (signal.aborted) { onAbort(); return; }
    client.on("message", onMessage);
    client.once("offline", onOffline);
    signal.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => fail(new FileTransferError(`${kind} transfer acknowledgement timed out`, 504)), 10000);
    try {
      client.publish(`${kind}/${device}`, frame, error => {
        if (error) fail(new FileTransferError(`MQTT ${kind} publish failed`, 503));
      });
    } catch {
      fail(new FileTransferError(`MQTT ${kind} publish failed`, 503));
    }
  });
}

export async function transferFile(client: MqttClient, kind: TransferKind, device: string, id: string,
                                    data: Buffer, signal: AbortSignal, name?: string): Promise<void> {
  let started = false;
  try {
    const begin = Buffer.from(`B${JSON.stringify({ commandId: id, size: data.length,
      ...(name ? { function: "save_file", name } : {}) })}`);
    started = true;
    await frameAck(client, kind, device, id, 0, begin, signal);
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      const part = data.subarray(offset, Math.min(offset + chunkSize, data.length));
      const frame = Buffer.allocUnsafe(41 + part.length);
      frame.write("D", 0, "ascii");
      frame.write(id, 1, "ascii");
      frame.writeUInt32BE(offset, 37);
      part.copy(frame, 41);
      await frameAck(client, kind, device, id, offset + part.length, frame, signal);
    }

  } catch (error) {
    if (started && client.connected) {
      try {
        client.publish(`${kind}/${device}`, Buffer.from(`X${id}`), publishError => {
          if (publishError) console.error(`Could not cancel ${kind} transfer:`, publishError.message);
        });
      } catch (publishError) {
        console.error(`Could not cancel ${kind} transfer:`, publishError);
      }
    }
    throw error;
  }
}

export function receiveFile(client: MqttClient, device: string, id: string, name: string,
                            capabilityId: string, signal: AbortSignal): Promise<Awaited<ReturnType<typeof storeDeviceAudio>>> {
  return new Promise((resolve, reject) => {
    let data: Buffer | undefined;
    let offset = 0;
    let finishing = false;
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const topic = `file/${device}`;
    function cleanup() {
      clearTimeout(timer);
      client.removeListener("message", onMessage);
      client.removeListener("offline", onOffline);
      signal.removeEventListener("abort", onAbort);
    }
    function fail(error: FileTransferError) {
      if (settled) return;
      settled = true;
      cleanup();
      if (client.connected) acknowledge(error.message);
      reject(error);
    }
    function acknowledge(error?: string, onPublished?: () => void) {
      try {
        client.publish(`fileack/${device}`, JSON.stringify({ commandId: id, offset, ok: !error,
          ...(error ? { error } : {}) }), publishError => {
          if (publishError) fail(new FileTransferError("Could not acknowledge device file", 503));
          else onPublished?.();
        });
      } catch { fail(new FileTransferError("Could not acknowledge device file", 503)); }
    }
    function resetTimeout() {
      clearTimeout(timer);
      timer = setTimeout(() => fail(new FileTransferError("Device file transfer timed out", 504)), 15000);
    }
    const onAbort = () => fail(new FileTransferError("Device file transfer cancelled", 499));
    const onOffline = () => fail(new FileTransferError("MQTT disconnected during device file transfer", 503));
    function onMessage(messageTopic: string, payload: Buffer) {
      if (settled || finishing) return;
      if (messageTopic === `ack/${device}`) {
        try {
          const ack: unknown = JSON.parse(payload.toString());
          if (typeof ack === "object" && ack !== null && "commandId" in ack && ack.commandId === id &&
              "deviceId" in ack && ack.deviceId === device && "ok" in ack && ack.ok === false)
            fail(new FileTransferError("error" in ack && typeof ack.error === "string" ? ack.error : "Device rejected file request", 422));
        } catch { console.warn("Ignoring malformed device file acknowledgement"); }
        return;
      }
      if (messageTopic !== topic || !payload.length) return;
      if (payload[0] === 66) {
        let start: unknown;
        try { start = JSON.parse(payload.subarray(1).toString()); }
        catch { fail(new FileTransferError("Malformed device file start", 422)); return; }
        if (typeof start !== "object" || start === null || !("commandId" in start) || start.commandId !== id) return;
        if (data || !("name" in start) || start.name !== name || !("size" in start) ||
            typeof start.size !== "number" || !Number.isSafeInteger(start.size) || start.size <= 0 || start.size > limits.audio) {
          fail(new FileTransferError("Invalid device file name or size", 422));
          return;
        }
        data = Buffer.alloc(start.size);
      } else {
        if (payload.length < 37 || payload.toString("ascii", 1, 37) !== id) return;
        if (!data) { fail(new FileTransferError("Device file has no matching start", 422)); return; }
        if (payload[0] === 68 && payload.length > 41 && payload.length <= 41 + chunkSize) {
          const chunk = payload.subarray(41);
          if (payload.readUInt32BE(37) !== offset || chunk.length > data.length - offset) {
            fail(new FileTransferError("Invalid device file offset or length", 422));
            return;
          }
          chunk.copy(data, offset);
          offset += chunk.length;
        } else if (payload[0] === 69 && payload.length === 37 && offset === data.length) {
          finishing = true;
          resetTimeout();
          storeDeviceAudio(name, data).then(file => {
            if (settled) return;
            acknowledge(undefined, () => {
              if (settled) return;
              settled = true;
              cleanup();
              resolve(file);
            });
          }, error => {
            console.error("Could not store device audio", error);
            fail(new FileTransferError("Could not store device audio", 500));
          });
          return;
        } else { fail(new FileTransferError("Incomplete or malformed device file", 422)); return; }
      }
      resetTimeout();
      acknowledge();
    }
    if (signal.aborted) { onAbort(); return; }
    client.on("message", onMessage);
    client.once("offline", onOffline);
    signal.addEventListener("abort", onAbort, { once: true });
    resetTimeout();
    try {
      client.publish(device, JSON.stringify({ discriminator: "FileCommand", function: "get_file", name, commandId: id, capabilityId }),
        error => { if (error) fail(new FileTransferError("Could not request device file", 503)); });
    } catch { fail(new FileTransferError("Could not request device file", 503)); }
  });
}
