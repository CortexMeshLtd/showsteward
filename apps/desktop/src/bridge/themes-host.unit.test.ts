/** Which files a page can have opened, or made into a theme page, with Electron and the Core stood in for. */
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContract } from "@showsteward/protocol";
import type { IpcClient } from "@showsteward/core/ipc-client";
import { createFileGrants } from "./file-grants.js";
import { startThemesHost } from "./themes-host.js";
import { THEME_CHANNELS } from "./themes-api.js";

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
const { handled, opened, shown } = vi.hoisted(() => ({ handled: new Map<string, Handler>(), opened: [] as string[], shown: [] as string[] }));
// Unit test files share their workers: another may have loaded these modules with the real part, or its own stand-in.
vi.hoisted(() => vi.resetModules());
afterAll(() => vi.resetModules());
vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, run: Handler) => void handled.set(channel, run),
    removeHandler: (channel: string) => handled.delete(channel),
    removeAllListeners: () => undefined,
  },
  app: { getPath: (name: string) => name },
  BrowserWindow: {},
  dialog: {},
  shell: {
    openPath: (file: string) => {
      opened.push(file);
      return Promise.resolve("");
    },
    showItemInFolder: (file: string) => shown.push(file),
  },
}));
// Nothing goes on the disk.
vi.mock("node:fs/promises", async (original) => ({ ...(await original<object>()), mkdir: () => Promise.resolve(undefined) }));
vi.mock("./theme-files.js", async (original) => ({ ...(await original<object>()), exists: () => Promise.resolve(true) }));

const EXPORTS = path.resolve("/exports");
const at = (name: string): string => path.join(EXPORTS, name);
const mainFrame = { url: "showsteward://app/studio.html" };
/** Two windows of ShowSteward's own. */
const studio = { mainFrame };
const dashboard = { mainFrame };
const ask = (channel: string, by: object, ...args: unknown[]): Promise<unknown> => handled.get(channel)!({ sender: by, senderFrame: mainFrame }, ...args);

const grants = createFileGrants();
let asked: { method: string; params: unknown }[];
beforeEach(() => {
  asked = [];
  opened.length = 0;
  shown.length = 0;
  handled.clear();
  const client = {
    request: (method: string, params: unknown) => {
      asked.push({ method, params });
      const themes = [{ id: "own-cosy", name: "Creeper Cosy" }];
      return Promise.resolve(method === "overlayThemes.list" ? { themes } : { saved: true, bytes: 1, picture: null, font: null, lines: [], looks: [] });
    },
  } as unknown as IpcClient<AppContract>;
  startThemesHost(client, grants, { exportsFolder: EXPORTS });
});
const page = (more: object = {}) => ({ name: "Mine", from: { kind: "scratch" }, picture: null, font: null, ...more });
const madeBy = async (channel: string, ...args: unknown[]): Promise<string> => {
  const answer = (await ask(channel, studio, ...args)) as { ok: true; result: { file: string } };
  expect(answer.ok).toBe(true);
  return answer.result.file;
};
const NOT_CHOSEN = { ok: false, error: { code: "forbidden", message: "ShowSteward only reads files you choose on this window. Choose the file again." } };
const NOT_MADE = { ok: false, error: { code: "forbidden", message: "ShowSteward only opens theme pages it made itself." } };

describe("making a theme page (9e/import-theme-page)", () => {
  it.each(["picture", "font"])("takes a %s only when it was chosen in this very window", async (part) => {
    const file = path.resolve(`/private/${part}`);
    expect(await ask(THEME_CHANNELS.makePage, studio, page({ [part]: file }))).toEqual(NOT_CHOSEN);
    grants.grant(dashboard, [file]);
    expect(await ask(THEME_CHANNELS.makePage, studio, page({ [part]: file }))).toEqual(NOT_CHOSEN);
    expect(asked).toEqual([]);

    grants.grant(studio, [file]);
    await madeBy(THEME_CHANNELS.makePage, page({ [part]: file }));
    expect(asked).toEqual([{ method: "overlayThemes.makePage", params: { ...page({ [part]: file }), path: at("mine.showsteward.html") } }]);
  });

  it("goes in the exports folder, wherever the page says", async () => {
    await madeBy(THEME_CHANNELS.makePage, page({ path: path.resolve("/private/notes.html") }));
    expect(asked[0]!.params).toMatchObject({ path: at("mine.showsteward.html") });
  });
});

describe("opening one in the browser", () => {
  it("opens a page ShowSteward made, by its handle", async () => {
    const made = await madeBy(THEME_CHANNELS.makePage, page());
    expect(await ask(THEME_CHANNELS.openPage, studio, made)).toEqual({ ok: true, result: null });
    const exported = await madeBy(THEME_CHANNELS.exportFile, "own-cosy", { kind: "page" });
    await ask(THEME_CHANNELS.openPage, studio, exported);
    expect(opened).toEqual([at("mine.showsteward.html"), at("creeper-cosy.showsteward.html")]);
  });

  it("opens nothing else a page names", async () => {
    await madeBy(THEME_CHANNELS.makePage, page());
    const themeFile = await madeBy(THEME_CHANNELS.exportFile, "own-cosy", { kind: "file" });
    const chosen = path.resolve("/private/chosen.html");
    grants.grant(studio, [chosen]);
    // A program by its path, the made page by its path, a file it was given, what it made that is no page, and no words at all.
    for (const named of [path.resolve("/private/setup.exe"), at("mine.showsteward.html"), chosen, themeFile, "", null, { file: themeFile }, ["mine"]])
      expect(await ask(THEME_CHANNELS.openPage, studio, named)).toEqual(NOT_MADE);
    expect(opened).toEqual([]);
  });

  it("a path to show in its folder is taken for a file that has gone", async () => {
    await madeBy(THEME_CHANNELS.makePage, page());
    await ask(THEME_CHANNELS.showFile, studio, path.resolve("/private/setup.exe"));
    expect({ shown, opened }).toEqual({ shown: [], opened: [EXPORTS] });
  });
});
