import { execFile } from "node:child_process";
import { decodeText, MAX_FILE_SIZE, normalizeText } from "./files.js";

export const GIT_TIMEOUT_MS = 5000;

/** The committed version may be larger than a file the editor opens, but not without a limit. */
const MAX_OUTPUT = 4 * MAX_FILE_SIZE;
const MAX_CACHED = 16;

export interface GitOptions {
  /** The program to run, for tests. */
  command?: string;
  timeoutMs?: number;
}

/**
 * Reads the text of a file in `HEAD`, or `undefined` when there is nothing to compare with: no Git, no repository, no
 * commits, no such file in `HEAD`, not a text, or Git did not answer in time.
 */
export type HeadReader = (folder: string, relative: string, signal?: AbortSignal) => Promise<string | undefined>;

export function createHeadReader({ command = "git", timeoutMs = GIT_TIMEOUT_MS }: GitOptions = {}): HeadReader {
  // A blob id names its content, so an entry never goes stale: a new commit gives a new id.
  const texts = new Map<string, string | undefined>();

  const run = (folder: string, args: string[], signal?: AbortSignal) =>
    new Promise<Buffer | undefined>((resolve) => {
      const options = {
        cwd: folder,
        encoding: "buffer",
        env: gitEnvironment(),
        killSignal: "SIGKILL",
        maxBuffer: MAX_OUTPUT,
        signal,
        timeout: timeoutMs,
        windowsHide: true,
      } as const;
      execFile(command, args, options, (error, stdout) => resolve(error === null ? stdout : undefined));
    });

  return async (folder, relative, signal) => {
    // `./` counts the path from the project folder, also inside a larger repository, and keeps a name that starts with
    // `-` from being read as an option.
    const found = await run(folder, ["rev-parse", "--verify", "--quiet", `HEAD:./${relative}`], signal);
    const blob = found?.toString("latin1").trim();
    if (!blob) return undefined;

    if (texts.has(blob)) {
      const text = texts.get(blob);
      texts.delete(blob);
      texts.set(blob, text);
      return text;
    }
    const bytes = await run(folder, ["cat-file", "blob", blob], signal);
    if (bytes === undefined) return undefined;
    const raw = decodeText(bytes);
    const text = raw === undefined ? undefined : normalizeText(raw);
    texts.set(blob, text);
    for (const oldest of texts.keys()) {
      if (texts.size <= MAX_CACHED) break;
      texts.delete(oldest);
    }
    return text;
  };
}

/** The repository is found from the folder, not from variables that a Git hook or a shell left in the environment. */
function gitEnvironment(): NodeJS.ProcessEnv {
  const { GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, GIT_PREFIX, ...env } = process.env;
  return { ...env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" };
}
