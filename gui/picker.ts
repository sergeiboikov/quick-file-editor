import { type Choice, choices, moveSelection } from "./lib/picker";
import { type PickerState, pickerView } from "./view/picker";
import { ADD_KEY } from "./view/strip";

const POPOVER = "open-file";
const SEARCH_DELAY_MS = 80;
const MAX_FOUND = 50;

export interface PickerOptions {
  recent: () => string[];
  /** Opens a file and returns what went wrong, if anything did. */
  open: (path: string) => Promise<string | undefined>;
}

/** The popover behind the + button: a path field with recent files, the project root and a search. */
export function createPicker(ctx: WindowContext) {
  const Popover = ctx.GetService("Popover");
  const Workspace = ctx.GetService("Workspace");
  const changed = ctx.CreateSignal();
  const state: PickerState = { editor: ctx.CreateEditor(), choices: [], selected: -1, error: undefined, version: 0 };
  let options: PickerOptions = { recent: () => [], open: async () => undefined };
  let root: string[] = [];
  let found: string[] = [];
  /** Counts what the user does, so that a late answer to an earlier step is dropped. */
  let step = 0;

  function show(list: Choice[]): void {
    state.choices = list;
    state.selected = -1;
    state.version++;
    changed.Fire();
  }

  function refresh(): void {
    show(choices(state.editor.Text(), options.recent(), root, found));
  }

  async function search(query: string): Promise<void> {
    const mine = ++step;
    state.error = undefined;
    if (query.trim() === "") return refresh();
    await task.wait(SEARCH_DELAY_MS / 1000);
    if (mine !== step) return;
    const paths = await Workspace.SearchFilesAsync(query.trim(), { limit: MAX_FOUND });
    if (mine !== step) return;
    found = paths;
    refresh();
  }

  async function open(path: string): Promise<void> {
    if (path === "") return;
    const mine = ++step;
    const error = await options.open(path);
    if (mine !== step) return;
    if (error === undefined) return Popover.Close();
    refresh();
    state.error = error;
    changed.Fire();
  }

  state.editor.Changed.Connect(search);
  state.editor.KeyPressed.Connect((key) => {
    state.selected = moveSelection(state.selected, key, state.choices.length);
    changed.Fire();
  });

  ctx.AddPopover({
    id: POPOVER,
    title: "Open file",
    render: () => {
      changed.Version();
      return pickerView(state, {
        submit: () => open(state.choices[state.selected]?.path ?? state.editor.Text().trim()),
        pick: open,
      });
    },
  });

  return {
    async show(next: PickerOptions): Promise<void> {
      options = next;
      root = [];
      found = [];
      state.error = undefined;
      state.editor.SetText("");
      step++;
      refresh();
      Popover.Open({ id: POPOVER, anchorKey: ADD_KEY, align: "end" });
      const entries = await Workspace.ListDirAsync();
      if (options !== next) return;
      root = entries.filter((entry) => !entry.isDir).map((entry) => entry.path);
      if (state.editor.Text().trim() === "") refresh();
    },
    close: () => Popover.Close(),
  };
}
