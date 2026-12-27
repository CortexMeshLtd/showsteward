/** The bridge's subscriptions over a page's reload, with Electron and the Core stood in for. */
import { EventEmitter } from "node:events";
import type { WebContents } from "electron";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import type { AppContract } from "@showsteward/protocol";
import type { IpcClient } from "@showsteward/core/ipc-client";
import { BRIDGE_CHANNELS } from "./api.js";
import type { FileGrants } from "./file-grants.js";
import { startBridgeHost, startExtraWindowsHost } from "./host.js";

const heard = vi.hoisted(() => new Map<string, (event: unknown, ...args: unknown[]) => void>());
const handled = vi.hoisted(() => new Map<string, (event: unknown, ...args: unknown[]) => unknown>());
// Unit test files share their workers: another may have loaded these modules with the real part, or its own stand-in.
vi.hoisted(() => vi.resetModules());
afterAll(() => vi.resetModules());
vi.mock("electron", () => ({
  ipcMain: {
    on: (channel: string, run: (event: unknown, ...args: unknown[]) => void) => heard.set(channel, run),
    handle: (channel: string, run: (event: unknown, ...args: unknown[]) => unknown) => void handled.set(channel, run),
    removeHandler: () => undefined,
    removeAllListeners: () => undefined,
  },
  app: {},
  BrowserWindow: {},
  dialog: {},
  shell: {},
}));
vi.mock("./allow-list.js", async (original) => ({ ...(await original<object>()), isTrustedPageUrl: () => true }));

/** The Core's side: a topic's state goes to each new follower, and only then. */
let following: Set<(payload: unknown, isState: boolean) => void>;
let sent: unknown[];
let contents: WebContents;

beforeEach(() => {
  heard.clear();
  following = new Set();
  sent = [];
  const frame = { url: "app" };
  contents = Object.assign(new EventEmitter(), {
    mainFrame: frame,
    isDestroyed: () => false,
    send: (channel: string, topic: string, payload: unknown) => channel === BRIDGE_CHANNELS.event && sent.push([topic, payload]),
  }) as unknown as WebContents;
  const client = {
    state: "connected",
    onStateChange: () => () => undefined,
    subscribe: (_topic: string, listener: (payload: unknown, isState: boolean) => void) => {
      following.add(listener);
      listener("the state", true);
      return () => following.delete(listener);
    },
  };
  startBridgeHost(client as unknown as IpcClient<AppContract>, {} as FileGrants);
});

const say = (channel: string, topic: string): void => heard.get(channel)?.({ sender: contents, senderFrame: contents.mainFrame }, topic);
const reloadBegins = (): boolean => contents.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });

it("sends a reloaded page the state of a topic the page before it asked for while the reload was under way", () => {
  say(BRIDGE_CHANNELS.subscribe, "obs.state");
  reloadBegins();
  expect(following.size).toBe(0);
  // The old page still runs until the new one is in place: setup finishing puts Home's panels on it, which ask for theirs.
  say(BRIDGE_CHANNELS.subscribe, "backups.afterRestore");
  sent = [];
  // The new page.
  say(BRIDGE_CHANNELS.subscribe, "backups.afterRestore");
  expect(sent).toEqual([["backups.afterRestore", "the state"]]);
  expect(following.size).toBe(1);
  say(BRIDGE_CHANNELS.unsubscribe, "backups.afterRestore");
  expect(following.size).toBe(0);
});

it("only the dashboard opens the extra windows or hears which are open, and only by an id a window can have (D-60)", async () => {
  const open = vi.fn((id: string, _editing: boolean) => Promise.resolve(id === "window01"));
  let dashboard = true;
  startExtraWindowsHost({ asks: () => dashboard, open, openNow: () => ["window01"] });
  const ask = (channel: string, ...args: unknown[]): unknown => handled.get(channel)!({ sender: contents, senderFrame: contents.mainFrame }, ...args);
  expect(await ask(BRIDGE_CHANNELS.windowsOpenExtra, "window01", true)).toMatchObject({ ok: true });
  expect(open).toHaveBeenLastCalledWith("window01", true);
  expect(await ask(BRIDGE_CHANNELS.windowsOpenExtra, "window99")).toMatchObject({ ok: false, error: { code: "not_found" } });
  expect(open).toHaveBeenCalledTimes(2);
  for (const args of [["../studio.html"], [7], ["window01", "yes"]])
    expect(await ask(BRIDGE_CHANNELS.windowsOpenExtra, ...args)).toMatchObject({ ok: false, error: { code: "bad_request" } });
  expect(await ask(BRIDGE_CHANNELS.windowsExtras)).toEqual(["window01"]);
  dashboard = false;
  expect(await ask(BRIDGE_CHANNELS.windowsOpenExtra, "window01")).toMatchObject({ ok: false, error: { code: "forbidden" } });
  expect(await ask(BRIDGE_CHANNELS.windowsExtras)).toEqual([]);
  expect(open).toHaveBeenCalledTimes(2);
});
