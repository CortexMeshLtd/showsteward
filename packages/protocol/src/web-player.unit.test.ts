import { describe, expect, it } from "vitest";
import { webPlayerAddress, webPlayerMayLoad, webPlayerTestOrigin, webSoundPageMessageSchema } from "./web-player.js";

const why = (address: string, testOrigin?: string): string | null => {
  const answer = webPlayerAddress(address, { testOrigin });
  return answer.ok ? null : answer.why;
};

describe("which pages the web player may open", () => {
  it("opens public https sites", () => {
    expect(webPlayerAddress(" https://www.epidemicsound.com/music/featured?x=1 ")).toEqual({
      ok: true,
      url: "https://www.epidemicsound.com/music/featured?x=1",
    });
    expect(why("https://music.example.co.uk:8443/")).toBeNull();
  });

  it.each([
    "http://127.0.0.1:4777/",
    "https://127.0.0.1/",
    "https://2130706433/",
    "https://0x7f.1/",
    "https://0/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://localhost/",
    "https://LOCALHOST./",
    "https://app.localhost/",
    "https://192.168.1.1/",
    "https://8.8.8.8/",
    "https://router/",
    "https://nas.local/",
    "https://plex.lan/",
    "https://printer.home.arpa/",
  ])("refuses this computer, the network and bare numbers: %s", (address) => {
    expect(why(address)).toMatch(/this computer or your own network/);
    expect(webPlayerMayLoad(address)).toBe(false);
  });

  it("refuses anything that is not a secure website", () => {
    expect(why("http://www.example.com/")).toMatch(/start with https/);
    expect(webPlayerMayLoad("http://www.example.com/a.mp3")).toBe(false);
    expect(webPlayerMayLoad("ws://www.example.com/")).toBe(false);
    for (const address of [
      "file:///C:/Windows/win.ini",
      "showsteward://app/index.html",
      "javascript:alert(1)",
      "data:text/html,hi",
      "chrome://gpu",
      "nonsense",
      "",
    ])
      expect(why(address)).toMatch(/isn't a website's address/);
    for (const address of ["file:///C:/a", "showsteward://app/js/main.js", "chrome://gpu", "ftp://example.com/"]) expect(webPlayerMayLoad(address)).toBe(false);
    expect(why("https://me:secret@www.example.com/")).toMatch(/name or password/);
  });

  it("lets a page load its own parts and other secure sites'", () => {
    for (const address of ["https://cdn.example.com/a.js", "wss://live.example.com/", "data:image/png;base64,AA==", "blob:https://www.example.com/1"])
      expect(webPlayerMayLoad(address)).toBe(true);
  });

  it("refuses no music service: what a streamer plays is theirs to decide (decision 84)", () => {
    for (const host of ["open.spotify.com", "music.apple.com", "music.youtube.com", "music.amazon.co.uk", "listen.tidal.com", "www.deezer.com"])
      expect(why(`https://${host}/`), host).toBeNull();
  });

  it("has one test address, by its exact origin only", () => {
    const origin = "http://127.0.0.1:4100";
    expect(why(`${origin}/page`, origin)).toBeNull();
    expect(webPlayerMayLoad(`${origin}/a.wav`, { testOrigin: origin })).toBe(true);
    for (const address of ["http://127.0.0.1:4101/", "http://localhost:4100/", "http://127.0.0.2:4100/", "ws://127.0.0.1:4100/", "http://127.0.0.1/"]) {
      expect(why(address, origin)).not.toBeNull();
      expect(webPlayerMayLoad(address, { testOrigin: origin })).toBe(false);
    }
  });

  it("takes the test address only with a data folder in the temporary folder", () => {
    const origin = "http://127.0.0.1:4100";
    expect(webPlayerTestOrigin(origin, "C:\\Users\\me\\AppData\\Local\\Temp\\run-1", "C:\\Users\\me\\AppData\\Local\\Temp")).toBe(origin);
    expect(webPlayerTestOrigin(origin, "C:\\Users\\me\\AppData\\Roaming\\ShowSteward", "C:\\Users\\me\\AppData\\Local\\Temp")).toBeNull();
    expect(webPlayerTestOrigin(origin, "C:\\Temp\\..\\Users\\me", "C:\\Temp")).toBeNull();
    expect(webPlayerTestOrigin(origin, "C:\\Temporary", "C:\\Temp")).toBeNull();
    for (const value of [undefined, "", "https://127.0.0.1:4100", "http://127.0.0.1:4100/", "http://192.168.0.2:4100", "http://localhost:4100"])
      expect(webPlayerTestOrigin(value, "C:\\Temp\\run", "C:\\Temp")).toBeNull();
  });
});

describe("what a music page may say about the sound", () => {
  it("is its answer, small enough for the music channel, or whether the sound arrives", () => {
    const key = "0123456789ab";
    expect(webSoundPageMessageSchema.safeParse({ kind: "live", key, sdp: "v=0\r\n" }).success).toBe(true);
    expect(webSoundPageMessageSchema.safeParse({ kind: "live-state", key, state: "connected" }).success).toBe(true);
    expect(webSoundPageMessageSchema.safeParse({ kind: "live", key, sdp: `v=0${"x".repeat(1700)}` }).success).toBe(false);
    expect(webSoundPageMessageSchema.safeParse({ kind: "live", key, sdp: "<html>" }).success).toBe(false);
    expect(webSoundPageMessageSchema.safeParse({ kind: "live-state", key, state: "connected", extra: 1 }).success).toBe(false);
  });
});
