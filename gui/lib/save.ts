import type { Failure, Result } from "./rpc";
import { edited, type OpenedFile, type Project, type Tab } from "./tabs";

/** What the server's `save` takes. */
export type SaveInput = Pick<OpenedFile, "path" | "text" | "eol" | "bom"> & { expected: FileVersion };
export type FileVersion = Pick<OpenedFile, "mtimeMs" | "size">;

/**
 * Writes a tab's text to its file. Returns what went wrong, if anything did. The user can go on typing meanwhile: what
 * was not written stays marked as unsaved.
 */
export async function saveTab<E>(
  project: Project<E>,
  tab: Tab<E>,
  read: (editor: E) => string,
  write: (input: SaveInput) => Promise<Result<FileVersion>>,
): Promise<Failure | undefined> {
  // Two writes at once would both expect the same version on disk, and the second would look like a conflict.
  while (tab.saving !== undefined) await tab.saving;
  // Closing a tab empties its editor, so a save that waited until then must not write that.
  if (!project.tabs.includes(tab)) return undefined;
  const text = read(tab.editor);
  if (text === tab.file.text) return undefined;

  const { path, eol, bom, mtimeMs, size } = tab.file;
  const writing = write({ path, text, eol, bom, expected: { mtimeMs, size } });
  tab.saving = writing.then(
    () => undefined,
    () => undefined,
  );
  try {
    const result = await writing;
    if (!result.ok) return result.failure;
    tab.file = { ...tab.file, text, mixedEol: false, mtimeMs: result.value.mtimeMs, size: result.value.size };
    edited(tab, read(tab.editor));
    return undefined;
  } finally {
    tab.saving = undefined;
  }
}

/** What to tell the user when a file was not saved. */
export function saveFailureMessage({ type, message, data }: Failure): string {
  switch (type) {
    case "conflict":
      return data?.reason === "deleted" ? "The file was deleted from disk" : "The file changed on disk";
    case "outside_root":
      return "The file is outside the project";
    case "rpc.unavailable":
      return "The server part of Quick File Editor is not loaded";
    default:
      return data?.code === "EACCES" || data?.code === "EPERM" ? "No permission to write the file" : message;
  }
}
