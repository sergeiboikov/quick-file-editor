import { describe, expect, it, vi } from "vitest";
import type { Result } from "../../gui/lib/rpc";
import { type FileVersion, type SaveInput, saveFailureMessage, saveTab } from "../../gui/lib/save";
import { edited, Project, type Tab } from "../../gui/lib/tabs";

interface Field {
  text: string;
}

const read = (editor: Field) => editor.text;

function type(tab: Tab<Field>, text: string) {
  tab.editor.text = text;
  edited(tab, text);
}

function openChanged(text: string) {
  const project = new Project<Field>("local", "/a");
  const file = { path: "a.ts", text: "old\n", eol: "crlf", mixedEol: true, bom: true, mtimeMs: 1, size: 5 } as const;
  const tab = project.open(file, (value) => ({ text: value }));
  type(tab, text);
  return { project, tab };
}

/** A server whose answers the test gives one by one. */
function server() {
  const answers: ((result: Result<FileVersion>) => void)[] = [];
  const write = vi.fn((_: SaveInput) => new Promise<Result<FileVersion>>((resolve) => answers.push(resolve)));
  const answer = async (result: Result<FileVersion>) => {
    await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0));
    answers.shift()?.(result);
  };
  return { write, answer };
}

const saved = (mtimeMs: number): Result<FileVersion> => ({ ok: true, value: { mtimeMs, size: 9 } });
const conflict = { type: "conflict", message: "Message", data: { reason: "changed" } };

describe("saveTab", () => {
  it("writes the text in the file's format and takes over the new version", async () => {
    const { project, tab } = openChanged("new\n");
    const write = vi.fn(async (_: SaveInput) => saved(2));
    await expect(saveTab(project, tab, read, write)).resolves.toBeUndefined();
    expect(write.mock.calls).toEqual([
      [{ path: "a.ts", text: "new\n", eol: "crlf", bom: true, expected: { mtimeMs: 1, size: 5 } }],
    ]);
    expect(tab.file).toMatchObject({ text: "new\n", mixedEol: false, mtimeMs: 2, size: 9 });
    expect(tab.dirty).toBe(false);
  });

  it("writes nothing without changes", async () => {
    const { project, tab } = openChanged("old\n");
    const write = vi.fn(async () => saved(2));
    await expect(saveTab(project, tab, read, write)).resolves.toBeUndefined();
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps what was typed during the write as unsaved", async () => {
    const { project, tab } = openChanged("new\n");
    const { write, answer } = server();
    const saving = saveTab(project, tab, read, write);
    type(tab, "newer\n");
    await answer(saved(2));
    await saving;
    expect(tab.editor.text).toBe("newer\n");
    expect(tab.file.text).toBe("new\n");
    expect(tab.dirty).toBe(true);
  });

  it("is still unsaved when the old text is back after the write", async () => {
    const { project, tab } = openChanged("new\n");
    const { write, answer } = server();
    const saving = saveTab(project, tab, read, write);
    type(tab, "old\n");
    expect(tab.dirty).toBe(false);
    await answer(saved(2));
    await saving;
    expect(tab.dirty).toBe(true);
  });

  it("writes a second save after the first one, based on its version", async () => {
    const { project, tab } = openChanged("new\n");
    const { write, answer } = server();
    const first = saveTab(project, tab, read, write);
    type(tab, "newer\n");
    const second = saveTab(project, tab, read, write);
    expect(write).toHaveBeenCalledTimes(1);
    await answer(saved(2));
    await answer(saved(3));
    await Promise.all([first, second]);
    expect(write.mock.calls[1]?.[0]).toMatchObject({ text: "newer\n", expected: { mtimeMs: 2, size: 9 } });
    expect(tab.dirty).toBe(false);
  });

  it("does not write the emptied editor of a tab closed while the save waited", async () => {
    const { project, tab } = openChanged("new\n");
    const { write, answer } = server();
    const first = saveTab(project, tab, read, write);
    const second = saveTab(project, tab, read, write);
    project.close(tab);
    type(tab, "");
    await answer(saved(2));
    await Promise.all([first, second]);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("keeps the text and the mark after a failure, and can be repeated", async () => {
    const { project, tab } = openChanged("new\n");
    const write = vi.fn(async (_: SaveInput): Promise<Result<FileVersion>> => ({ ok: false, failure: conflict }));
    await expect(saveTab(project, tab, read, write)).resolves.toBe(conflict);
    expect(tab).toMatchObject({ dirty: true, editor: { text: "new\n" }, file: { text: "old\n", mtimeMs: 1 } });
    write.mockResolvedValue(saved(2));
    await expect(saveTab(project, tab, read, write)).resolves.toBeUndefined();
    expect(tab.dirty).toBe(false);
  });

  it("is not blocked by a call that threw", async () => {
    const { project, tab } = openChanged("new\n");
    await expect(saveTab(project, tab, read, () => Promise.reject(new Error("lost")))).rejects.toThrow("lost");
    await saveTab(project, tab, read, async () => saved(2));
    expect(tab.dirty).toBe(false);
  });
});

it.each([
  ["conflict", { reason: "changed" }, "The file changed on disk"],
  ["conflict", { reason: "deleted" }, "The file was deleted from disk"],
  ["outside_root", undefined, "The file is outside the project"],
  ["io", { code: "EACCES" }, "No permission to write the file"],
  ["io", { code: "ENOSPC" }, "Message"],
  ["rpc.unavailable", undefined, "The server part of Quick File Editor is not loaded"],
])("explains %s with %o", (type, data, expected) => {
  expect(saveFailureMessage({ type, message: "Message", data })).toBe(expected);
});
