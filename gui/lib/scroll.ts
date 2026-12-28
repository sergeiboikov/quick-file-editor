/** The height of a line in `ui.field` with `lineNumbers`. */
export const LINE_HEIGHT = 20;
/** The field's border and padding above the first line, and the same below the last one. */
export const FIELD_INSET = 9;

/** Where a tab is scrolled to. The host forgets it when the panel is unmounted and has no way to set it. */
export interface Scroll {
  y: number;
  /** The height of the visible part. Unknown until the first scroll. */
  view?: number;
  /** The line to scroll into view, from 0, and the number of this request: the host ignores a repeated line. */
  line?: number;
  jump: number;
}

export function countLines(text: string): number {
  let lines = 1;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) lines++;
  return lines;
}

/** The field is as tall as its text, and fills the panel when the text is short. */
export function fieldHeight(lines: number, available: number): number {
  return Math.max(lines * LINE_HEIGHT + 2 * FIELD_INSET, available);
}

/** Asks for the last position after the panel was unmounted: from the top, bringing the last visible line into view. */
export function restoreScroll(scroll: Scroll, lines: number): void {
  scroll.jump++;
  scroll.line = undefined;
  if (scroll.y <= 0 || scroll.view === undefined) return;
  const last = Math.round((scroll.y + scroll.view - FIELD_INSET) / LINE_HEIGHT) - 1;
  scroll.line = Math.min(Math.max(last, 0), lines - 1);
}
