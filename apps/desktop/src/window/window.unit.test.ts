import path from "node:path";
import { describe, expect, it } from "vitest";
import { COMPACT_TITLE_BAR_HEIGHT, frameFor, frameOptions, TITLE_BAR, TITLE_BAR_COLOURS, WINDOW_BACKGROUND, windowTheme } from "./frame.js";
import { allowsPermission, assetIdOf, CONTENT_SECURITY_POLICY, isSafeExternalUrl, overlayPathOf, resolveAppFile } from "./policy.js";

describe("window frame", () => {
  it("UX-101: gives the system's window controls and the window's first colour the chosen theme", () => {
    expect(frameOptions("win32", "light")).toEqual({
      titleBarStyle: "hidden",
      titleBarOverlay: { color: "#e9e5ee", symbolColor: "#564e63", height: TITLE_BAR.height - 1 },
    });
    expect(frameFor("win32", COMPACT_TITLE_BAR_HEIGHT, "light")).toEqual({ kind: "overlay", overlay: { ...TITLE_BAR_COLOURS.light, height: 29 } });
    expect(WINDOW_BACKGROUND.light).not.toBe(WINDOW_BACKGROUND.dark);
    expect(windowTheme("light", true)).toBe("light");
    expect(windowTheme("dark", false)).toBe("dark");
    // Match Windows follows Windows.
    expect(windowTheme("system", false)).toBe("light");
    expect(windowTheme("system", true)).toBe("dark");
  });

  it("UX-101: the controls' colours are still the title bar's (--bg-0 and --text-2 in each theme)", async () => {
    const { readFile } = await import("node:fs/promises");
    const tokens = await readFile(path.resolve(import.meta.dirname, "../../../../packages/ui/src/tokens/tokens.css"), "utf8");
    const block = (selector: string): string => tokens.slice(tokens.indexOf(selector)).split("}")[0]!;
    const value = (css: string, name: string): string | undefined => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, "i").exec(css)?.[1];
    for (const [theme, selector] of [
      ["dark", '[data-theme="dark"] {'],
      ["light", '[data-theme="light"] {'],
    ] as const) {
      const css = block(selector);
      expect(TITLE_BAR_COLOURS[theme], theme).toEqual({ color: value(css, "--bg-0"), symbolColor: value(css, "--text-2") });
    }
  });

  it("draws its own title bar and keeps the system's window controls on every platform", () => {
    expect(frameOptions("win32")).toEqual({
      titleBarStyle: "hidden",
      titleBarOverlay: { color: TITLE_BAR.color, symbolColor: TITLE_BAR.symbolColor, height: TITLE_BAR.height - 1 },
    });
    expect(frameOptions("darwin")).toMatchObject({ titleBarStyle: "hidden", trafficLightPosition: { x: 14, y: 12 } });
  });

  it("moves the system's window controls to D-03's lower title bar and back", () => {
    expect(frameFor("win32", COMPACT_TITLE_BAR_HEIGHT)).toEqual({
      kind: "overlay",
      overlay: { color: TITLE_BAR.color, symbolColor: TITLE_BAR.symbolColor, height: 29 },
    });
    expect(frameFor("linux", TITLE_BAR.height)).toMatchObject({ overlay: { height: 37 } });
    expect(frameFor("darwin", COMPACT_TITLE_BAR_HEIGHT)).toEqual({ kind: "traffic-lights", position: { x: 14, y: 8 } });
    expect(frameFor("darwin", TITLE_BAR.height)).toEqual({ kind: "traffic-lights", position: { x: 14, y: 12 } });
  });
});

