import ui from "@opencode/ui";
import { fileName, type Project, type Tab } from "../lib/tabs";

export const STRIP_HEIGHT = 36;
/** The button that opens the file picker, which is anchored to it. */
export const ADD_KEY = "qfe-add";

export interface StripActions {
  activate: (tab: Tab<Editor>) => void;
  close: (tab: Tab<Editor>) => void;
  add: () => void;
  save: (tab: Tab<Editor>) => void;
}

/** The row of tabs. `ui.tabs` has no close button, so it is built from rows. */
export function strip(project: Project<Editor>, actions: StripActions): UiNode {
  const { active } = project;
  return ui.row({ w: "full", h: STRIP_HEIGHT, px: 6, gap: 4, align: "center", shrink: false }, [
    ui.box({ key: "qfe-tabs", grow: 1, minW: 0, scrollX: true }, [
      ui.row(
        { gap: 2, align: "center" },
        project.tabs.map((tab) => tabButton(tab, tab === active, actions)),
      ),
    ]),
    ui.iconButton({ key: ADD_KEY, icon: "plus-small", size: "small", label: "Open file", onPress: actions.add }),
    ...(active === undefined
      ? []
      : [
          ui.button({
            key: "qfe-save",
            text: "Save",
            size: "small",
            disabled: !active.dirty,
            onPress: () => actions.save(active),
          }),
        ]),
  ]);
}

function tabButton(tab: Tab<Editor>, active: boolean, { activate, close }: StripActions): UiNode {
  const { path } = tab.file;
  const name = fileName(path);
  return ui.row(
    {
      key: `qfe-tab-${path}`,
      role: "tab",
      label: tab.dirty ? `${name}, unsaved` : name,
      help: path,
      selected: active,
      h: 26,
      pl: 10,
      pr: 4,
      gap: 6,
      align: "center",
      shrink: false,
      radius: 6,
      fill: active ? "surface-selected" : undefined,
      hover: "surface-hover",
      onPress: () => activate(tab),
      onMiddlePress: () => close(tab),
    },
    [
      ui.text(name, { size: 13, noWrap: true, color: active ? "text-strong" : "text-weak" }),
      ...(tab.dirty ? [ui.text("●", { size: 10, color: "text-base" })] : []),
      ui.iconButton({ icon: "close-small", size: "small", label: `Close ${name}`, onPress: () => close(tab) }),
    ],
  );
}
