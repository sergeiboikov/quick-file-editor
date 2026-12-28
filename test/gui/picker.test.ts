import { describe, expect, it } from "vitest";
import { choices, moveSelection } from "../../gui/lib/picker";
import { addRecent, MAX_RECENT, removeRecent } from "../../gui/lib/recent";

describe("recent files", () => {
  it("puts the last opened file first, once", () => {
    expect(["a", "b", "a"].reduce<string[]>(addRecent, [])).toEqual(["a", "b"]);
  });

  it("keeps 20 files", () => {
    const names = Array.from({ length: 25 }, (_, i) => `${i}`);
    const recent = names.reduce<string[]>(addRecent, []);
    expect(recent).toEqual(names.toReversed().slice(0, MAX_RECENT));
    expect(recent).toHaveLength(20);
  });

  it("drops a deleted file", () => {
    expect(removeRecent(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("choices", () => {
  it("offers recent files, then the root, before anything is typed", () => {
    expect(choices(" ", ["src/a.ts", "README.md"], ["LICENSE", "README.md"], ["old.ts"])).toEqual([
      { path: "src/a.ts", recent: true },
      { path: "README.md", recent: true },
      { path: "LICENSE", recent: false },
    ]);
  });

  it("offers only found files for a query", () => {
    expect(choices("a", ["a.ts"], ["LICENSE"], ["a.ts", "b/a.ts"])).toEqual([
      { path: "a.ts", recent: true },
      { path: "b/a.ts", recent: false },
    ]);
  });
});

it("moves the selection between the field and the last row", () => {
  const keys = ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "ArrowUp", "ArrowUp", "Tab"];
  let selected = -1;
  expect(keys.map((key) => (selected = moveSelection(selected, key, 2)))).toEqual([0, 1, 1, 0, -1, -1, -1]);
  expect(moveSelection(-1, "ArrowDown", 0)).toBe(-1);
});
