import { Plugin } from "@opencode/plugin";
import { diffLines } from "./diff.js";
import { Failure } from "./errors.js";
import { type Eol, type FileVersion, openFile, resolveInside, saveFile, statFile } from "./files.js";
import { createHeadReader } from "./git.js";
import { QuickFileEditor } from "./rpc.js";

// OpenCode checks inputs against the JSON Schema of the contract, but types them as `unknown`.
interface PathInput {
  path: string;
}

interface DiffInput extends PathInput {
  text: string;
}

interface SaveInput extends DiffInput {
  eol: Eol;
  bom: boolean;
  expected?: FileVersion;
  force?: boolean;
}

/** Reports a {@link Failure} as an error the method declares, so the panel can tell the cases apart by type. */
async function declared<T>(
  context: { error: (type: never, message: string, data: never) => unknown },
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Failure) throw context.error(error.type as never, error.message, error.data as never);
    throw error;
  }
}

export default Plugin.define({
  id: "quick-file-editor",
  async setup(ctx) {
    const root = ctx.location.directory;
    const readHead = createHeadReader();

    await ctx.rpc.register(QuickFileEditor, {
      open: (input, context) => declared(context, () => openFile(root, (input as PathInput).path)),
      stat: (input, context) => declared(context, () => statFile(root, (input as PathInput).path)),
      save: (input, context) =>
        declared(context, async () => {
          const { expected, force, ...request } = input as SaveInput;
          if (force !== true && expected === undefined) {
            throw new Failure("io", "Either expected or force is required", { path: request.path, code: "EINVAL" });
          }
          return saveFile(root, { ...request, expected: force === true || expected === undefined ? "any" : expected });
        }),
      diff: (input, context) =>
        declared(context, async () => {
          const { path, text } = input as DiffInput;
          const { realRoot, realRelative } = await resolveInside(root, path);
          const head = await readHead(realRoot, realRelative, context.signal);
          return head === undefined ? { tracked: false, hunks: [] } : { tracked: true, hunks: diffLines(head, text) };
        }),
    });
  },
});
