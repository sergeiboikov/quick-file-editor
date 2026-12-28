export const MAX_RECENT = 20;

/** Puts a path first, without a second copy of it. */
export function addRecent(paths: readonly string[], path: string): string[] {
  return [path, ...removeRecent(paths, path)].slice(0, MAX_RECENT);
}

export function removeRecent(paths: readonly string[], path: string): string[] {
  return paths.filter((other) => other !== path);
}
