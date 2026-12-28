import ui from "@opencode/ui";
import type { Choice } from "../lib/picker";

const WIDTH = 420;
const ROW_HEIGHT = 28;
const MAX_ROWS = 10;

export interface PickerState {
  editor: Editor;
  choices: Choice[];
  /** The chosen row, or -1 for the text field. */
  selected: number;
  error: string | undefined;
  /** Changes with `choices`. */
  version: number;
}

export interface PickerActions {
  /** Opens the typed path, or the chosen row. */
  submit: () => void;
  pick: (path: string) => void;
}

export function pickerView(state: PickerState, { submit, pick }: PickerActions): UiNode {
  const { editor, choices, selected, error, version } = state;
  const row = (index: number): UiNode => {
    const choice = choices[index];
    if (choice === undefined) return ui.box({ h: ROW_HEIGHT });
    return ui.row(
      {
        w: "full",
        h: ROW_HEIGHT,
        px: 8,
        gap: 8,
        align: "center",
        radius: 4,
        fill: index === selected ? "surface-selected" : undefined,
        hover: "surface-hover",
        label: choice.path,
        onPress: () => pick(choice.path),
      },
      [
        ui.icon(choice.recent ? "clock" : "file-document", { size: 14, color: "icon-weak" }),
        ui.text(choice.path, { size: 13, truncate: true, grow: 1, minW: 0 }),
      ],
    );
  };
  // The host places a popover, but leaves its size and frame to the plugin.
  return ui.col({ w: WIDTH, pad: 8, gap: 6, fill: "surface-1", radius: 10, shadow: "floating" }, [
    ui.field({
      key: "qfe-path",
      w: "full",
      editor,
      label: "Path from the project root",
      placeholder: "Path or part of a file name",
      icon: "magnifying-glass",
      invalid: error !== undefined,
      keys: ["ArrowUp", "ArrowDown"],
      onSubmit: submit,
    }),
    ...(error === undefined ? [] : [ui.text(error, { size: 12, color: "status-danger", wrap: true })]),
    ...(choices.length === 0
      ? []
      : [
          ui.virtualList({
            key: "qfe-choices",
            w: "full",
            h: Math.min(choices.length, MAX_ROWS) * ROW_HEIGHT,
            count: choices.length,
            estimatedRowHeight: ROW_HEIGHT,
            version: `${version}:${selected}`,
            scrollToIndex: Math.max(selected, 0),
            renderRow: row,
          }),
        ]),
  ]);
}
