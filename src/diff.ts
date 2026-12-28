export type HunkKind = "added" | "modified" | "deleted";

/**
 * One block of changed lines. Line numbers start at 1. A text that ends with `\n` has an empty last line, as in the
 * editor, so a missing newline at the end of the file is a difference like any other.
 */
export interface Hunk {
  kind: HunkKind;
  oldStart: number;
  /** The replaced lines, without line endings. Empty for `added`. */
  oldLines: string[];
  /** For `deleted`: the line that now stands where the removed ones were, one past the end after the last line. */
  newStart: number;
  /** 0 for `deleted`. */
  newCount: number;
}

/**
 * How many edits one search may try before it settles for the best split found so far. Keeps very different texts fast
 * at the price of a diff that is correct but not the shortest.
 */
const MAX_COST = 256;

export function diffLines(oldText: string, newText: string): Hunk[] {
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const { oldChanged, newChanged } = compare(oldLines, newLines);

  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length || j < newLines.length) {
    if (!oldChanged[i] && !newChanged[j]) {
      i++;
      j++;
      continue;
    }
    const oldStart = i;
    const newStart = j;
    while (oldChanged[i]) i++;
    while (newChanged[j]) j++;
    hunks.push({
      kind: i === oldStart ? "added" : j === newStart ? "deleted" : "modified",
      oldStart: oldStart + 1,
      oldLines: oldLines.slice(oldStart, i),
      newStart: newStart + 1,
      newCount: j - newStart,
    });
  }
  return hunks;
}

/** Lines without their endings, so CRLF and LF versions of a line are equal. */
export function splitLines(text: string): string[] {
  return text.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
}

/** Marks the lines of each side that have no counterpart on the other one. */
function compare(oldLines: string[], newLines: string[]): { oldChanged: Uint8Array; newChanged: Uint8Array } {
  // Numbers compare faster than strings.
  const ids = new Map<string, number>();
  const toId = (line: string): number => {
    const id = ids.get(line) ?? ids.size;
    ids.set(line, id);
    return id;
  };
  const oldIds = oldLines.map(toId);
  const newIds = newLines.map(toId);

  // A line found on one side only is a change for certain. Leaving such lines out makes the search shorter and exact
  // more often.
  const a = shared(oldIds, new Set(newIds));
  const b = shared(newIds, new Set(oldIds));
  const oldChanged = new Uint8Array(oldIds.length).fill(1);
  const newChanged = new Uint8Array(newIds.length).fill(1);
  matchSequences(a.ids, b.ids, (x, y) => {
    oldChanged[a.lines[x] as number] = 0;
    newChanged[b.lines[y] as number] = 0;
  });
  return { oldChanged, newChanged };
}

function shared(ids: number[], other: Set<number>): { ids: Int32Array; lines: Int32Array } {
  const lines = Int32Array.from(ids.keys()).filter((line) => other.has(ids[line] as number));
  return { ids: lines.map((line) => ids[line] as number), lines };
}

/**
 * Myers' comparison in linear space: finds a point in the middle of a shortest edit path, then does the same for
 * the parts before and after it. Calls `onMatch` for every pair of equal items on the path.
 */
function matchSequences(a: Int32Array, b: Int32Array, onMatch: (x: number, y: number) => void): void {
  // Diagonals x - y run from -(b.length + 1) to a.length + 1.
  const forward = new Int32Array(a.length + b.length + 3);
  const backward = new Int32Array(a.length + b.length + 3);
  const parts: [number, number, number, number][] = [[0, a.length, 0, b.length]];

  for (let part = parts.pop(); part !== undefined; part = parts.pop()) {
    let [aStart, aEnd, bStart, bEnd] = part;
    while (aStart < aEnd && bStart < bEnd && a[aStart] === b[bStart]) onMatch(aStart++, bStart++);
    while (aStart < aEnd && bStart < bEnd && a[aEnd - 1] === b[bEnd - 1]) onMatch(--aEnd, --bEnd);
    if (aStart === aEnd || bStart === bEnd) continue;
    const [x, y] = findSplit(a, b, aStart, aEnd, bStart, bEnd, forward, backward);
    parts.push([aStart, x, bStart, y], [x, aEnd, y, bEnd]);
  }
}

