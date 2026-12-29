import ui from "@opencode/ui";
import type { CloseAnswer } from "./lib/tabs";

const DIALOG = "close-changed";

/** Asks what to do with a changed file that is being closed. The host's own dialogs have room for two answers only. */
export function createCloseDialog(ctx: WindowContext): (name: string) => Promise<CloseAnswer> {
  const Dialog = ctx.GetService("Dialog");
  let settle: (answer: CloseAnswer) => void = () => {};

  function answer(value: CloseAnswer): void {
    settle(value);
    Dialog.Close();
  }

  ctx.AddDialog<{ name: string }>({
    id: DIALOG,
    title: "Unsaved changes",
    onDismiss: () => settle("cancel"),
    render: (_, { data }) =>
      ui.col({ w: "full", gap: 20, pad: 16 }, [
        ui.text(`Save changes to ${data?.name} before closing it?`, { size: 13, color: "text-base" }),
        ui.row({ w: "full", gap: 8, justify: "end" }, [
          ui.button({ text: "Close without saving", variant: "danger", onPress: () => answer("discard") }),
          ui.button({ text: "Cancel", variant: "neutral", onPress: () => answer("cancel") }),
          ui.button({ text: "Save and close", variant: "primary", autofocus: true, onPress: () => answer("save") }),
        ]),
      ]),
  });

  return (name) => {
    settle("cancel");
    return new Promise((resolve) => {
      settle = resolve;
      Dialog.Open(DIALOG, { name });
    });
  };
}
