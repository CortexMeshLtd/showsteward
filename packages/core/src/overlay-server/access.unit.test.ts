import path from "node:path";
import { describe, expect, it } from "vitest";
import { isAllowedHost, isAllowedOrigin } from "./access.js";
import { resolveInside } from "./files.js";
import { NOT_FOUND, parseTarget } from "./routes.js";

const PORT = 8317;

describe("request access", () => {
  it("accepts only a loopback Host with the bound port", () => {
    for (const host of [`127.0.0.1:${PORT}`, `localhost:${PORT}`, `LocalHost:${PORT}`]) expect(isAllowedHost(host, PORT), host).toBe(true);
    const refused = [
      undefined,
      "",
      "127.0.0.1",
      `127.0.0.1:${PORT + 1}`,
      `evil.example:${PORT}`,
      `127.0.0.1.nip.io:${PORT}`,
      `0.0.0.0:${PORT}`,
      `[::1]:${PORT}`,
      `localhost.:${PORT}`,
    ];
    for (const host of refused) expect(isAllowedHost(host, PORT), String(host)).toBe(false);
  });

  it("accepts the server's own origin and nothing else: no origin, or an opaque one, may be any web page's", () => {
    for (const origin of [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]) {
      expect(isAllowedOrigin(origin, PORT), origin).toBe(true);
    }
    const refused = [
      undefined,
      "null",
      "file://",
      "http://localhost:5173", // another local web app
      `http://127.0.0.1:${PORT + 1}`,
      `https://127.0.0.1:${PORT}`,
      `http://[::1]:${PORT}`,
      "https://evil.example",
      `http://localhost.evil.example:${PORT}`,
      "chrome-extension://abcdef",
      "",
    ];
    for (const origin of refused) expect(isAllowedOrigin(origin, PORT), String(origin)).toBe(false);
  });

  it("routes the feed, mount folders and files, ignoring the query", () => {
    expect(parseTarget("/feed")).toEqual({ kind: "feed" });
    expect(parseTarget("/pages/")).toEqual({ kind: "file", mount: "pages", segments: [], directory: true });
    expect(parseTarget("/media/sub%20dir/clip.webm?v=2")).toEqual({ kind: "file", mount: "media", segments: ["sub dir", "clip.webm"], directory: false });
    // Decision 61: a layout's own address is the overlay page; other names and numbers are files as before.
    expect(parseTarget("/overlay/3?v=2")).toEqual({ kind: "file", mount: "overlay", segments: [], directory: true });
    expect(parseTarget("/overlay/0")).toEqual({ kind: "file", mount: "overlay", segments: ["0"], directory: false });
    expect(parseTarget("/pages/3")).toEqual({ kind: "file", mount: "pages", segments: ["3"], directory: false });
    for (const target of ["/", "/pages", "/Pages/", `http://127.0.0.1:${PORT}/pages/`, undefined]) {
      expect(parseTarget(target), String(target)).toBe(NOT_FOUND);
    }
  });

  it("refuses every path that could leave its folder or reach a hidden or aliased file", () => {
    const attempts = [
      "../secret.html",
      "a/../../secret.html",
      "%2e%2e/secret.html",
      "..%2fsecret.html",
      "..%5csecret.html",
      "%2E%2E%5Csecret.html",
      "..\\secret.html",
      "a%00.html",
      "%c0%ae%c0%ae/secret.html", // overlong UTF-8, not valid percent-decoding
      ".env",
      ".git/config",
      "C:%5CWindows%5Cwin.ini",
      "c:/Windows/win.ini",
      "index.html.",
      "index.html%20",
      "clip.webm::$DATA",
      "con.html",
      "NUL",
      "a//b.html",
    ];
    for (const rest of attempts) expect(parseTarget(`/pages/${rest}`), rest).toBe(NOT_FOUND);
  });

  it("resolveInside never returns a path outside the root, even for segments routing would refuse", () => {
    const root = path.resolve("overlay-root");
    expect(resolveInside(root, ["media", "clip.webm"])).toBe(path.join(root, "media", "clip.webm"));
    for (const segments of [[".."], ["..", "x"], ["a", "..", "..", "x"], [path.resolve("elsewhere")], []]) {
      expect(resolveInside(root, segments), segments.join("/")).toBeNull();
    }
    expect(resolveInside(root, [`..${path.sep}overlay-root-evil`, "x"])).toBeNull(); // shared prefix is not "inside"
  });
});
