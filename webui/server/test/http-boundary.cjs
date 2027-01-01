const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");

function wavOfSize(size) {
  const wav = Buffer.alloc(size);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(size - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(size - 44, 40);
  return wav;
}

async function main() {
  const listener = net.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const filesDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "iotrains-files-"));

  const child = spawn(process.execPath, [
    "-r", "ts-node/register",
    "-r", path.join(__dirname, "mock-mqtt.cjs"),
    path.join(__dirname, "..", "src", "app.ts")
  ], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), MQTT_USERNAME: "", MQTT_PASSWORD: "", COMMAND_TIMEOUT_MS: "100",
      FILES_DIRECTORY: filesDirectory, PUBLIC_FILE_BASE_URL: "http://192.0.2.1:8080/rail" },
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
    assert.equal(devices[0].device.category, "train");
    assert.equal(devices.length, 1);
    assert.equal(devices[0].device.capabilities.length, 3);
    assert.equal(devices[0].state.speed, 50);
    assert.equal(devices[0].online, true);
    assert(devices[0].lastSeen > 0);
    const mp3 = execFileSync("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-ac", "2",
      "-c:a", "libmp3lame", "-b:a", "192k", "-f", "mp3", "pipe:1"]);
    for (const [kind, name, content] of [["audio", "train whistle.mp3", mp3], ["firmware", "train.bin", Buffer.from("firmware data")]]) {
      const form = new FormData();
      form.append("file", new Blob([content]), name);
      response = await fetch(`${base}/api/v1/files/${kind}`, { method: "POST", headers: { "X-IoTrains-Upload": "1" }, body: form });
      assert.equal(response.status, 201);
      const uploaded = await response.json();
      assert.equal(uploaded.name, name);
      assert(uploaded.url.startsWith(`http://192.0.2.1:8080/rail/files/${kind}/`));
      const list = await (await fetch(`${base}/api/v1/files/${kind}`)).json();
      assert.deepEqual(list, [uploaded]);
      const filePath = new URL(uploaded.url).pathname.replace(/^\/rail/, "");
      response = await fetch(`${base}${filePath}`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.equal(response.headers.get("content-disposition"), null);
      const saved = Buffer.from(await response.arrayBuffer());
      assert(saved.length > 0);
      if (kind === "firmware") assert.deepEqual(saved, content);
      const downloadUrl = `${base}${filePath}?download=1`;
      response = await fetch(downloadUrl);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-disposition"), `attachment; filename="${name}"`);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), saved);

      const duplicateForm = new FormData();
      duplicateForm.append("file", new Blob([content]), name);
      response = await fetch(`${base}/api/v1/files/${kind}`, { method: "POST", headers: { "X-IoTrains-Upload": "1" }, body: duplicateForm });
      assert.equal(response.status, 201);
      const duplicate = await response.json();
      assert.notEqual(duplicate.id, uploaded.id);
      const duplicateContents = Buffer.from(await (await fetch(`${base}${new URL(duplicate.url).pathname.replace(/^\/rail/, "")}`)).arrayBuffer());
      const renameUrl = `${base}/api/v1/files/${kind}/${encodeURIComponent(duplicate.id.slice("server-file:".length))}`;
      const rename = (newName, header = true) => fetch(renameUrl, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(header ? { "X-IoTrains-File-Action": "1" } : {}) },
        body: JSON.stringify({ name: newName })
      });
      assert.equal((await rename(name, false)).status, 403);
      assert.equal((await rename("../outside.mp3")).status, 400);
      assert.equal((await rename(kind === "audio" ? "wrong.bin" : "wrong.mp3")).status, 400);
      assert.equal((await rename(` ${path.extname(name)}`)).status, 400);
      assert.equal((await rename("a".repeat(101) + path.extname(name))).status, 400);
      response = await rename(name);
      assert.deepEqual(await response.json(), duplicate);
      const renamedName = `renamed${path.extname(name)}`;
      response = await rename(renamedName);
      assert.equal(response.status, 200);
      const renamed = await response.json();
      assert.equal(renamed.name, renamedName);
      assert.notEqual(renamed.id, duplicate.id);
      assert.equal((await fetch(`${base}${new URL(duplicate.url).pathname.replace(/^\/rail/, "")}`)).status, 404);
      assert.deepEqual(Buffer.from(await (await fetch(`${base}${new URL(renamed.url).pathname.replace(/^\/rail/, "")}`)).arrayBuffer()), duplicateContents);
      assert.equal((await rename(renamedName)).status, 404);
      const deleteUrl = `${base}/api/v1/files/${kind}/${encodeURIComponent(uploaded.id.slice("server-file:".length))}`;
      assert.equal((await fetch(deleteUrl, { method: "DELETE" })).status, 403);
      assert.equal((await fetch(deleteUrl, { method: "DELETE", headers: { "X-IoTrains-File-Action": "1" } })).status, 204);
      assert.equal((await fetch(deleteUrl, { method: "DELETE", headers: { "X-IoTrains-File-Action": "1" } })).status, 404);
      assert.equal((await fetch(`${base}${filePath}`)).status, 404);
      response = await fetch(downloadUrl);
      assert.equal(response.status, 404);
      assert.equal(response.headers.get("content-disposition"), null);
      assert.deepEqual(await (await fetch(`${base}/api/v1/files/${kind}`)).json(), [renamed]);
    }
    for (const [kind, extension, maxMiB] of [["audio", "wav", 4], ["firmware", "bin", 2]]) {
      const maxSize = maxMiB * 1024 * 1024;
      const atLimit = new FormData();
      atLimit.append("file", new Blob([kind === "audio" ? wavOfSize(maxSize) : Buffer.alloc(maxSize)]), `limit.${extension}`);
      response = await fetch(`${base}/api/v1/files/${kind}`, { method: "POST", headers: { "X-IoTrains-Upload": "1" }, body: atLimit });
      assert.equal(response.status, 201, await response.clone().text());
      const limitFile = await response.json();
      const limitPath = new URL(limitFile.url).pathname.replace(/^\/rail/, "");
      response = await fetch(`${base}${limitPath}`, { method: "HEAD" });
      assert.equal(response.status, 200);
      if (kind === "firmware") assert.equal(response.headers.get("content-length"), String(maxSize));
      else assert(Number(response.headers.get("content-length")) > 0);
      const tooLarge = new FormData();
      tooLarge.append("file", new Blob([Buffer.alloc(maxSize + 1)]), `too-large.${extension}`);
      response = await fetch(`${base}/api/v1/files/${kind}`, { method: "POST", headers: { "X-IoTrains-Upload": "1" }, body: tooLarge });
      assert.equal(response.status, 413);
      assert.equal((await response.json()).error, `File exceeds the ${maxMiB} MiB limit`);
      assert.equal(fs.readdirSync(path.join(filesDirectory, ".uploads")).length, 0);
    }
    const audioBeforeConversion = await (await fetch(`${base}/api/v1/files/audio`)).json();
    for (const format of ["wav", "ogg", "mp3"]) {
      const audio = execFileSync("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-ac", "2",
        "-c:a", format === "wav" ? "pcm_s16le" : format === "ogg" ? "libvorbis" : "libmp3lame",
        ...(format === "mp3" ? ["-b:a", "192k"] : []), "-f", format, "pipe:1"]);
      const form = new FormData();
      form.append("file", new Blob([audio]), `converted.${format.toUpperCase()}`);
      response = await fetch(`${base}/api/v1/files/audio`, {
        method: "POST", headers: { "X-IoTrains-Upload": "1" }, body: form
      });
      assert.equal(response.status, 201, await response.clone().text());
      const converted = await response.json();
      assert.equal(converted.name, "converted.mp3");
      assert(converted.id.endsWith("--converted.mp3"));
      const stored = path.join(filesDirectory, "audio", converted.id.slice("server-file:".length));
      const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error",
        "-show_entries", "stream=codec_name,sample_rate,channels,bit_rate", "-of", "json", stored], { encoding: "utf8" }));
      assert.equal(probe.streams.length, 1);
      assert.deepEqual(probe.streams[0], { codec_name: "mp3", sample_rate: "44100", channels: 1, bit_rate: "64000" });
      if (format === "mp3") assert(fs.statSync(stored).size < audio.length);
      execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", stored, "-f", "null", "-"]);
      assert.equal(fs.readdirSync(path.join(filesDirectory, ".uploads")).length, 0);
      assert.equal((await fetch(`${base}/api/v1/files/audio/${encodeURIComponent(converted.id.slice("server-file:".length))}`, {
        method: "DELETE", headers: { "X-IoTrains-File-Action": "1" }
      })).status, 204);
      const malformed = new FormData();
      malformed.append("file", new Blob(["not audio"]), `broken.${format}`);
      response = await fetch(`${base}/api/v1/files/audio`, {
        method: "POST", headers: { "X-IoTrains-Upload": "1" }, body: malformed
      });
      assert.equal(response.status, 422);
      assert.match((await response.json()).error, /Could not convert audio to MP3/);
      assert.equal(fs.readdirSync(path.join(filesDirectory, ".uploads")).length, 0);
      assert.deepEqual(await (await fetch(`${base}/api/v1/files/audio`)).json(), audioBeforeConversion);
    }
    const largeOgg = execFileSync("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", "anullsrc=r=8000:cl=mono", "-t", "600",
      "-c:a", "libvorbis", "-f", "ogg", "pipe:1"], { maxBuffer: 4 * 1024 * 1024 });
    const convertedTooLarge = new FormData();
    convertedTooLarge.append("file", new Blob([largeOgg]), "long.ogg");
    response = await fetch(`${base}/api/v1/files/audio`, {
      method: "POST", headers: { "X-IoTrains-Upload": "1" }, body: convertedTooLarge
    });
    assert.equal(response.status, 413, await response.clone().text());
    assert.equal((await response.json()).error, "Converted MP3 exceeds the 4 MiB limit");
    assert.equal(fs.readdirSync(path.join(filesDirectory, ".uploads")).length, 0);
    assert.deepEqual(await (await fetch(`${base}/api/v1/files/audio`)).json(), audioBeforeConversion);
    assert.equal((await fetch(`${base}/api/v1/files/audio/${encodeURIComponent("../outside.mp3")}`, {
      method: "DELETE", headers: { "X-IoTrains-File-Action": "1" }
    })).status, 404);
    assert.equal((await fetch(`${base}/api/v1/files/unknown/anything`, {
      method: "DELETE", headers: { "X-IoTrains-File-Action": "1" }
    })).status, 404);
    const invalid = new FormData();
    invalid.append("file", new Blob(["data"]), "bad.txt");
    response = await fetch(`${base}/api/v1/files/audio`, { method: "POST", headers: { "X-IoTrains-Upload": "1" }, body: invalid });
    assert.equal(response.status, 400);
    response = await fetch(`${base}/api/v1/files/audio`, { method: "POST", body: new FormData() });
    assert.equal(response.status, 403);
    assert.equal((await fetch(`${base}/api/v1/files/unknown`)).status, 404);
    assert.equal((await fetch(`${base}/files/audio/.env`)).status, 404);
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
    response = await send("train", { discriminator: "OtaCommand", function: "update", url: "http://192.0.2.1:8080/train.bin" });
    assert.equal(response.status, 200);
    response = await send("train", { discriminator: "OtaCommand", function: "update", url: "server-file:123--train.bin" });
    assert.equal(response.status, 400);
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
    if (child.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
    fs.rmSync(filesDirectory, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
