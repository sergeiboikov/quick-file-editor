import { randomBytes } from "node:crypto";
import type { Stats } from "node:fs";
import { access, constants, lstat, mkdir, open, realpath, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { errorCode, Failure, fromFsError } from "./errors.js";

export const MAX_FILE_SIZE = 1024 * 1024;

const BOM = "\uFEFF";

export type Eol = "lf" | "crlf";

export interface FileVersion {
  mtimeMs: number;
  size: number;
}

export interface OpenedFile extends FileVersion {
  /** Relative to the project root, with `/` separators. */
  path: string;
  /** Always with `\n` line endings and without a BOM. */
  text: string;
  /** The line ending most lines use. */
  eol: Eol;
  /** The file has both LF and CRLF, so saving makes them all `eol`. */
  mixedEol: boolean;
  bom: boolean;
}

export type FileStatus = { exists: false } | ({ exists: true } & FileVersion);

export interface SaveRequest {
  path: string;
  text: string;
  eol: Eol;
  bom: boolean;
  /** The version the text is based on, or `"any"` to overwrite whatever is on disk. */
  expected: FileVersion | "any";
}

export interface ResolvedPath {
  /** The path to show, relative to the root. */
  relative: string;
  /** The real location: every symbolic link is followed. */
  real: string;
  /** `real` relative to the real root. */
  realRelative: string;
  realRoot: string;
}

/**
 * Resolves a requested path and checks that its real location is inside the project.
 * The file itself may be missing, so that a deleted file can be created again.
 */
export async function resolveInside(root: string, requested: string): Promise<ResolvedPath> {
  const outside = () => new Failure("outside_root", `Path is outside the project: ${requested}`, { path: requested });
  if (requested === "" || requested.includes("\0")) throw outside();

  const absolute = path.resolve(root, requested);
  let realRoot: string;
  let real: string;
  try {
    realRoot = await realpath(root);
    real = await realLocation(absolute, requested);
  } catch (error) {
    throw fromFsError(error, requested);
  }

  const realRelative = path.relative(realRoot, real);
  if (!isInside(realRelative)) throw outside();

  const lexical = path.relative(root, absolute);
  return {
    relative: toSlashes(isInside(lexical) ? lexical : realRelative),
    real,
    realRelative: toSlashes(realRelative),
    realRoot,
  };
}

/** `realpath` that also works for a path whose last parts do not exist yet. */
async function realLocation(absolute: string, requested: string): Promise<string> {
  const missing: string[] = [];
  let current = absolute;
  for (;;) {
    try {
      return path.join(await realpath(current), ...missing);
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }
    // A dangling link has no real location, and writing through it could leave the project.
    if (await isLink(current))
      throw new Failure("not_found", `Broken symbolic link: ${requested}`, { path: requested });
    missing.unshift(path.basename(current));
    current = path.dirname(current);
  }
}

async function isLink(target: string): Promise<boolean> {
  try {
    return (await lstat(target)).isSymbolicLink();
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    throw error;
  }
}

/** Whether a path relative to the root names something in it, and not the root itself. */
function isInside(relative: string): boolean {
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function toSlashes(relative: string): string {
  return path.sep === "/" ? relative : relative.split(path.sep).join("/");
}

/** Text of a UTF-8 buffer with any BOM kept, or `undefined` when it is not text. */
export function decodeText(bytes: Uint8Array): string | undefined {
  if (bytes.includes(0)) return undefined;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/** Text as the editor holds it: `\n` line endings and no BOM. */
export function normalizeText(text: string): string {
  return (text.startsWith(BOM) ? text.slice(1) : text).replaceAll("\r\n", "\n");
}

function detectEol(text: string): { eol: Eol; mixedEol: boolean } {
  const crlf = text.split("\r\n").length - 1;
  const lf = text.split("\n").length - 1 - crlf;
  return { eol: crlf > lf ? "crlf" : "lf", mixedEol: crlf > 0 && lf > 0 };
}

export async function openFile(root: string, requested: string): Promise<OpenedFile> {
  const target = await resolveInside(root, requested);
  try {
    // Checked before opening: opening a named pipe would wait for its writer.
    assertRegular(await stat(target.real), requested);
    const handle = await open(target.real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      // The version is taken before the content: a change in between then shows up as a conflict on save.
      const info = await handle.stat();
      assertRegular(info, requested);
      assertSize(info.size, requested);
      const bytes = await handle.readFile();
      assertSize(bytes.length, requested);

      const raw = decodeText(bytes);
      if (raw === undefined) throw new Failure("not_text", `Not a UTF-8 text file: ${requested}`, { path: requested });
      return {
        path: target.relative,
        text: normalizeText(raw),
        ...detectEol(raw),
        bom: raw.startsWith(BOM),
        mtimeMs: info.mtimeMs,
        size: info.size,
      };
    } finally {
      await handle.close();
    }
  } catch (error) {
    throw fromFsError(error, requested);
  }
}

export async function statFile(root: string, requested: string): Promise<FileStatus> {
  const target = await resolveInside(root, requested);
  const info = await statOrMissing(target.real, requested);
  return info === undefined ? { exists: false } : { exists: true, mtimeMs: info.mtimeMs, size: info.size };
}

/** Writes through a temporary file in the same folder, so the target is never left half written. */
export async function saveFile(root: string, request: SaveRequest): Promise<FileVersion> {
  const target = await resolveInside(root, request.path);
  const current = await checkVersion(target.real, request);
  const folder = path.dirname(target.real);
  const temporary = path.join(folder, `.qfe-${randomBytes(8).toString("hex")}.tmp`);
  let created = false;
  try {
    if (current === undefined) await mkdir(folder, { recursive: true });
    // Replacing a file needs no write access to it, so a read-only file has to be refused here.
    else await access(target.real, constants.W_OK);

    const handle = await open(temporary, "wx", 0o666);
    created = true;
    let written: Stats;
    try {
      await handle.writeFile(encodeText(request));
      if (current !== undefined) await handle.chmod(current.mode & 0o7777);
      await handle.sync();
      written = await handle.stat();
    } finally {
      await handle.close();
    }

    await checkVersion(target.real, request);
    await rename(temporary, target.real);
    created = false;
    return { mtimeMs: written.mtimeMs, size: written.size };
  } catch (error) {
    if (created) await unlink(temporary).catch(() => {});
    throw fromFsError(error, request.path);
  }
}

function encodeText({ text, eol, bom }: SaveRequest): string {
  const normalized = normalizeText(text);
  return (bom ? BOM : "") + (eol === "crlf" ? normalized.replaceAll("\n", "\r\n") : normalized);
}

/** The file now on disk, or `undefined` when there is none. Fails when it is not the expected version. */
async function checkVersion(real: string, { path: requested, expected }: SaveRequest): Promise<Stats | undefined> {
  const info = await statOrMissing(real, requested);
  if (expected === "any") return info;
  if (info === undefined) {
    throw new Failure("conflict", `File was deleted: ${requested}`, { path: requested, reason: "deleted" });
  }
  if (info.mtimeMs !== expected.mtimeMs || info.size !== expected.size) {
    const { mtimeMs, size } = info;
    throw new Failure("conflict", `File changed on disk: ${requested}`, {
      path: requested,
      reason: "changed",
      mtimeMs,
      size,
    });
  }
  return info;
}

async function statOrMissing(real: string, requested: string): Promise<Stats | undefined> {
  let info: Stats;
  try {
    info = await stat(real);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return undefined;
    throw fromFsError(error, requested);
  }
  assertRegular(info, requested);
  return info;
}

function assertRegular(info: Stats, requested: string): void {
  if (info.isFile()) return;
  const code = info.isDirectory() ? "EISDIR" : "ENOTREG";
  throw new Failure("io", `Not a regular file: ${requested}`, { path: requested, code });
}

function assertSize(size: number, requested: string): void {
  if (size <= MAX_FILE_SIZE) return;
  const data = { path: requested, size, limit: MAX_FILE_SIZE };
  throw new Failure("too_large", `File is larger than ${MAX_FILE_SIZE} bytes: ${requested}`, data);
}
