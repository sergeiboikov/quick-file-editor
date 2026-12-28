import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_FILE_SIZE, openFile, resolveInside, type SaveRequest, saveFile, statFile } from "./files.js";

let base: string;
let root: string;

beforeEach(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), "qfe-")));
  root = path.join(base, "repo");
  await mkdir(path.join(root, "src"), { recursive: true });
  await mkdir(path.join(base, "repo-other"));
  await writeFile(path.join(base, "secret.txt"), "secret");
  await writeFile(path.join(base, "repo-other", "a.txt"), "other");
  await writeFile(path.join(root, "src", "app.ts"), "one\ntwo\n");
});

afterEach(() => rm(base, { recursive: true, force: true }));

const inRoot = (...parts: string[]) => path.join(root, ...parts);

describe("resolveInside", () => {
  it("accepts relative and absolute paths inside the project", async () => {
    const expected = { relative: "src/app.ts", real: inRoot("src", "app.ts"), realRelative: "src/app.ts" };
    await expect(resolveInside(root, "src/app.ts")).resolves.toMatchObject(expected);
    await expect(resolveInside(root, "./src/../src/app.ts")).resolves.toMatchObject(expected);
    await expect(resolveInside(root, inRoot("src", "app.ts"))).resolves.toMatchObject(expected);
  });

  it("accepts a missing file, also in a missing folder", async () => {
    await expect(resolveInside(root, "new/deep/file.ts")).resolves.toMatchObject({
      real: inRoot("new", "deep", "file.ts"),
    });
  });

  it("accepts names that only look like a parent folder", async () => {
    await writeFile(inRoot("..notes"), "x");
    await expect(resolveInside(root, "..notes")).resolves.toMatchObject({ relative: "..notes" });
  });

  it.each(["", ".", "..", "../secret.txt", "src/../../secret.txt", "../missing.txt", "a\0b", "/etc/passwd"])(
    "rejects %j",
    async (requested) => {
      await expect(resolveInside(root, requested)).rejects.toMatchObject({ type: "outside_root" });
    },
  );

  it("rejects a sibling folder with a similar name", async () => {
    const requested = path.join(base, "repo-other", "a.txt");
    await expect(resolveInside(root, requested)).rejects.toMatchObject({ type: "outside_root" });
  });

  it("rejects links that lead outside, to a file or through a folder", async () => {
    await symlink(path.join(base, "secret.txt"), inRoot("link.txt"));
    await symlink(base, inRoot("up"));
    await expect(resolveInside(root, "link.txt")).rejects.toMatchObject({ type: "outside_root" });
    await expect(resolveInside(root, "up/secret.txt")).rejects.toMatchObject({ type: "outside_root" });
    await expect(resolveInside(root, "up/new.txt")).rejects.toMatchObject({ type: "outside_root" });
  });

  it("rejects a dangling link, so nothing is written through it", async () => {
    await symlink(path.join(base, "created.txt"), inRoot("dangling"));
    await expect(resolveInside(root, "dangling")).rejects.toMatchObject({ type: "not_found" });
  });

  it("follows links inside the project and keeps the requested name", async () => {
    await symlink("src/app.ts", inRoot("link.ts"));
    await expect(resolveInside(root, "link.ts")).resolves.toMatchObject({
      relative: "link.ts",
      realRelative: "src/app.ts",
    });
  });

  it("works when the project itself is opened through a link", async () => {
    const alias = path.join(base, "alias");
    await symlink(root, alias);
    await expect(resolveInside(alias, "src/app.ts")).resolves.toMatchObject({ relative: "src/app.ts" });
    await expect(resolveInside(alias, inRoot("src", "app.ts"))).resolves.toMatchObject({ relative: "src/app.ts" });
  });
});

describe("openFile", () => {
  it.each([
    ["LF", "a\nb\n", { text: "a\nb\n", eol: "lf", mixedEol: false, bom: false }],
    ["CRLF", "a\r\nb\r\n", { text: "a\nb\n", eol: "crlf", mixedEol: false, bom: false }],
    ["mostly CRLF", "a\r\nb\r\nc\n", { text: "a\nb\nc\n", eol: "crlf", mixedEol: true, bom: false }],
    ["mostly LF", "a\nb\nc\r\n", { text: "a\nb\nc\n", eol: "lf", mixedEol: true, bom: false }],
    ["BOM", "\uFEFFa\n", { text: "a\n", eol: "lf", mixedEol: false, bom: true }],
    ["an empty file", "", { text: "", eol: "lf", mixedEol: false, bom: false }],
    ["non-ASCII text", "привет\n", { text: "привет\n", eol: "lf", mixedEol: false, bom: false }],
  ])("reads %s", async (_name, content, expected) => {
    await writeFile(inRoot("a.txt"), content);
    const { mtimeMs, size } = await stat(inRoot("a.txt"));
    await expect(openFile(root, "a.txt")).resolves.toEqual({ path: "a.txt", ...expected, mtimeMs, size });
  });

  it("rejects null bytes and invalid UTF-8", async () => {
    await writeFile(inRoot("null"), Buffer.from([97, 0, 98]));
    await writeFile(inRoot("latin1"), Buffer.from([0xe9, 0x20]));
    await expect(openFile(root, "null")).rejects.toMatchObject({ type: "not_text" });
    await expect(openFile(root, "latin1")).rejects.toMatchObject({ type: "not_text" });
  });

  it("opens a file at the size limit and rejects one byte more", async () => {
    await writeFile(inRoot("limit"), "a".repeat(MAX_FILE_SIZE));
    await writeFile(inRoot("over"), "a".repeat(MAX_FILE_SIZE + 1));
    await expect(openFile(root, "limit")).resolves.toMatchObject({ size: MAX_FILE_SIZE });
    await expect(openFile(root, "over")).rejects.toMatchObject({
      type: "too_large",
      data: { size: MAX_FILE_SIZE + 1, limit: MAX_FILE_SIZE },
    });
  });

  it("rejects a folder and a missing file", async () => {
    await expect(openFile(root, "src")).rejects.toMatchObject({ type: "io", data: { code: "EISDIR" } });
    await expect(openFile(root, "nope.ts")).rejects.toMatchObject({ type: "not_found" });
    await expect(openFile(root, "src/app.ts/x")).rejects.toMatchObject({ type: "not_found" });
  });
});

