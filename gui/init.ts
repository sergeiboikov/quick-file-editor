import plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import { createCloseDialog } from "./dialog";
import { addRecent, removeRecent } from "./lib/recent";
import { callServer, openFailureMessage, RPC_ID } from "./lib/rpc";
import { type FileVersion, saveFailureMessage, saveTab } from "./lib/save";
import { restoreScroll } from "./lib/scroll";
import { closeTab, edited, fileName, type OpenedFile, type Project, Projects, projectKey, type Tab } from "./lib/tabs";
import { createPicker } from "./picker";
import { editorView } from "./view/editor";
import { STRIP_HEIGHT, strip } from "./view/strip";

const PANEL = "main";
const SAVE_COMMAND = "save";

/** What outlives a hot reload of the plugin. Texts stay in the host's editors, which are matched by their number. */
interface Saved {
  editors: number;
  projects: {
    server: string;
    directory: string;
    active: number;
    tabs: { file: OpenedFile; editor: number; y: number; view?: number }[];
  }[];
}

export default plugin.defineWindow((ctx) => {
  const Layout = ctx.GetService("Layout");
  const Server = ctx.GetService("Server");
  const Sessions = ctx.GetService("Sessions");
  const recent = ctx.GetService("Store").Value<Record<string, string[]>>("recent", {});
  const Toast = ctx.GetService("Toast");
  const changed = ctx.CreateSignal();
  const askToClose = createCloseDialog(ctx);
  const picker = createPicker(ctx);
  const projects = new Projects<Editor>();
  /** In the order they were created, which is how the host finds them again after a hot reload. */
  const editors: Editor[] = [];

  function createEditor(text: string): Editor {
    const editor = ctx.CreateEditor(text);
    editors.push(editor);
    return editor;
  }

  function watch(tab: Tab<Editor>): void {
    tab.editor.Changed.Connect((text) => {
      if (edited(tab, text)) changed.Fire();
    });
  }

  function projectOf(sessionId: string, directory: string): Project<Editor> {
    return projects.get(Sessions.Get(sessionId)?.serverId ?? "local", directory);
  }

  function updateRecent(project: Project<Editor>, update: (paths: string[]) => string[]): void {
    const key = projectKey(project.server, project.directory);
    const all = recent.Get();
    recent.Set({ ...all, [key]: update(all[key] ?? []) });
  }

  /** Opens a file in a tab. Returns what went wrong, if anything did. */
  async function openFile(project: Project<Editor>, path: string): Promise<string | undefined> {
    const { server, directory } = project;
    if (project.find(path) === undefined) {
      const result = await callServer<OpenedFile>(
        () => Server.RpcAsync(RPC_ID, "open", { path }, { server, directory }),
        (ms) => task.wait(ms / 1000),
      );
      if (!result.ok) {
        if (result.failure.type === "not_found") updateRecent(project, (paths) => removeRecent(paths, path));
        return openFailureMessage(path, result.failure);
      }
      path = result.value.path;
      const isNew = project.find(path) === undefined;
      const tab = project.open(result.value, createEditor);
      if (isNew) {
        tab.editor.SetSelectionUtf16(0, 0);
        watch(tab);
      }
    }
    const tab = project.find(path);
    if (tab !== undefined) activate(project, tab);
    updateRecent(project, (paths) => addRecent(paths, path));
    return undefined;
  }

  function activate(project: Project<Editor>, tab: Tab<Editor>): void {
    project.active = tab;
    tab.editor.Focus();
    changed.Fire();
  }

  /** Saves a tab and says so if that failed. Returns whether the file has the text now. */
  async function save(project: Project<Editor>, tab: Tab<Editor>): Promise<boolean> {
    const { server, directory } = project;
    const failure = await saveTab(
      project,
      tab,
      (editor) => editor.Text(),
      (input) =>
        callServer<FileVersion>(
          () => Server.RpcAsync(RPC_ID, "save", input, { server, directory }),
          (ms) => task.wait(ms / 1000),
        ),
    );
    changed.Fire();
    if (failure === undefined) return true;
    Toast.Show({
      title: `${fileName(tab.file.path)} is not saved`,
      description: saveFailureMessage(failure),
      variant: "error",
    });
    return false;
  }

  async function close(project: Project<Editor>, tab: Tab<Editor>): Promise<void> {
    const closed = await closeTab(
      project,
      tab,
      () => askToClose(fileName(tab.file.path)),
      () => save(project, tab),
    );
    // The host has no way to delete an editor, so at least its text goes.
    if (closed) tab.editor.SetText("");
    if (project.active !== undefined) activate(project, project.active);
    else changed.Fire();
  }

  function showPicker(project: Project<Editor>): void {
    picker.show({
      recent: () => recent.Get()[projectKey(project.server, project.directory)] ?? [],
      open: (path) => openFile(project, path),
    });
  }

  /** The host unmounts the panel when another panel or session is shown, and the scroll positions go with it. */
  function restore(project: Project<Editor>): void {
    for (const tab of project.tabs) restoreScroll(tab.scroll, tab.lines);
    changed.Fire();
  }

  ctx.AddPanel({
    id: PANEL,
    title: "Quick File Editor",
    description: "Edit project files in tabs",
    icon: "pencil-line",
    width: 640,
    onFocus: ({ sessionId, directory }) => restore(projectOf(sessionId, directory)),
    render: (view, { sessionId, directory, height }) => {
      const project = projectOf(sessionId, directory);
      const key = projectKey(project.server, project.directory);
      // Without the editors' versions the host would draw a field as it was, and give the keyboard back to it.
      const fields = project.tabs.map((tab) => tab.editor.Version()).join();
      return view.Memo("qfe", `${key}:${height}:${changed.Version()}:${fields}`, () =>
        ui.col({ w: "full", h: "full", fill: "bg-base" }, [
          strip(project, {
            activate: (tab) => activate(project, tab),
            close: (tab) => close(project, tab),
            add: () => showPicker(project),
            save: (tab) => {
              save(project, tab);
              tab.editor.Focus();
            },
          }),
          project.active === undefined
            ? ui.col({ w: "full", grow: 1, center: true, gap: 12 }, [
                ui.text("No open files", { size: 13, color: "text-weak" }),
                ui.button({ text: "Open file", size: "small", onPress: () => showPicker(project) }),
              ])
            : ui.box(
                { key: `qfe-views-${key}`, w: "full", grow: 1, minH: 0, clip: true },
                project.tabs.map((tab) =>
                  editorView(`${key}:${tab.file.path}`, tab, tab === project.active, height - STRIP_HEIGHT - 1),
                ),
              ),
        ]),
      );
    },
  });

  ctx.AddCommand({
    id: "open",
    title: "Open Quick File Editor",
    requiresSession: true,
    run: () => Layout.OpenPanel(PANEL),
  });

  ctx.AddCommand({
    id: SAVE_COMMAND,
    title: "Save file in Quick File Editor",
    bind: "mod+s",
    editable: true,
    requiresSession: true,
    // The palette takes the keyboard from the panel, and the shortcut is only for when the panel has it.
    hidden: true,
    enabled: () => Layout.PanelState(PANEL) === "visible",
    run: () => {
      const session = Sessions.Routed();
      if (!session || !Layout.RegionFocused()) return false;
      const project = projectOf(session.id, session.directory);
      if (project.active === undefined) return false;
      return save(project, project.active);
    },
  });

  Sessions.RoutedChanged.Connect((session) => {
    picker.close();
    // `null` on the home screen, whatever the type says.
    if (session) restore(projectOf(session.id, session.directory));
  });

  ctx.BindHotState<Saved>(
    () => ({
      editors: editors.length,
      projects: projects.all().map((project) => ({
        server: project.server,
        directory: project.directory,
        active: project.active === undefined ? -1 : project.tabs.indexOf(project.active),
        tabs: project.tabs.map(({ file, editor, scroll }) => ({
          file,
          editor: editors.indexOf(editor),
          y: scroll.y,
          view: scroll.view,
        })),
      })),
    }),
    (saved) => {
      while (editors.length < saved.editors) createEditor("");
      for (const { server, directory, active, tabs } of saved.projects) {
        const project = projects.get(server, directory);
        for (const { file, editor, y, view } of tabs) {
          const tab = project.open(file, () => editors[editor] ?? createEditor(file.text));
          tab.scroll = { y, view, jump: 0 };
          edited(tab, tab.editor.Text());
          watch(tab);
        }
        project.active = project.tabs[active];
        restore(project);
      }
    },
  );
});
