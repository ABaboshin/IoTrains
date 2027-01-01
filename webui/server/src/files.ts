import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import express, { RequestHandler } from "express";
import multer from "multer";
import { execFile } from "child_process";
import { promisify } from "util";

type FileKind = "audio" | "firmware";
const extensions: Record<FileKind, string> = { audio: ".mp3", firmware: ".bin" };
const maxFileSizes: Record<FileKind, number> = { audio: 4 * 1024 * 1024, firmware: 2 * 1024 * 1024 };
const storedName = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}--[a-z0-9_. -]+$/i;

export class InvalidHostedFileError extends Error {}

class AudioConversionError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const runFile = promisify(execFile);

async function convertAudio(source: string, destination: string, format: string): Promise<void> {
  try {
    await runFile("ffmpeg", [
      "-nostdin", "-hide_banner", "-loglevel", "error", "-n",
      "-protocol_whitelist", "file", "-f", format, "-threads", "1", "-i", source,
      "-map", "0:a:0", "-vn", "-sn", "-dn", "-map_metadata", "-1",
      "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k",
      "-threads", "1", "-fs", String(maxFileSizes.audio + 1), "-f", "mp3", destination
    ], { timeout: 120000, maxBuffer: 64 * 1024, windowsHide: true });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      throw new AudioConversionError("FFmpeg is not installed on the server", 503);
    if (error instanceof Error && "killed" in error && error.killed === true &&
        (!("code" in error) || error.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"))
      throw new AudioConversionError("Audio conversion timed out", 504);
    console.error("FFmpeg audio conversion failed", error);
    throw new AudioConversionError("Could not convert audio to MP3; check that the audio file is valid", 422);
  }
  const stat = await fs.promises.lstat(destination);
  if (!stat.isFile() || stat.size === 0)
    throw new AudioConversionError("Audio conversion produced an empty MP3", 422);
  if (stat.size > maxFileSizes.audio)
    throw new AudioConversionError("Converted MP3 exceeds the 4 MiB limit", 413);
}

export async function readStoredFile(reference: string, kind: FileKind, limit: number): Promise<Buffer> {
  const filename = reference.slice("server-file:".length);
  if (!reference.startsWith("server-file:") || !storedName.test(filename) ||
      path.extname(filename).toLowerCase() !== extensions[kind]) {
    throw new InvalidHostedFileError(`Invalid hosted ${kind} reference`);
  }
  const directory = path.resolve(process.env.FILES_DIRECTORY || path.join(process.cwd(), "files"));
  const file = path.join(directory, kind, filename);
  const stat = await fs.promises.lstat(file);
  if (!stat.isFile() || stat.size === 0 || stat.size > limit) {
    throw new InvalidHostedFileError(`Hosted ${kind} file is invalid or too large`);
  }
  const contents = await fs.promises.readFile(file);
  if (contents.length === 0 || contents.length > limit)
    throw new InvalidHostedFileError(`Hosted ${kind} file is invalid or too large`);
  return contents;
}

function isKind(value: string): value is FileKind {
  return value === "audio" || value === "firmware";
}

function publicBase(): string | undefined {
  if (!process.env.PUBLIC_FILE_BASE_URL) return undefined;
  const parsed = new URL(process.env.PUBLIC_FILE_BASE_URL);
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("PUBLIC_FILE_BASE_URL must be an HTTP(S) URL without credentials, query, or fragment");
  }
  return parsed.href.replace(/\/+$/, "");
}

function fileInfo(kind: FileKind, filename: string, base = publicBase()) {
  return {
    name: filename.slice(38),
    url: base ? `${base}/files/${kind}/${encodeURIComponent(filename)}` : `server-file:${filename}`,
    id: `server-file:${filename}`
  };
}

export async function storeDeviceAudio(name: string, data: Buffer) {
  const directory = path.resolve(process.env.FILES_DIRECTORY || path.join(process.cwd(), "files"));
  const filename = `${randomUUID()}--${name}`;
  const temporary = path.join(directory, ".uploads", filename);
  try {
    await fs.promises.writeFile(temporary, data, { flag: "wx" });
    await fs.promises.rename(temporary, path.join(directory, "audio", filename));
    return fileInfo("audio", filename);
  } catch (error) {
    await fs.promises.unlink(temporary).catch(cleanupError => {
      if ((cleanupError as NodeJS.ErrnoException).code !== "ENOENT")
        console.error("Could not remove received temporary file", cleanupError);
    });
    throw error;
  }
}

export function registerFileRoutes(app: express.Express): void {
  publicBase();
  const directory = path.resolve(process.env.FILES_DIRECTORY || path.join(process.cwd(), "files"));
  const temporary = path.join(directory, ".uploads");
  fs.mkdirSync(temporary, { recursive: true });
  for (const kind of Object.keys(extensions)) fs.mkdirSync(path.join(directory, kind), { recursive: true });
  const uploads = (Object.keys(maxFileSizes) as FileKind[]).reduce((result, kind) => {
    result[kind] = multer({
      dest: temporary,
      limits: { fileSize: maxFileSizes[kind], files: 1, fields: 0 },
      fileFilter: (req, file, callback) => {
        const extension = path.extname(file.originalname).toLowerCase();
        if (!isKind(req.params.kind) || (req.params.kind === "audio"
          ? ![".mp3", ".ogg", ".wav"].includes(extension) : extension !== extensions[req.params.kind])) {
          callback(new Error("Unsupported file extension"));
          return;
        }
        callback(null, true);
      }
    });
    return result;
  }, {} as Record<FileKind, multer.Multer>);

  const checkKind: RequestHandler = (req, res, next) => {
    if (!isKind(req.params.kind)) { res.status(404).json({ error: "Unknown file category" }); return; }
    next();
  };
  function validName(kind: FileKind, filename: string): boolean {
    return storedName.test(filename) && path.extname(filename).toLowerCase() === extensions[kind];
  }

  app.get("/api/v1/files/:kind", checkKind, async (req, res) => {
    const kind = req.params.kind as FileKind;
    try {
      const entries = await fs.promises.readdir(path.join(directory, kind), { withFileTypes: true });
      const files = entries.filter(entry => entry.isFile() && validName(kind, entry.name))
        .map(entry => fileInfo(kind, entry.name))
        .sort((a, b) => a.name.localeCompare(b.name));
      res.json(files);
    } catch (error) {
      console.error("Could not list hosted files", error);
      res.status(500).json({ error: "Could not list hosted files" });
    }
  });

  app.post("/api/v1/files/:kind", checkKind, (req, res) => {
    if (req.get("X-IoTrains-Upload") !== "1") {
      res.status(403).json({ error: "Upload request header is required" });
      return;
    }
    const kind = req.params.kind as FileKind;
    uploads[kind].single("file")(req, res, async error => {
      if (error) {
        if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE")
          res.status(413).json({ error: `File exceeds the ${maxFileSizes[kind] / (1024 * 1024)} MiB limit` });
        else if (error instanceof multer.MulterError || error.message === "Unsupported file extension")
          res.status(400).json({ error: error.message });
        else {
          console.error("File upload failed", error);
          res.status(500).json({ error: "File upload failed" });
        }
        return;
      }
      if (!req.file) { res.status(400).json({ error: "Select a file to upload" }); return; }
      const original = path.basename(req.file.originalname).replace(/[^a-z0-9_. -]/gi, "_");
      const name = original.slice(0, 100 - extensions[kind].length).replace(/\.[^.]*$/, "") + extensions[kind];
      const filename = `${randomUUID()}--${name}`;
      let converted: string | undefined;
      try {
        const extension = path.extname(req.file.originalname).toLowerCase();
        if (kind === "audio") {
          converted = `${req.file.path}.mp3`;
          await convertAudio(req.file.path, converted, extension.slice(1));
          await fs.promises.unlink(req.file.path);
        }
        await fs.promises.rename(converted ?? req.file.path, path.join(directory, kind, filename));
        res.status(201).json(fileInfo(kind, filename));
      } catch (error) {
        console.error("Could not store uploaded file", error);
        for (const file of [req.file.path, ...(converted ? [converted] : [])]) {
          await fs.promises.unlink(file).catch(cleanupError => {
            if ((cleanupError as NodeJS.ErrnoException).code !== "ENOENT")
              console.error("Could not remove temporary upload", cleanupError);
          });
        }
        res.status(error instanceof AudioConversionError ? error.status : 500)
          .json({ error: error instanceof AudioConversionError ? error.message : "Could not store uploaded file" });
      }
    });
  });

  app.patch("/api/v1/files/:kind/:filename", checkKind, async (req, res) => {
    if (req.get("X-IoTrains-File-Action") !== "1") {
      res.status(403).json({ error: "File action request header is required" });
      return;
    }
    const kind = req.params.kind as FileKind;
    const oldName = req.params.filename;
    if (!validName(kind, oldName)) { res.status(404).json({ error: "File not found" }); return; }
    const name: unknown = req.body?.name;
    const extension = extensions[kind];
    if (typeof name !== "string" || name.length > 100 || !/^[a-z0-9_. -]+$/i.test(name) ||
        path.extname(name).toLowerCase() !== extension || !name.slice(0, -extension.length).trim()) {
      res.status(400).json({ error: `Use a name of up to 100 letters, numbers, spaces, dots, underscores or hyphens ending in ${extension}` });
      return;
    }
    const source = path.join(directory, kind, oldName);
    try {
      const stat = await fs.promises.lstat(source);
      if (!stat.isFile()) { res.status(404).json({ error: "File not found" }); return; }
      if (name === oldName.slice(38)) { res.json(fileInfo(kind, oldName)); return; }
      const newName = `${randomUUID()}--${name}`;
      const destination = path.join(directory, kind, newName);
      try {
        await fs.promises.link(source, destination);
      } catch (error) {
        if (!["ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EPERM"].includes((error as NodeJS.ErrnoException).code || "")) throw error;
        await fs.promises.copyFile(source, destination, fs.constants.COPYFILE_EXCL);
      }
      try {
        await fs.promises.unlink(source);
      } catch (error) {
        await fs.promises.unlink(destination).catch(cleanupError => console.error("Could not undo file rename", cleanupError));
        throw error;
      }
      res.json(fileInfo(kind, newName));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        res.status(404).json({ error: "File not found" });
        return;
      }
      console.error("Could not rename hosted file", error);
      res.status(500).json({ error: "Could not rename hosted file" });
    }
  });

  app.delete("/api/v1/files/:kind/:filename", checkKind, async (req, res) => {
    if (req.get("X-IoTrains-File-Action") !== "1") {
      res.status(403).json({ error: "File action request header is required" });
      return;
    }
    const kind = req.params.kind as FileKind;
    if (!validName(kind, req.params.filename)) { res.status(404).json({ error: "File not found" }); return; }
    const filename = path.join(directory, kind, req.params.filename);
    try {
      const stat = await fs.promises.lstat(filename);
      if (!stat.isFile()) { res.status(404).json({ error: "File not found" }); return; }
      await fs.promises.unlink(filename);
      res.sendStatus(204);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        res.status(404).json({ error: "File not found" });
        return;
      }
      console.error("Could not delete hosted file", error);
      res.status(500).json({ error: "Could not delete hosted file" });
    }
  });

  app.get("/files/:kind/:filename", checkKind, async (req, res) => {
    const kind = req.params.kind as FileKind;
    if (!validName(kind, req.params.filename)) { res.sendStatus(404); return; }
    const filename = path.join(directory, kind, req.params.filename);
    try {
      const stat = await fs.promises.lstat(filename);
      if (!stat.isFile()) { res.sendStatus(404); return; }
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (req.query.download === "1") res.attachment(req.params.filename.slice(38));
      res.type(extensions[kind]);
      res.sendFile(filename, error => {
        if (error) {
          console.error("Could not serve hosted file", error);
          if (!res.headersSent) {
            res.removeHeader("Content-Disposition");
            res.sendStatus(500);
          }
        }
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") { res.sendStatus(404); return; }
      console.error("Could not inspect hosted file", error);
      res.sendStatus(500);
    }
  });
}
