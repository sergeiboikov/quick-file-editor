/** Expected failures of the server half. The keys are the error types declared in the RPC contract. */
export interface FailureData {
  outside_root: { path: string };
  not_found: { path: string };
  not_text: { path: string };
  too_large: { path: string; size: number; limit: number };
  conflict: { path: string; reason: "changed" | "deleted"; mtimeMs?: number; size?: number };
  io: { path: string; code: string };
}

export type FailureType = keyof FailureData;

export class Failure<T extends FailureType = FailureType> extends Error {
  override readonly name = "Failure";
  readonly type: T;
  readonly data: FailureData[T];

  constructor(type: T, message: string, data: FailureData[T]) {
    super(message);
    this.type = type;
    this.data = data;
  }
}

export function errorCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
}

/** Turns an error of `node:fs` into a declared failure. */
export function fromFsError(error: unknown, path: string): Failure {
  if (error instanceof Failure) return error;
  const code = errorCode(error) ?? "UNKNOWN";
  if (code === "ENOENT" || code === "ENOTDIR") return new Failure("not_found", `File not found: ${path}`, { path });
  return new Failure("io", error instanceof Error ? error.message : String(error), { path, code });
}
