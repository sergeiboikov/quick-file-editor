export interface Choice {
  path: string;
  recent: boolean;
}

/** What to offer: files found for the query, or, before anything is typed, recent files and those in the root. */
export function choices(
  query: string,
  recent: readonly string[],
  root: readonly string[],
  found: readonly string[],
): Choice[] {
  if (query.trim() !== "") return found.map((path) => ({ path, recent: recent.includes(path) }));
  return [
    ...recent.map((path) => ({ path, recent: true })),
    ...root.filter((path) => !recent.includes(path)).map((path) => ({ path, recent: false })),
  ];
}

/** Moves the selection with the arrow keys. -1 is the text field: Enter there opens the typed path as it is. */
export function moveSelection(selected: number, key: string, count: number): number {
  if (key === "ArrowDown") return selected + 1 < count ? selected + 1 : selected;
  if (key === "ArrowUp") return Math.max(selected - 1, -1);
  return selected;
}
