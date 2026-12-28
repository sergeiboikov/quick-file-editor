export const RPC_ID = "quick-file-editor";

/** The part of the host's answer this module reads. */
export interface Response {
  ok: boolean;
  status: number;
  // biome-ignore lint/suspicious/noExplicitAny: the host does not check the answer's type.
  json?: any;
  error?: string;
}

export interface Failure {
  /** An error the method declares, one of `rpc.*`, or `connection` when there was no proper answer. */
  type: string;
  message: string;
  // biome-ignore lint/suspicious/noExplicitAny: depends on the type.
  data?: any;
}

export type Result<T> = { ok: true; value: T } | { ok: false; failure: Failure };

const ATTEMPTS = 20;
export const RETRY_MS = 250;

/**
 * Calls the server half. OpenCode loads it for a folder at the first request for that folder and says `rpc.unavailable`
 * until it is ready, so that answer is worth waiting for.
 */
export async function callServer<T>(
  send: () => Promise<Response>,
  wait: (ms: number) => Promise<unknown>,
): Promise<Result<T>> {
  for (let attempt = 1; ; attempt++) {
    const response = await send();
    if (response.ok) return { ok: true, value: (response.json?.output ?? response.json) as T };
    const failure = toFailure(response);
    if (failure.type !== "rpc.unavailable" || attempt === ATTEMPTS) return { ok: false, failure };
    await wait(RETRY_MS);
  }
}

function toFailure({ json, error, status }: Response): Failure {
  if (typeof json?.type === "string") return { type: json.type, message: String(json.message ?? ""), data: json.data };
  return { type: "connection", message: error ?? `HTTP ${status}` };
}

/** What to tell the user when a file did not open. */
export function openFailureMessage(path: string, { type, message, data }: Failure): string {
  switch (type) {
    case "not_found":
      return `File not found: ${path}`;
    case "outside_root":
      return `Outside the project: ${path}`;
    case "not_text":
      return `Not a UTF-8 text file: ${path}`;
    case "too_large":
      return `Too large to edit (over ${Math.round(data?.limit / 1024)} KB): ${path}`;
    case "rpc.unavailable":
      return "The server part of Quick File Editor is not loaded";
    default:
      return data?.code === "EISDIR" ? `Not a file: ${path}` : `Could not open ${path}: ${message}`;
  }
}
