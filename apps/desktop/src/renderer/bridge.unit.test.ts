import { describe, expect, it } from "vitest";
import type { ShowStewardBridge } from "../bridge/api.js";
import { pageBridge } from "./bridge.js";

describe("pageBridge", () => {
  it("passes on everything a page asks with: which looks go in a theme's page, its copy and its picture, and that a new window opens to be edited", async () => {
    const said: unknown[][] = [];
    const say =
      (name: string) =>
      (...given: unknown[]) => {
        said.push([name, ...given]);
        return Promise.resolve(null);
      };
    const part = (...names: string[]) => Object.fromEntries(names.map((name) => [name, say(name)]));
    const bridge = pageBridge({
      themes: part("exportFile", "saveCopy", "pagePicture"),
      looks: part("exportFile"),
      windows: part("openExtra"),
    } as unknown as ShowStewardBridge);
    await bridge.themes.exportFile("own-a", { kind: "page", looks: ["look-1"] });
    await bridge.themes.saveCopy("own-a", "file", ["look-1"]);
    await bridge.themes.pagePicture("own-a", ["look-1"]);
    await bridge.looks.exportFile("look-1");
    await bridge.windows.openExtra("window01", true);
    expect(said).toEqual([
      ["exportFile", "own-a", { kind: "page", looks: ["look-1"] }],
      ["saveCopy", "own-a", "file", ["look-1"]],
      ["pagePicture", "own-a", ["look-1"]],
      ["exportFile", "look-1"],
      ["openExtra", "window01", true],
    ]);
  });

  it("gives the page an Error with the bridge's code, as the preload's plain failure object cannot cross as an Error", async () => {
    const failure = { name: "BridgeError", message: "ShowSteward only adds files you choose.", code: "forbidden" };
    // As the preload rejects (preload.cts failure()): a plain object, which the context bridge copies whole.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const fail = (): Promise<never> => Promise.reject(failure);
    const exposed = {
      request: (method: string) => (method === "app.ping" ? Promise.resolve({ time: 1 }) : fail()),
      updates: { run: () => Promise.reject(new TypeError("as it was")) },
      windows: { open: () => Promise.resolve(), setCompact: fail },
      files: { pick: fail, dropped: () => Promise.resolve([]) },
      packages: { open: fail, save: fail, showFolder: () => Promise.resolve(), given: fail, openPack: fail, savePack: fail },
      themes: { exportFile: fail, saveCopy: fail, makePage: fail, openPage: fail, showFile: () => Promise.resolve(), pagePicture: fail },
      music: {
        addFolder: fail,
        chooseFolder: fail,
        addFolderAt: fail,
        findFolder: fail,
        findFile: fail,
        useSuggestion: fail,
        importPlaylist: fail,
        exportPlaylist: fail,
        openFolder: fail,
      },
    } as unknown as ShowStewardBridge;
    const bridge = pageBridge(exposed);

    await expect(bridge.request("app.ping", {})).resolves.toEqual({ time: 1 });
    for (const call of [
      () => bridge.request("assets.importStart", { path: "x" }),
      () => bridge.files.pick("media"),
      () => bridge.packages.open(),
      () => bridge.packages.openPack(),
      () => bridge.music.addFolder(),
      () => bridge.windows.setCompact(true),
    ]) {
      const err = await call().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).toMatchObject({ message: failure.message, code: "forbidden" });
    }
    // A real Error passes through untouched.
    await expect(bridge.updates.run("check")).rejects.toBeInstanceOf(TypeError);
  });
});
