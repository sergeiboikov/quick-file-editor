import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openFile, saveFile } from "./files.js";

const beforeRename = vi.hoisted(() => vi.fn<(target: string) => Promise<void>>());

vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  const rename: typeof fs.rename = async (from, to) => {
    await beforeRename(String(to));
    await fs.rename(from, to);
  };
  return { ...fs, rename };
});

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "qfe-fault-"));
  await writeFile(path.join(root, "a.txt"), "old\n");
});

afterEach(() => rm(root, { recursive: true, force: true }));

it("keeps the file and removes the temporary one when replacing fails", async () => {
  const { mtimeMs, size } = await openFile(root, "a.txt");
  let during: string[] = [];
  beforeRename.mockImplementationOnce(async () => {
    during = await readdir(root);
    throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
  });

  const request = { path: "a.txt", text: "new\n", eol: "lf", bom: false, expected: { mtimeMs, size } } as const;
  await expect(saveFile(root, request)).rejects.toMatchObject({ type: "io", data: { code: "ENOSPC" } });

  expect(during).toHaveLength(2);
  expect(await readdir(root)).toEqual(["a.txt"]);
  expect(await readFile(path.join(root, "a.txt"), "utf8")).toBe("old\n");
});
