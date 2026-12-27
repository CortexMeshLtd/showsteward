import { describe, expect, it } from "vitest";
import {
  checkPage,
  checkRequest,
  createPresses,
  MAX_OUTSIDE_LINKS,
  MAX_SIGN_IN_WINDOWS,
  newWindow,
  parsePlacement,
  PRESS_COUNTS_MS,
  shownAddress,
  toWindow,
} from "./guards.js";
import { fetchWithdrawn, parseWithdrawn, withdrawnListUrl } from "./withdrawn.js";

const real = { testOrigin: null };
const SITE = "https://music.example.com/";

describe("what the web player's panel may open", () => {
  it("opens secure public pages, makes an http link secure, and refuses the rest with a reason", () => {
    expect(checkPage(SITE, real)).toEqual({ do: "allow" });
    expect(checkPage("http://music.example.com/a?b", real)).toEqual({ do: "upgrade", url: "https://music.example.com/a?b" });
    expect(checkPage("https://open.spotify.com/", real)).toEqual({ do: "allow" });
    for (const address of [
      "http://127.0.0.1:4777/",
      "https://192.168.0.1/",
      "https://localhost/",
      "file:///C:/x",
      "javascript:alert(1)",
      "data:text/html,x",
      "showsteward://app/index.html",
      "ms-settings:display",
    ])
      expect(checkPage(address, real), address).toMatchObject({ do: "refuse", why: expect.stringMatching(/./) as string });
  });

  it("lets only a frame have content of its own, not the panel", () => {
    for (const address of ["about:srcdoc", "blob:https://music.example.com/1", "data:text/html,x"]) {
      expect(checkPage(address, real, "inner").do, address).toBe("allow");
      expect(checkPage(address, real).do, address).toBe("refuse");
    }
  });

  it("lets a page load secure things only, and never from this computer", () => {
    expect(checkRequest("https://cdn.example.com/song.mp3", "media", real).do).toBe("allow");
    expect(checkRequest("wss://live.example.com/", "webSocket", real).do).toBe("allow");
    for (const address of ["http://127.0.0.1:8318/", "ws://localhost:4455/", "https://127.0.0.1/", "wss://192.168.1.2/", "file:///C:/x"])
      expect(checkRequest(address, "xhr", real).do, address).toBe("refuse");
  });

  it("opens the test site only when told of it, and no other port", () => {
    const test = { testOrigin: "http://127.0.0.1:5555" };
    expect(checkPage("http://127.0.0.1:5555/", test).do).toBe("allow");
    expect(checkPage("http://127.0.0.1:5555/", real).do).toBe("refuse");
    expect(checkPage("http://127.0.0.1:5556/", test).do).toBe("refuse");
    expect(checkRequest("http://127.0.0.1:5556/", "xhr", test).do).toBe("refuse");
  });
});

describe("a site that asks for a new window", () => {
  const none = { signInWindows: 0, recentLinks: 0 };
  it("gets one for signing in, under the same rules, and not many", () => {
    const ask = (url: string, signInWindows = 0): string => newWindow({ url, disposition: "new-window" }, { ...none, signInWindows }, real);
    expect(ask("https://accounts.example.com/")).toBe("sign-in");
    expect(ask("about:blank")).toBe("sign-in");
    expect(ask("http://127.0.0.1:4777/")).toBe("refuse");
    expect(ask("https://accounts.example.com/", MAX_SIGN_IN_WINDOWS)).toBe("refuse");
  });
  it("sends other links to the streamer's browser, only web pages, and not a flood of them", () => {
    const ask = (url: string, recentLinks = 0): string => newWindow({ url, disposition: "foreground-tab" }, { ...none, recentLinks }, real);
    expect(ask("https://example.com/help")).toBe("browser");
    expect(ask("https://open.spotify.com/artist/1")).toBe("browser");
    for (const url of ["ms-settings:display", "file:///C:/x", "http://127.0.0.1:4777/", "about:blank"]) expect(ask(url), url).toBe("refuse");
    expect(ask("https://example.com/help", MAX_OUTSIDE_LINKS)).toBe("refuse");
  });
});

