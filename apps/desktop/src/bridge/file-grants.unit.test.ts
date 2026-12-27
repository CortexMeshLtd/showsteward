import path from "node:path";
import { describe, expect, it } from "vitest";
import { cleanPaths, createFileGrants, filePickDialog, filePickFilters, importRefusal, isFilePickKind, MAX_FILES_AT_ONCE } from "./file-grants.js";

const abs = (name: string): string => path.resolve("/media", name);

describe("file grants", () => {
  it("lets a window add only the files it was given, and forgets them when its page goes", () => {
    const grants = createFileGrants();
    const studio = {};
    const dashboard = {};
    expect(grants.grant(studio, [abs("logo.png"), abs("airhorn.wav")])).toEqual([
      { path: abs("logo.png"), name: "logo.png" },
      { path: abs("airhorn.wav"), name: "airhorn.wav" },
    ]);
    // Both ways of adding a file (the job queue too), S-O09's theme files, S-O38's widget files and S-O83's games, take only those paths.
    for (const method of [
      "assets.import",
      "assets.importStart",
      "overlayThemes.inspect",
      "overlayThemes.import",
      "widgetLooks.inspectFile",
      "widgetLooks.importFile",
      "gameLayouts.inspect",
      "gameLayouts.import",
    ]) {
      expect(importRefusal(grants, studio, method, { path: abs("logo.png") })).toBeNull();
      // Another path, another window, or no path at all is refused; other methods pass.
      for (const [owner, params] of [
        [studio, { path: abs("secrets.txt") }],
        [dashboard, { path: abs("logo.png") }],
        [studio, {}],
        [studio, null],
      ] as const) {
        expect(importRefusal(grants, owner, method, params)?.ok).toBe(false);
      }
    }
    expect(importRefusal(grants, dashboard, "assets.list", {})).toBeNull();
    grants.forget(studio);
    expect(importRefusal(grants, studio, "assets.import", { path: abs("logo.png") })).toMatchObject({ ok: false, error: { code: "forbidden" } });
  });

  it("keeps only absolute, sensible paths, and offers each kind's formats in the dialog", () => {
    expect(cleanPaths([abs("a.png"), "relative.png", "", 7, abs("a.png"), `${abs("b")}\0.png`, "x".repeat(5000)])).toEqual([abs("a.png")]);
    expect(cleanPaths("not a list")).toEqual([]);
    expect(cleanPaths(Array.from({ length: 150 }, (_, i) => abs(`${i}.png`)))).toHaveLength(MAX_FILES_AT_ONCE);
    expect(filePickFilters("sound")[0]?.extensions).toEqual(expect.arrayContaining(["mp3", "ogg", "wav", "flac"]));
    expect(filePickFilters("video")[0]?.extensions).toContain("mov");
    expect(filePickFilters("media").map((f) => f.name)).toEqual(["Pictures, videos, sounds and fonts", "All files"]);
    expect(filePickFilters("font")).toEqual([{ name: "Fonts", extensions: ["ttf", "otf", "woff2"] }]);
    expect(filePickFilters("theme")).toEqual([{ name: "ShowSteward themes", extensions: ["showsteward-theme", "html", "htm"] }]);
    expect(filePickFilters("look")).toEqual([{ name: "ShowSteward widgets", extensions: ["showsteward-look"] }]);
    expect(filePickFilters("game")).toEqual([{ name: "ShowSteward games", extensions: ["showsteward-game"] }]);
    expect(isFilePickKind("image") && isFilePickKind("font") && !isFilePickKind("fonts") && !isFilePickKind(null)).toBe(true);
  });

  it("reads another app's files only when this window was given them (decision record 39)", () => {
    const grants = createFileGrants();
    const studio = {};
    const [setup] = grants.grant(studio, [abs("my.firebotsetup")]);
    expect(importRefusal(grants, studio, "settingsImport.read", { source: "firebot", setupFile: setup!.path, quotes: "none", points: false })).toBeNull();
    // V1's own file (no path) and a read that names no file need no grant.
    expect(importRefusal(grants, studio, "settingsImport.read", { source: "v1", file: null, parts: {} })).toBeNull();
    for (const params of [
      { source: "firebot", setupFile: abs("other.firebotsetup") },
      { source: "firebot", setupFile: setup!.path, quotes: "csv", quotesFile: abs("quotes.csv") },
      { source: "v1", file: abs("config.json") },
      { source: "v1", file: 42 },
    ])
      expect(importRefusal(grants, studio, "settingsImport.read", params)).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(filePickFilters("firebot-setup")[0]?.extensions).toEqual(["firebotsetup"]);
    expect(filePickFilters("firebot-quotes")[0]?.extensions).toEqual(["csv"]);
    expect(filePickDialog("v1-config").multiple).toBe(false);
    expect(filePickDialog("media").multiple).toBe(true);
  });

  it("reads V1's videos only from a folder this window was given in the folder dialog (decision record 59)", () => {
    const grants = createFileGrants();
    const studio = {};
    const dashboard = {};
    expect(filePickDialog("v1-folder")).toMatchObject({ multiple: false, folder: true });
    expect(filePickFilters("v1-folder")).toEqual([]);
    const [folder] = grants.grant(studio, [abs("Intermission")]);
    expect(importRefusal(grants, studio, "settingsImport.findV1", { folder: folder!.path })).toBeNull();
    expect(importRefusal(grants, studio, "settingsImport.read", { source: "v1", file: null, folder: folder!.path, parts: {} })).toBeNull();
    // Where V1 installs itself needs none: the Core looks there by itself.
    expect(importRefusal(grants, studio, "settingsImport.read", { source: "v1", file: null, folder: null, parts: {} })).toBeNull();
    for (const [owner, method, params] of [
      [studio, "settingsImport.findV1", { folder: abs("Windows") }],
      [studio, "settingsImport.read", { source: "v1", file: null, folder: abs("Windows"), parts: {} }],
      [dashboard, "settingsImport.findV1", { folder: folder!.path }],
    ] as const)
      expect(importRefusal(grants, owner, method, params)).toMatchObject({ ok: false, error: { code: "forbidden" } });
  });
  it("lets a window allow a program, and the folder it starts in, only as chosen in its own dialogs (WEB5-2)", () => {
    const grants = createFileGrants();
    const studio = {};
    const dashboard = {};
    const [tool] = grants.grant(studio, [abs("tool.exe")]);
    const [folder] = grants.grant(studio, [abs("Tools")]);
    expect(importRefusal(grants, studio, "programs.allow", { path: tool!.path, args: "--go", startIn: null })).toBeNull();
    expect(importRefusal(grants, studio, "programs.allow", { path: tool!.path, args: "", startIn: folder!.path })).toBeNull();
    for (const [owner, params] of [
      [studio, { path: abs("calc.exe"), args: "", startIn: null }],
      [studio, { path: tool!.path, args: "", startIn: abs("Windows") }],
      [dashboard, { path: tool!.path, args: "", startIn: null }],
    ] as const)
      expect(importRefusal(grants, owner, "programs.allow", params)).toMatchObject({ ok: false, error: { code: "forbidden" } });
  });
});
