import { MqttClient } from "mqtt";
import { InvalidHostedFileError, readStoredFile } from "./files";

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
                                    data: Buffer, signal: AbortSignal): Promise<void> {
  let started = false;
  try {
    const begin = Buffer.from(`B${JSON.stringify({ commandId: id, size: data.length })}`);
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
