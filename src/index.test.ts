import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import plugin from "./index.js";
import { QuickFileEditor } from "./rpc.js";

type Method = keyof typeof QuickFileEditor.methods;
type Handlers = Record<Method, (input: unknown, context: unknown) => Promise<Record<string, unknown>>>;

let base: string;

beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), "qfe-rpc-"));
});

afterEach(() => rm(base, { recursive: true, force: true }));

/** Loads the plugin for a project the way OpenCode does and returns a caller for its methods. */
async function load(name: string) {
  const directory = path.join(base, name);
  await mkdir(directory, { recursive: true });
  let handlers: Handlers | undefined;
  const register = async (definition: unknown, implementation: Handlers) => {
    expect(definition).toBe(QuickFileEditor);
    handlers = implementation;
  };
  await plugin.setup({ location: { directory }, rpc: { register } } as never);

  const call = async (method: Method, input: Record<string, unknown>) => {
    const error = (type: string, message: string, data: unknown) => {
      expect(Object.keys(QuickFileEditor.methods[method].errors)).toContain(type);
      return { type, message, data };
    };
    const output = await handlers?.[method](input, { signal: new AbortController().signal, error });
    return output as Record<string, unknown>;
  };
  return { directory, call };
}

const save = { text: "new\n", eol: "lf", bom: false };

describe("server half", () => {
  it("reads each project from its own folder", async () => {
    const [a, b] = [await load("a"), await load("b")];
    await writeFile(path.join(a.directory, "README.md"), "project a\n");
    await writeFile(path.join(b.directory, "README.md"), "project b\n");
    await expect(a.call("open", { path: "README.md" })).resolves.toMatchObject({ text: "project a\n" });
    await expect(b.call("open", { path: "README.md" })).resolves.toMatchObject({ text: "project b\n" });
  });

  it("takes the root only from the location", async () => {
    const { call } = await load("a");
    await writeFile(path.join(base, "secret.txt"), "secret");
    const input = { path: "secret.txt", directory: base, root: base };
    await expect(call("open", input)).rejects.toMatchObject({ type: "not_found" });
  });

  it.each<[Method, Record<string, unknown>]>([
    ["open", {}],
    ["stat", {}],
    ["save", { ...save, force: true }],
    ["diff", { text: "" }],
  ])("%s refuses a path outside the project with a declared error", async (method, input) => {
    const { call } = await load("a");
    const failed = call(method, { ...input, path: "../secret.txt" });
    await expect(failed).rejects.toMatchObject({ type: "outside_root", data: { path: "../secret.txt" } });
  });

  it("opens, saves and reports a conflict", async () => {
    const { directory, call } = await load("a");
    const file = path.join(directory, "a.txt");
    await writeFile(file, "old\n");
    const { mtimeMs, size } = await call("open", { path: "a.txt" });
    const expected = { mtimeMs, size };

    const saved = await call("save", { ...save, path: "a.txt", expected });
    await expect(call("stat", { path: "a.txt" })).resolves.toEqual({ exists: true, ...saved });

    const stale = { ...save, path: "a.txt", text: "stale\n", expected: { mtimeMs: 1, size } };
    await expect(call("save", stale)).rejects.toMatchObject({ type: "conflict", data: { reason: "changed" } });
    expect(await readFile(file, "utf8")).toBe("new\n");

    await call("save", { ...stale, force: true });
    expect(await readFile(file, "utf8")).toBe("stale\n");
  });

  it("does not overwrite without expected or force", async () => {
    const { directory, call } = await load("a");
    await writeFile(path.join(directory, "a.txt"), "old\n");
    await expect(call("save", { ...save, path: "a.txt" })).rejects.toMatchObject({ data: { code: "EINVAL" } });
    await expect(call("save", { ...save, path: "a.txt", force: false })).rejects.toMatchObject({ type: "io" });
    expect(await readFile(path.join(directory, "a.txt"), "utf8")).toBe("old\n");
  });

  it("compares the given text with HEAD and follows new commits", async () => {
    const { directory, call } = await load("a");
    const git = (...args: string[]) => {
      const { GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, ...env } = process.env;
      const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
      const isolated = { ...env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
      execFileSync("git", [...identity, ...args], { cwd: directory, env: isolated });
    };
    const lines = Array.from({ length: 5000 }, (_, i) => `line ${i}`);
    const changed = lines.with(9, "edited").join("\n");
    const input = { path: "a.txt", text: changed };
    await writeFile(path.join(directory, "a.txt"), lines.join("\n"));
    await expect(call("diff", input)).resolves.toEqual({ tracked: false, hunks: [] });

    git("init", "--quiet");
    git("add", "--all");
    git("commit", "--quiet", "--message", "one");
    const hunk = { kind: "modified", oldStart: 10, oldLines: ["line 9"], newStart: 10, newCount: 1 };
    await expect(call("diff", input)).resolves.toEqual({ tracked: true, hunks: [hunk] });

    const start = performance.now();
    await call("diff", input);
    expect(performance.now() - start).toBeLessThan(200);

    await writeFile(path.join(directory, "a.txt"), changed);
    git("commit", "--quiet", "--all", "--message", "two");
    await expect(call("diff", input)).resolves.toEqual({ tracked: true, hunks: [] });
  });
});
