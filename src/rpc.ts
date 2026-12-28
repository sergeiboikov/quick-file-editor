import { Rpc } from "@opencode/plugin/rpc";

const string = { type: "string" } as const;
const number = { type: "number" } as const;
const integer = { type: "integer" } as const;
const boolean = { type: "boolean" } as const;
const eol = { type: "string", enum: ["lf", "crlf"] } as const;

/** An object with these properties and no others. All are required, except the ones in `optional`. */
function object(properties: Record<string, unknown>, optional: Record<string, unknown> = {}) {
  return {
    type: "object",
    properties: { ...properties, ...optional },
    required: Object.keys(properties),
    additionalProperties: false,
  } as const;
}

const version = { mtimeMs: number, size: integer };

const errors = {
  outside_root: object({ path: string }),
  not_found: object({ path: string }),
  io: object({ path: string, code: string }),
};

/**
 * The contract between the panel and the server half. No method takes a project folder: the server uses the folder its
 * plugin instance was loaded for.
 */
export const QuickFileEditor = Rpc.define({
  id: "quick-file-editor",
  methods: {
    /** Reads a text file. `text` has `\n` line endings and no BOM, `eol` and `bom` tell how to write it back. */
    open: {
      input: object({ path: string }),
      output: object({ path: string, text: string, eol, mixedEol: boolean, bom: boolean, ...version }),
      errors: {
        ...errors,
        not_text: object({ path: string }),
        too_large: object({ path: string, size: integer, limit: integer }),
      },
    },
    /** Tells whether a file changed on disk. `mtimeMs` and `size` are there when it exists. */
    stat: {
      input: object({ path: string }),
      output: object({ exists: boolean }, version),
      errors,
    },
    /** Writes a file if it still is the `expected` version, or in any case with `force`. */
    save: {
      input: object({ path: string, text: string, eol, bom: boolean }, { expected: object(version), force: boolean }),
      output: object(version),
      errors: { ...errors, conflict: object({ path: string, reason: string }, version) },
    },
    /** Compares a text with the file in `HEAD`. `tracked` is false when there is nothing to compare with. */
    diff: {
      input: object({ path: string, text: string }),
      output: object({
        tracked: boolean,
        hunks: {
          type: "array",
          items: object({
            kind: { type: "string", enum: ["added", "modified", "deleted"] },
            oldStart: integer,
            oldLines: { type: "array", items: string },
            newStart: integer,
            newCount: integer,
          }),
        },
      }),
      errors,
    },
  },
  events: {},
});