describe("statFile", () => {
  it("reports the version of a file and that a file is missing", async () => {
    const { mtimeMs, size } = await stat(inRoot("src", "app.ts"));
    await expect(statFile(root, "src/app.ts")).resolves.toEqual({ exists: true, mtimeMs, size });
    await expect(statFile(root, "gone.ts")).resolves.toEqual({ exists: false });
    await expect(statFile(root, "../secret.txt")).rejects.toMatchObject({ type: "outside_root" });
  });
});

describe("saveFile", () => {
  const file = "src/app.ts";
  const onDisk = () => readFile(inRoot(file), "utf8");

  async function request(change: Partial<SaveRequest> = {}): Promise<SaveRequest> {
    const { mtimeMs, size } = await openFile(root, file);
    return { path: file, text: "new\n", eol: "lf", bom: false, expected: { mtimeMs, size }, ...change };
  }

  it("writes the text and returns the version now on disk", async () => {
    const saved = await saveFile(root, await request());
    expect(await onDisk()).toBe("new\n");
    await expect(statFile(root, file)).resolves.toEqual({ exists: true, ...saved });
    await expect(saveFile(root, await request({ text: "again\n", expected: saved }))).resolves.toBeDefined();
    expect(await readdir(inRoot("src"))).toEqual(["app.ts"]);
  });

  it("changes only the edited line of a CRLF file with a BOM", async () => {
    await writeFile(inRoot(file), "\uFEFFone\r\ntwo\r\n");
    const { text, eol, bom } = await openFile(root, file);
    await saveFile(root, await request({ text: text.replace("two", "2"), eol, bom }));
    expect(await onDisk()).toBe("\uFEFFone\r\n2\r\n");
  });

  it("does not double line endings that already are CRLF", async () => {
    await saveFile(root, await request({ text: "a\r\nb\n", eol: "crlf" }));
    expect(await onDisk()).toBe("a\r\nb\r\n");
  });

  it("reports a conflict when the time or the size differs, and keeps the file", async () => {
    const stale = await request();
    await utimes(inRoot(file), new Date(), new Date(Date.now() + 5000));
    await expect(saveFile(root, stale)).rejects.toMatchObject({ type: "conflict", data: { reason: "changed" } });

    const { mtimeMs } = await stat(inRoot(file));
    const wrongSize = await request({ expected: { mtimeMs, size: 1 } });
    await expect(saveFile(root, wrongSize)).rejects.toMatchObject({ type: "conflict", data: { reason: "changed" } });
    expect(await onDisk()).toBe("one\ntwo\n");
    expect(await readdir(inRoot("src"))).toEqual(["app.ts"]);
  });

  it("creates a deleted file again only when forced", async () => {
    const known = await request();
    await rm(inRoot("src"), { recursive: true });
    await expect(saveFile(root, known)).rejects.toMatchObject({ type: "conflict", data: { reason: "deleted" } });
    await saveFile(root, { ...known, expected: "any" });
    expect(await onDisk()).toBe("new\n");
  });

  it("overwrites a changed file when forced, but still not outside the project", async () => {
    const stale = await request({ expected: "any" });
    await writeFile(inRoot(file), "changed by the agent\n");
    await saveFile(root, stale);
    expect(await onDisk()).toBe("new\n");

    await expect(saveFile(root, { ...stale, path: "../secret.txt" })).rejects.toMatchObject({ type: "outside_root" });
    expect(await readFile(path.join(base, "secret.txt"), "utf8")).toBe("secret");
  });

  it("writes through a link and keeps it a link", async () => {
    await symlink("src/app.ts", inRoot("link.ts"));
    await saveFile(root, await request({ path: "link.ts" }));
    expect(await onDisk()).toBe("new\n");
    expect(await readlink(inRoot("link.ts"))).toBe("src/app.ts");
  });

  it.skipIf(process.platform === "win32")("keeps the permissions", async () => {
    await chmod(inRoot(file), 0o775);
    await saveFile(root, await request());
    expect((await stat(inRoot(file))).mode & 0o777).toBe(0o775);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("refuses a read-only file", async () => {
    await chmod(inRoot(file), 0o444);
    await expect(saveFile(root, await request())).rejects.toMatchObject({ type: "io", data: { code: "EACCES" } });
    expect(await onDisk()).toBe("one\ntwo\n");
  });

  it("refuses to replace a folder", async () => {
    await expect(saveFile(root, await request({ path: "src", expected: "any" }))).rejects.toMatchObject({ type: "io" });
  });
});
