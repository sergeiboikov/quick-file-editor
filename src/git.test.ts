import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHeadReader } from "./git.js";

let base: string;
let root: string;

const git = (...args: string[]) => {
  const { GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, ...env } = process.env;
  const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
  const isolated = { ...env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  return execFileSync("git", [...identity, ...args], { cwd: root, env: isolated, encoding: "utf8" });
};

async function commit(files: Record<string, string | Buffer>): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), content);
  }
  git("add", "--all");
  git("commit", "--quiet", "--message", "test");
}

beforeEach(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), "qfe-git-")));
  root = path.join(base, "repo");
  await mkdir(root);
  git("init", "--quiet");
});

afterEach(() => rm(base, { recursive: true, force: true }));

describe("createHeadReader", () => {
  it("reads the committed version, not the one on disk or in the index", async () => {
    await commit({ "a.txt": "one\n" });
    await writeFile(path.join(root, "a.txt"), "staged\n");
    git("add", "a.txt");
    await writeFile(path.join(root, "a.txt"), "edited\n");
    await expect(createHeadReader()(root, "a.txt")).resolves.toBe("one\n");
  });

  it("sees a new commit", async () => {
    const read = createHeadReader();
    await commit({ "a.txt": "one\n" });
    await expect(read(root, "a.txt")).resolves.toBe("one\n");
    await expect(read(root, "a.txt")).resolves.toBe("one\n");
    await commit({ "a.txt": "two\n" });
    await expect(read(root, "a.txt")).resolves.toBe("two\n");
  });

  it("counts paths from the project folder inside a larger repository", async () => {
    await commit({ "app/a.txt": "inner\n", "a.txt": "outer\n" });
    await expect(createHeadReader()(path.join(root, "app"), "a.txt")).resolves.toBe("inner\n");
  });

  it.skipIf(process.platform === "win32")("treats special characters in names as names", async () => {
    const names = [
      "a; touch pwned.txt",
      "$(touch pwned.txt)",
      "--output=x",
      "-p",
      "a b",
      "*.txt",
      ":(top)a",
      "имя.txt",
    ];
    await commit(Object.fromEntries(names.map((name) => [name, `${name}\n`])));
    const read = createHeadReader();
    for (const name of names) await expect(read(root, name)).resolves.toBe(`${name}\n`);
    expect((await readdir(root)).sort()).toEqual([".git", ...names].sort());
  });

  it("has nothing to compare with outside of HEAD", async () => {
    const read = createHeadReader();
    await writeFile(path.join(root, "a.txt"), "x");
    await expect(read(root, "a.txt"), "no commits").resolves.toBeUndefined();
    await commit({ "b.txt": "x", binary: Buffer.from([0, 1, 2]) });
    await writeFile(path.join(root, "new.txt"), "x");
    await expect(read(root, "new.txt"), "untracked").resolves.toBeUndefined();
    await expect(read(root, "binary"), "not a text").resolves.toBeUndefined();
    await expect(read(base, "secret.txt"), "no repository").resolves.toBeUndefined();
  });

  it("has nothing to compare with when git is missing", async () => {
    await commit({ "a.txt": "one\n" });
    await expect(createHeadReader({ command: "qfe-no-such-git" })(root, "a.txt")).resolves.toBeUndefined();
  });

  it.skipIf(process.platform === "win32")("stops a git that does not answer", async () => {
    const command = path.join(base, "slow-git");
    await writeFile(command, "#!/bin/sh\nexec sleep 30\n");
    await chmod(command, 0o755);
    const start = performance.now();
    await expect(createHeadReader({ command, timeoutMs: 100 })(root, "a.txt")).resolves.toBeUndefined();
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