/**
 * Searches from both ends at once until the two paths meet. Expects both ranges to be non-empty and to differ in their
 * first and last items, which also guarantees that the returned point is not a corner of the range.
 */
function findSplit(
  a: Int32Array,
  b: Int32Array,
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
  forward: Int32Array,
  backward: Int32Array,
): [x: number, y: number] {
  const offset = b.length + 1;
  // The furthest x reached on diagonal k. Diagonals next to the searched range hold values that never win.
  const reachedForward = (k: number) => forward[k + offset] as number;
  const reachedBackward = (k: number) => backward[k + offset] as number;
  const minDiagonal = aStart - bEnd;
  const maxDiagonal = aEnd - bStart;
  const forwardStart = aStart - bStart;
  const backwardStart = aEnd - bEnd;
  const meetsForward = ((forwardStart - backwardStart) & 1) !== 0;
  let forwardMin = forwardStart;
  let forwardMax = forwardStart;
  let backwardMin = backwardStart;
  let backwardMax = backwardStart;
  forward[forwardStart + offset] = aStart;
  backward[backwardStart + offset] = aEnd;

  for (let cost = 1; ; cost++) {
    if (forwardMin > minDiagonal) forward[--forwardMin - 1 + offset] = -1;
    else forwardMin++;
    if (forwardMax < maxDiagonal) forward[++forwardMax + 1 + offset] = -1;
    else forwardMax--;
    for (let k = forwardMax; k >= forwardMin; k -= 2) {
      let x = Math.max(reachedForward(k - 1) + 1, reachedForward(k + 1));
      while (x < aEnd && x - k < bEnd && a[x] === b[x - k]) x++;
      forward[k + offset] = x;
      if (meetsForward && k >= backwardMin && k <= backwardMax && reachedBackward(k) <= x) return [x, x - k];
    }

    if (backwardMin > minDiagonal) backward[--backwardMin - 1 + offset] = 0x7fffffff;
    else backwardMin++;
    if (backwardMax < maxDiagonal) backward[++backwardMax + 1 + offset] = 0x7fffffff;
    else backwardMax--;
    for (let k = backwardMax; k >= backwardMin; k -= 2) {
      let x = Math.min(reachedBackward(k - 1), reachedBackward(k + 1) - 1);
      while (x > aStart && x - k > bStart && a[x - 1] === b[x - k - 1]) x--;
      backward[k + offset] = x;
      if (!meetsForward && k >= forwardMin && k <= forwardMax && x <= reachedForward(k)) return [x, x - k];
    }

    if (cost < MAX_COST) continue;
    // Too different: split where one of the searches got furthest.
    let bestForward: [number, number] = [aStart, bStart];
    for (let k = forwardMax; k >= forwardMin; k -= 2) {
      const x = Math.min(reachedForward(k), aEnd, bEnd + k);
      if (2 * x - k > bestForward[0] + bestForward[1]) bestForward = [x, x - k];
    }
    let bestBackward: [number, number] = [aEnd, bEnd];
    for (let k = backwardMax; k >= backwardMin; k -= 2) {
      const x = Math.max(reachedBackward(k), aStart, bStart + k);
      if (2 * x - k < bestBackward[0] + bestBackward[1]) bestBackward = [x, x - k];
    }
    const forwardGain = bestForward[0] + bestForward[1] - aStart - bStart;
    const backwardGain = aEnd + bEnd - bestBackward[0] - bestBackward[1];
    return forwardGain > backwardGain ? bestForward : bestBackward;
  }
}