describe("window policy", () => {
  const roots = { static: path.resolve("/app/static"), scripts: path.resolve("/app/dist/renderer") };

  it("serves only the app's own files from its two folders", () => {
    expect(resolveAppFile("showsteward://app/", roots)).toBe(path.join(roots.static, "index.html"));
    expect(resolveAppFile("showsteward://app/app.css", roots)).toBe(path.join(roots.static, "app.css"));
    expect(resolveAppFile("showsteward://app/js/main.js", roots)).toBe(path.join(roots.scripts, "main.js"));
    for (const url of [
      "showsteward://app/js/..%2F..%2F..%2Fpackages%2Fcore%2Fdist%2Fapp%2Fmain.js",
      "showsteward://app/%2e%2e/secrets.json",
      "showsteward://app/..%5C..%5Cdata%5Csettings%5Capp.js",
      "showsteward://app/settings.json",
      "showsteward://app/js/",
      "showsteward://other/index.html",
      "file:///C:/Windows/win.ini",
      "not a url",
    ]) {
      expect(resolveAppFile(url, roots), url).toBeNull();
    }
  });

  it("hands only plain asset ids to the overlay server, and lets pages play same-origin media", () => {
    expect(assetIdOf("showsteward://app/assets/a1b2-c_3")).toBe("a1b2-c_3");
    // Stored files and built-in files are named with their extension.
    expect(assetIdOf("showsteward://app/assets/0123456789abcdef0123456789abcdef.png")).toBe("0123456789abcdef0123456789abcdef.png");
    expect(assetIdOf("showsteward://app/assets/bungee.ttf")).toBe("bungee.ttf");
    expect(assetIdOf("showsteward://app/assets/soft-chime.ogg")).toBe("soft-chime.ogg");
    for (const url of [
      "showsteward://app/assets/",
      "showsteward://app/assets/a/b",
      "showsteward://app/assets/..%2Fsettings",
      "showsteward://app/assets/a..mp4",
      "showsteward://app/assets/.hidden",
      "showsteward://app/assets/A1",
      "showsteward://other/assets/a1",
      "http://127.0.0.1/assets/a1",
    ]) {
      expect(assetIdOf(url), url).toBeNull();
    }
    // Album pictures, by key, the same way.
    expect(overlayPathOf("showsteward://app/assets/bungee.ttf")).toBe("/assets/bungee.ttf");
    expect(overlayPathOf("showsteward://app/music-art/art-0123abcd")).toBe("/music-art/art-0123abcd");
    for (const url of ["art-a/b", "art-..%2F..%2Fx", "", "../feed", "art"]) expect(overlayPathOf(`showsteward://app/music-art/${url}`), url).toBeNull();
    expect(overlayPathOf("showsteward://other/music-art/art-1")).toBeNull();
    // Twitch's badge and cheermote pictures for the previews' chat (Stage 2): only keys the Core would read.
    expect(overlayPathOf("showsteward://app/chat-pictures/b..moderator.1")).toBe("/chat-pictures/b..moderator.1");
    expect(overlayPathOf("showsteward://app/chat-pictures/c.1001.cheer.100.a.dark")).toBe("/chat-pictures/c.1001.cheer.100.a.dark");
    for (const key of ["e..25", "b..moderator", "b..mod%2F.1", "../feed", "b..moderator.1?x"])
      expect(overlayPathOf(`showsteward://app/chat-pictures/${key}`), key).toBeNull();
    expect(CONTENT_SECURITY_POLICY).toContain("media-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
  });

  it("gives the app's own pages the names of the computer's fonts and the microphone (sound only), and no other permission", () => {
    expect(allowsPermission("local-fonts", "showsteward://app")).toBe(true);
    expect(allowsPermission("media", "showsteward://app/studio.html#read-aloud/make", ["audio"])).toBe(true);
    expect(allowsPermission("media", "showsteward://app", ["audio", "video"])).toBe(false);
    expect(allowsPermission("media", "showsteward://app", ["video"])).toBe(false);
    expect(allowsPermission("media", "https://example.com", ["audio"])).toBe(false);
    expect(allowsPermission("local-fonts", "showsteward://app/studio.html#animations")).toBe(true);
    expect(allowsPermission("speaker-selection", "showsteward://app")).toBe(true);
    for (const [permission, origin] of [
      ["local-fonts", "https://example.com"],
      ["local-fonts", "showsteward://other"],
      ["local-fonts", ""],
      ["media", "showsteward://app"],
      ["clipboard-read", "showsteward://app"],
      ["notifications", "showsteward://app"],
      ["speaker-selection", "https://example.com"],
    ] as const) {
      expect(allowsPermission(permission, origin), `${permission} ${origin}`).toBe(false);
    }
  });

  it("sends only https links to the browser", () => {
    expect(isSafeExternalUrl("https://dev.twitch.tv/docs")).toBe(true);
    for (const url of ["http://example.com", "file:///C:/", "javascript:alert(1)", "ms-settings:privacy", "showsteward://app/"]) {
      expect(isSafeExternalUrl(url)).toBe(false);
    }
  });
});

describe("the window's style sheets", () => {
  // A section pasted into the middle of another block leaves it unclosed, and the browser then reads
  // every later rule as nested: whole screens draw unstyled with no error anywhere.
  it("close every block they open", async () => {
    const { readdir, readFile } = await import("node:fs/promises");
    const staticDir = path.resolve(import.meta.dirname, "../../static");
    const sheets = (await readdir(staticDir, { recursive: true })).filter((f) => f.endsWith(".css"));
    expect(sheets.length).toBeGreaterThan(50);
    for (const name of sheets) {
      const css = (await readFile(path.join(staticDir, name), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/"[^"\n]*"|'[^'\n]*'/g, "");
      let depth = 0;
      for (const c of css) {
        if (c === "{") depth++;
        else if (c === "}") expect(--depth, `${name}: a "}" with no block open`).toBeGreaterThanOrEqual(0);
      }
      expect(depth, `${name}: blocks left open`).toBe(0);
    }
  });
});
