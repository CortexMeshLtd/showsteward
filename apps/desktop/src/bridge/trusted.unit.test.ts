import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (event: unknown, ...args: unknown[]) => unknown;
const { handlers, listeners } = vi.hoisted(() => ({ handlers: new Map<string, Handler>(), listeners: new Map<string, Handler>() }));
// Unit test files share their workers: another may have loaded these modules with the real part, or its own stand-in.
vi.hoisted(() => vi.resetModules());
afterAll(() => vi.resetModules());
vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, run: Handler) => handlers.set(channel, run),
    on: (channel: string, run: Handler) => listeners.set(channel, run),
    removeHandler: (channel: string) => handlers.delete(channel),
    removeAllListeners: (channel: string) => listeners.delete(channel),
  },
}));
const { handle, handleFrom, handleState, listen, stopHandling } = await import("./trusted.js");

const APP = "showsteward://app/index.html";
/** A call from a page: its top frame, or `inner` for a frame inside it, or null for a frame that has gone. */
const from = (url: string, inner = false, gone = false) => {
  const mainFrame = { url };
  return { sender: { mainFrame }, senderFrame: gone ? null : inner ? { url } : mainFrame };
};
const STRANGERS = {
  "another site": from("https://example.com/"),
  "a frame inside the app's page": from(APP, true),
  "a frame that has gone": from(APP, false, true),
};

beforeEach(() => {
  handlers.clear();
  listeners.clear();
});

describe("who may use the bridge (DUP-07)", () => {
  it.each(Object.entries(STRANGERS))("refuses %s, whatever the kind of channel, and runs nothing", async (_who, event) => {
    const run = vi.fn(() => ({ ok: true as const, result: 1 }));
    handle("a", run);
    handleState("b", "nothing", run as never);
    listen("c", run);
    expect(await handlers.get("a")!(event)).toEqual({ ok: false, error: { code: "forbidden", message: "Only the app's own pages may use the bridge." } });
    expect(handlers.get("b")!(event)).toBe("nothing");
    listeners.get("c")!(event);
    expect(run).not.toHaveBeenCalled();
  });

  it("answers the app's own page, and an error goes back as an answer with its code", async () => {
    handle("a", (_event, n) => ({ ok: true, result: n }));
    handle("b", () => Promise.reject(Object.assign(new Error("It went wrong."), { code: "busy" })));
    handle("c", () => {
      throw new Error("Odd.");
    });
    expect(await handlers.get("a")!(from(APP), 4)).toEqual({ ok: true, result: 4 });
    expect(await handlers.get("b")!(from(APP))).toEqual({ ok: false, error: { code: "busy", message: "It went wrong." } });
    expect(await handlers.get("c")!(from(APP))).toEqual({ ok: false, error: { code: "internal", message: "Odd." } });
    stopHandling(["a", "b", "c"]);
    expect(handlers.size).toBe(0);
  });

  it("a page that isn't the app's own (a mod view window's) is let in by its own check only", async () => {
    handleFrom(
      "a",
      (event) => ((event as unknown as { who?: string }).who === "theirs" ? "their channel" : null),
      "Not yours.",
      (asking) => ({ ok: true, result: asking }),
    );
    expect(await handlers.get("a")!({ who: "theirs" })).toEqual({ ok: true, result: "their channel" });
    expect(await handlers.get("a")!(from(APP))).toEqual({ ok: false, error: { code: "forbidden", message: "Not yours." } });
  });

  it("no other file registers a handler of its own", () => {
    const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /\.[cm]?tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(200);
    const own = files.filter((f) => /\bipcMain\b|\bipc\.(handle|on)\(/.test(readFileSync(path.join(src, f), "utf8"))).map((f) => f.replaceAll("\\", "/"));
    expect(own).toEqual(["bridge/trusted.ts"]);
  });
});