describe("the panel's address and place", () => {
  it("shows whose page it is, and that a page is not secure", () => {
    expect(shownAddress("https://www.epidemicsound.com/music/featured")).toBe("www.epidemicsound.com/music/featured");
    expect(shownAddress(SITE)).toBe("music.example.com");
    expect(shownAddress("https://bank.example@evil.example.com/")).toBe("evil.example.com");
    expect(shownAddress("http://127.0.0.1:1/")).toBe("http://127.0.0.1:1");
    expect(shownAddress("about:blank")).toBe("");
  });
  it("cuts the panel to what can be seen, at the window's zoom", () => {
    const panel = { x: 10, y: -50, width: 400, height: 300 };
    expect(toWindow({ panel, seen: { x: 0, y: 40, width: 1000, height: 200 } }, 1)).toEqual({
      frame: { x: 10, y: 40, width: 400, height: 200 },
      inside: { x: 0, y: -90, width: 400, height: 300 },
    });
    expect(toWindow({ panel, seen: { x: 0, y: 0, width: 1000, height: 1000 } }, 2)).toMatchObject({ frame: { x: 20, y: 0, width: 800, height: 500 } });
    expect(toWindow({ panel, seen: { x: 0, y: 0, width: 0, height: 0 } }, 1)).toBeNull();
  });
  it("takes no place that isn't one", () => {
    for (const raw of [null, {}, { panel: {}, seen: {} }, { panel: { x: NaN, y: 0, width: 1, height: 1 }, seen: { x: 0, y: 0, width: 1, height: 1 } }, "x"])
      expect(parsePlacement(raw)).toBeNull();
  });
});

describe("a window or a link of the site's", () => {
  it("needs somebody to have pressed just now, and each press opens one", () => {
    let now = 0;
    const presses = createPresses(() => now);
    expect(presses.take()).toBe(false);
    presses.down();
    expect(presses.take()).toBe(true);
    expect(presses.take()).toBe(false);
    // Letting go is the same press: it opens nothing more, but a press held long counts from its end.
    presses.up();
    expect(presses.take()).toBe(false);
    presses.down();
    now += PRESS_COUNTS_MS * 3;
    presses.up();
    expect(presses.take()).toBe(true);
    presses.down();
    now += PRESS_COUNTS_MS + 1;
    expect(presses.take()).toBe(false);
  });
});

describe("presets that were withdrawn", () => {
  it("is one file beside the update feed", () => {
    expect(withdrawnListUrl("provider: generic\nurl: https://dl.example.com/app\n")).toBe("https://dl.example.com/app/web-player.json");
    expect(withdrawnListUrl("provider: generic\nurl: http://dl.example.com/app\n")).toBeNull();
    expect(withdrawnListUrl("provider: github\n")).toBeNull();
  });
  it("reads the list, takes a missing file for none, and changes nothing without an answer", async () => {
    const list = { withdrawn: [{ id: "epidemic-sound", why: "Asked to." }] };
    const answer = (status: number, body: string) => (): Promise<Response> => Promise.resolve(new Response(body, { status }));
    expect(await fetchWithdrawn("https://x.example/", answer(200, JSON.stringify(list)))).toEqual(list.withdrawn);
    expect(await fetchWithdrawn("https://x.example/", answer(404, "no"))).toEqual([]);
    expect(await fetchWithdrawn("https://x.example/", answer(500, ""))).toBeNull();
    expect(await fetchWithdrawn("https://x.example/", () => Promise.reject(new Error("offline")))).toBeNull();
    expect(parseWithdrawn("<html>")).toBeNull();
    expect(parseWithdrawn(" ".repeat(30_000))).toBeNull();
  });
});
