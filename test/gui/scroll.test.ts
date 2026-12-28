import { describe, expect, it } from "vitest";
import { countLines, FIELD_INSET, fieldHeight, LINE_HEIGHT, restoreScroll, type Scroll } from "../../gui/lib/scroll";

it("counts the empty line after a final newline, as the field shows it", () => {
  expect(["", "a", "a\n", "a\nb"].map(countLines)).toEqual([1, 1, 2, 2]);
});

it("makes the field as tall as the text, but not shorter than the panel", () => {
  expect(fieldHeight(100, 500)).toBe(2018);
  expect(fieldHeight(3, 500)).toBe(500);
});

describe("restoreScroll", () => {
  /** Where the host ends up: it scrolls from the top just enough to show the whole line. */
  const position = ({ line, view = 0 }: Scroll) =>
    line === undefined ? 0 : Math.max(FIELD_INSET + (line + 1) * LINE_HEIGHT - view, 0);

  it("comes back to within one line", () => {
    for (let y = 0; y <= 100 * LINE_HEIGHT + 2 * FIELD_INSET - 333; y++) {
      const scroll: Scroll = { y, view: 333, jump: 0 };
      restoreScroll(scroll, 100);
      expect(Math.abs(position(scroll) - y)).toBeLessThanOrEqual(LINE_HEIGHT);
    }
  });

  it("asks for a new jump each time and forgets the old line at the top", () => {
    const scroll: Scroll = { y: 400, view: 300, jump: 0 };
    restoreScroll(scroll, 100);
    scroll.y = 0;
    restoreScroll(scroll, 100);
    expect(scroll).toEqual({ y: 0, view: 300, line: undefined, jump: 2 });
  });

  it("stays inside a text that became shorter", () => {
    const scroll: Scroll = { y: 4000, view: 300, jump: 0 };
    restoreScroll(scroll, 5);
    expect(scroll.line).toBe(4);
  });
});
