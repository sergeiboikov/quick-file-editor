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
  it("closes a tab without changes without asking", async () => {
    const project = openAll("a.ts");
    const confirm = vi.fn(async () => false);
    await expect(closeTab(project, project.active as Tab<{ text: string }>, confirm)).resolves.toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each([true, false])("with changes, does what the user answers: %s", async (answer) => {
    const project = openAll("a.ts");
    const tab = project.active as Tab<{ text: string }>;
    edited(tab, "x");
    await expect(closeTab(project, tab, async () => answer)).resolves.toBe(answer);
    expect(project.tabs).toEqual(answer ? [] : [tab]);
    expect(tab.dirty).toBe(true);
  });

  it("does not close another tab when this one is gone by the time of the answer", async () => {
    const project = openAll("a.ts", "b.ts");
    const tab = project.active as Tab<{ text: string }>;
    edited(tab, "x");
    const closed = closeTab(project, tab, async () => project.close(tab));
    await expect(closed).resolves.toBe(false);
    expect(paths(project.tabs)).toEqual(["a.ts"]);
  });
});

it("fileName takes the last part of a path", () => {
  expect(["src/core/plugin.ts", "README.md"].map(fileName)).toEqual(["plugin.ts", "README.md"]);
});
