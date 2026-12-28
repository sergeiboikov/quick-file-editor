import { describe, expect, it } from "vitest";
import { diffLines, type Hunk, splitLines } from "./diff.js";

/** Rebuilds both texts from the hunks and the lines they leave out, and checks that nothing equal was paired wrongly. */
function expectConsistent(oldText: string, newText: string): Hunk[] {
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const hunks = diffLines(oldText, newText);
  const applied: string[] = [];
  let next = 0;
  for (const hunk of hunks) {
    applied.push(...oldLines.slice(next, hunk.oldStart - 1));
    expect(applied).toHaveLength(hunk.newStart - 1);
    expect(hunk.oldLines).toEqual(oldLines.slice(hunk.oldStart - 1, hunk.oldStart - 1 + hunk.oldLines.length));
    expect(hunk.kind).toBe(hunk.oldLines.length === 0 ? "added" : hunk.newCount === 0 ? "deleted" : "modified");
    applied.push(...newLines.slice(hunk.newStart - 1, hunk.newStart - 1 + hunk.newCount));
    next = hunk.oldStart - 1 + hunk.oldLines.length;
  }
  applied.push(...oldLines.slice(next));
  expect(applied).toEqual(newLines);
  return hunks;
}

const changedLines = (hunks: Hunk[]) => hunks.reduce((sum, hunk) => sum + hunk.oldLines.length + hunk.newCount, 0);

/** Length of the shortest edit script, by the textbook quadratic algorithm. */
function shortestEdit(a: string[], b: string[]): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (const [i, line] of a.entries()) {
    const next = [i + 1];
    for (const [j, other] of b.entries()) {
      const skip = Math.min(row[j + 1] as number, next[j] as number) + 1;
      next.push(line === other ? (row[j] as number) : skip);
    }
    row = next;
  }
  return row[b.length] as number;
}

function random(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return (state >> 8) % limit;
  };
}

describe("diffLines", () => {
  it.each<[string, string, string, Hunk[]]>([
    ["equal texts", "a\nb\n", "a\nb\n", []],
    ["added lines", "a\nd\n", "a\nb\nc\nd\n", [hunk("added", 2, [], 2, 2)]],
    ["a modified line", "a\nb\nc\n", "a\nB\nc\n", [hunk("modified", 2, ["b"], 2, 1)]],
    ["deleted lines", "a\nb\nc\nd\n", "a\nd\n", [hunk("deleted", 2, ["b", "c"], 2, 0)]],
    ["a deleted first line", "a\nb\n", "b\n", [hunk("deleted", 1, ["a"], 1, 0)]],
    ["a deleted last line without a newline", "a\nb", "a", [hunk("deleted", 2, ["b"], 2, 0)]],
    ["a removed newline at the end", "a\n", "a", [hunk("deleted", 2, [""], 2, 0)]],
    ["an added newline at the end", "a", "a\n", [hunk("added", 2, [], 2, 1)]],
    ["a text typed into an empty file", "", "a", [hunk("modified", 1, [""], 1, 1)]],
    ["only different line endings", "a\r\nb\r\n", "a\nb\n", []],
    [
      "two separate changes",
      "a\nb\nc\nd\ne\n",
      "A\nb\nc\nd\ne\nf\n",
      [hunk("modified", 1, ["a"], 1, 1), hunk("added", 6, [], 6, 1)],
    ],
  ])("finds %s", (_name, oldText, newText, expected) => {
    expect(diffLines(oldText, newText)).toEqual(expected);
  });

  it("gives the shortest diff for small random texts", () => {
    const next = random(1);
    for (let round = 0; round < 1500; round++) {
      const text = () => Array.from({ length: next(14) }, () => "abcde"[next(5)]).join("\n");
      const [oldText, newText] = [text(), text()];
      const hunks = expectConsistent(oldText, newText);
      expect(changedLines(hunks)).toBe(shortestEdit(splitLines(oldText), splitLines(newText)));
    }
  });

  it("stays correct when the texts are too different for an exact search", () => {
    const next = random(2);
    for (const variety of [2, 40, 3000]) {
      const text = () => Array.from({ length: 3000 }, () => `line ${next(variety)}`).join("\n");
      expectConsistent(text(), text());
    }
  });

  it("compares files of 5000 lines quickly, also when all lines moved", () => {
    const lines = Array.from({ length: 5000 }, (_, i) => `const value${i} = ${i};`);
    const edited = lines.map((line, i) => (i % 50 === 0 ? `${line} // edited` : line));
    const start = performance.now();
    expect(diffLines(lines.join("\n"), edited.join("\n"))).toHaveLength(100);
    diffLines(lines.join("\n"), lines.toReversed().join("\n"));
    expect(performance.now() - start).toBeLessThan(200);
  });
});

function hunk(kind: Hunk["kind"], oldStart: number, oldLines: string[], newStart: number, newCount: number): Hunk {
  return { kind, oldStart, oldLines, newStart, newCount };
}
