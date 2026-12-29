import { countLines, type Scroll } from "./scroll";

/** A file as the server half returns it. */
export interface OpenedFile {
  path: string;
  /** Always with `\n` line endings and without a BOM. `eol` and `bom` tell how to write it back. */
  text: string;
  eol: "lf" | "crlf";
  mixedEol: boolean;
  bom: boolean;
  mtimeMs: number;
  size: number;
}

export interface Tab<E> {
  /** The file as it was last read or saved. */
  file: OpenedFile;
  /** Holds the text the user sees, with its undo history. */
  readonly editor: E;
  /** The text differs from the file. */
  dirty: boolean;
  lines: number;
  scroll: Scroll;
  /** Settles when the write in progress ends. */
  saving?: Promise<void> | undefined;
}

/** The tabs of one project. */
export class Project<E> {
  readonly server: string;
  readonly directory: string;
  readonly tabs: Tab<E>[] = [];
  active: Tab<E> | undefined;

  constructor(server: string, directory: string) {
    this.server = server;
    this.directory = directory;
  }

  find(path: string): Tab<E> | undefined {
    return this.tabs.find((tab) => tab.file.path === path);
  }

  /** Shows a file: in its tab if it is open, which keeps the text there, or in a new one after the active tab. */
  open(file: OpenedFile, createEditor: (text: string) => E): Tab<E> {
    let tab = this.find(file.path);
    if (tab === undefined) {
      tab = {
        file,
        editor: createEditor(file.text),
        dirty: false,
        lines: countLines(file.text),
        scroll: { y: 0, jump: 0 },
      };
      this.tabs.splice(this.active === undefined ? this.tabs.length : this.tabs.indexOf(this.active) + 1, 0, tab);
    }
    this.active = tab;
    return tab;
  }

  /** Removes a tab. If it was active, the one that takes its place becomes active, or else the last one. */
  close(tab: Tab<E>): boolean {
    const index = this.tabs.indexOf(tab);
    if (index === -1) return false;
    this.tabs.splice(index, 1);
    if (this.active === tab) this.active = this.tabs[index] ?? this.tabs.at(-1);
    return true;
  }
}

/** Projects by server and folder, so that sessions with the same folder share their tabs and others do not. */
export class Projects<E> {
  private readonly projects = new Map<string, Project<E>>();

  get(server: string, directory: string): Project<E> {
    const key = projectKey(server, directory);
    let project = this.projects.get(key);
    if (project === undefined) {
      project = new Project(server, directory);
      this.projects.set(key, project);
    }
    return project;
  }

  all(): Project<E>[] {
    return [...this.projects.values()];
  }
}

export function projectKey(server: string, directory: string): string {
  return `${server}:${directory}`;
}

/** Takes in the text after an edit. Returns whether the panel has to be drawn again. */
export function edited(tab: Tab<unknown>, text: string): boolean {
  const dirty = text !== tab.file.text;
  const lines = countLines(text);
  const changed = dirty !== tab.dirty || lines !== tab.lines;
  tab.dirty = dirty;
  tab.lines = lines;
  return changed;
}

export type CloseAnswer = "save" | "discard" | "cancel";

/**
 * Closes a tab. If that would lose changes, `ask` decides, and `save` tells whether the file was written. Returns
 * whether this call closed the tab.
 */
export async function closeTab<E>(
  project: Project<E>,
  tab: Tab<E>,
  ask: (tab: Tab<E>) => Promise<CloseAnswer>,
  save: (tab: Tab<E>) => Promise<boolean>,
): Promise<boolean> {
  if (tab.dirty) {
    const answer = await ask(tab);
    if (answer === "cancel") return false;
    // Still changed after a save means the user typed during it.
    if (answer === "save" && (!(await save(tab)) || tab.dirty)) return false;
  }
  return project.close(tab);
}

export function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}
