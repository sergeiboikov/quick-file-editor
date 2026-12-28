import { describe, expect, it, vi } from "vitest";
import { callServer, openFailureMessage, type Response } from "../../gui/lib/rpc";

const failed = (type: string, data?: unknown): Response => ({
  ok: false,
  status: 400,
  json: { _tag: "RpcError", type, message: "Message", data },
});
const wait = async () => {};

describe("callServer", () => {
  it("waits for the server half to load", async () => {
    const send = vi.fn<() => Promise<Response>>();
    send.mockResolvedValueOnce(failed("rpc.unavailable")).mockResolvedValue({ ok: true, status: 200, json: { a: 1 } });
    await expect(callServer(send, wait)).resolves.toEqual({ ok: true, value: { a: 1 } });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("gives up after a while", async () => {
    const send = vi.fn(async () => failed("rpc.unavailable"));
    await expect(callServer(send, wait)).resolves.toMatchObject({ failure: { type: "rpc.unavailable" } });
    expect(send).toHaveBeenCalledTimes(20);
  });

  it("does not repeat a call the server refused", async () => {
    const send = vi.fn(async () => failed("not_found", { path: "a" }));
    const failure = { type: "not_found", message: "Message", data: { path: "a" } };
    await expect(callServer(send, wait)).resolves.toEqual({ ok: false, failure });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("reports a lost connection", async () => {
    const send = async () => ({ ok: false, status: 0, error: "refused" });
    await expect(callServer(send, wait)).resolves.toMatchObject({
      failure: { type: "connection", message: "refused" },
    });
  });
});

it.each([
  ["not_found", undefined, "File not found: a.txt"],
  ["outside_root", undefined, "Outside the project: a.txt"],
  ["not_text", undefined, "Not a UTF-8 text file: a.txt"],
  ["too_large", { limit: 1048576 }, "Too large to edit (over 1024 KB): a.txt"],
  ["io", { code: "EISDIR" }, "Not a file: a.txt"],
  ["io", { code: "EACCES" }, "Could not open a.txt: Message"],
  ["rpc.unavailable", undefined, "The server part of Quick File Editor is not loaded"],
])("explains %s with %o", (type, data, expected) => {
  expect(openFailureMessage("a.txt", { type, message: "Message", data })).toBe(expected);
});
