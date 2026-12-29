import { describe, expect, it, vi } from "vitest";
import { closeTab, edited, fileName, type OpenedFile, Projects, type Tab } from "../../gui/lib/tabs";

const file = (path: string, text = `${path}\n`): OpenedFile => ({
  path,
  text,
  eol: "lf",
  mixedEol: false,
  bom: false,
  mtimeMs: 1,
  size: text.length,
});
const editor = (text: string) => ({ text });
const paths = (tabs: Tab<unknown>[]) => tabs.map((tab) => tab.file.path);

function openAll(...names: string[]) {
  const project = new Projects<{ text: string }>().get("local", "/a");
  for (const name of names) project.open(file(name), editor);
  return project;
}

describe("Project", () => {
  it("activates the tab of an open file and keeps its text", () => {
    const project = openAll("a.ts", "b.ts");
    const [first] = project.tabs;
    const create = vi.fn(editor);
    expect(project.open(file("a.ts", "changed on disk\n"), create)).toBe(first);
    expect(create).not.toHaveBeenCalled();
    expect(project.active).toBe(first);
    expect(first?.file.text).toBe("a.ts\n");
    expect(project.tabs).toHaveLength(2);
  });

  it("opens a new tab after the active one", () => {
    const project = openAll("a.ts", "b.ts", "c.ts");
    project.active = project.find("a.ts");
    project.open(file("d.ts"), editor);
    expect(paths(project.tabs)).toEqual(["a.ts", "d.ts", "b.ts", "c.ts"]);
    expect(project.active).toBe(project.find("d.ts"));
  });

  it.each([
    ["b.ts", "b.ts", "c.ts"],
    ["c.ts", "c.ts", "b.ts"],
    ["b.ts", "a.ts", "b.ts"],
  ])("with %s active, closing %s leaves %s active", (active, closed, expected) => {
    const project = openAll("a.ts", "b.ts", "c.ts");
    project.active = project.find(active);
    project.close(project.find(closed) as Tab<{ text: string }>);
    expect(project.active?.file.path).toBe(expected);
    expect(project.find(closed)).toBeUndefined();
  });

  it("has no active tab after the last one is closed", () => {
    const project = openAll("a.ts");
    project.close(project.active as Tab<{ text: string }>);
    expect(project.active).toBeUndefined();
  });
});

describe("Projects", () => {
  it("keeps the same path in two folders and on two servers apart", () => {
    const projects = new Projects<{ text: string }>();
    projects.get("local", "/a").open(file("README.md", "a"), editor);
    projects.get("local", "/b").open(file("README.md", "b"), editor);
    expect(projects.get("remote", "/a").tabs).toEqual([]);
    expect(projects.get("local", "/a").active?.editor.text).toBe("a");
    expect(projects.get("local", "/b").active?.editor.text).toBe("b");
  });

  it("gives two sessions of one folder the same tabs", () => {
    const projects = new Projects<{ text: string }>();
    projects.get("local", "/a").open(file("README.md"), editor);
    expect(projects.get("local", "/a").tabs).toHaveLength(1);
    expect(projects.all()).toHaveLength(1);
  });
});

describe("edited", () => {
  it("marks a tab until its text is the file's again and asks to draw only when something shown changed", () => {
    const tab = openAll("a.ts").active as Tab<{ text: string }>;
    expect(edited(tab, "x\n")).toBe(true);
    expect(tab.dirty).toBe(true);
    expect(edited(tab, "xy\n")).toBe(false);
    expect(edited(tab, "xy\n\n")).toBe(true);
    expect(tab.lines).toBe(3);
    expect(edited(tab, "a.ts\n")).toBe(true);
    expect(tab.dirty).toBe(false);
  });
});

describe("closeTab", () => {
  const save = vi.fn(async () => true);

  it("closes a tab without changes without asking", async () => {
    const project = openAll("a.ts");
    const ask = vi.fn(async () => "cancel" as const);
    await expect(closeTab(project, project.active as Tab<{ text: string }>, ask, save)).resolves.toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    ["discard", true],
    ["cancel", false],
  ] as const)("with changes, on %s does not save, closed: %s", async (answer, closes) => {
    const project = openAll("a.ts");
    const tab = project.active as Tab<{ text: string }>;
    edited(tab, "x");
    await expect(closeTab(project, tab, async () => answer, save)).resolves.toBe(closes);
    expect(project.tabs).toEqual(closes ? [] : [tab]);
    expect(tab.dirty).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ["is written", true, false, true],
    ["is not written", false, true, false],
    ["is edited during the write", true, true, false],
  ])("on save, when the file %s", async (_, written, dirtyAfter, closes) => {
    const project = openAll("a.ts");
    const tab = project.active as Tab<{ text: string }>;
    edited(tab, "x");
    const closed = closeTab(
      project,
      tab,
      async () => "save",
      async () => {
        tab.dirty = dirtyAfter;
        return written;
      },
    );
    await expect(closed).resolves.toBe(closes);
    expect(project.tabs).toEqual(closes ? [] : [tab]);
  });

  it("does not close another tab when this one is gone by the time of the answer", async () => {
    const project = openAll("a.ts", "b.ts");
    const tab = project.active as Tab<{ text: string }>;
    edited(tab, "x");
    const ask = async () => {
      project.close(tab);
      return "discard" as const;
    };
    await expect(closeTab(project, tab, ask, save)).resolves.toBe(false);
    expect(paths(project.tabs)).toEqual(["a.ts"]);
  });
});

it("fileName takes the last part of a path", () => {
  expect(["src/core/plugin.ts", "README.md"].map(fileName)).toEqual(["plugin.ts", "README.md"]);
});
