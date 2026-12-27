import { describe, expect, it } from "vitest";
import { devicePublicKey, mayNavigate, mayOpenOutside, mayRequest, pageAddress, readCall, sessionFresh, SESSION_KEPT_MS, windowTitle } from "./guards.js";

const RELAY = "https://relay.showsteward.com";
const ORIGINS = new Set([RELAY]);

describe("the address an MV-18 window loads", () => {
  it("takes the relay's page for this channel only", () => {
    expect(pageAddress(`${RELAY}/mods/comedymonkey`, "comedymonkey")).toEqual({ origin: RELAY, url: `${RELAY}/mods/comedymonkey` });
    expect(pageAddress(`${RELAY}/mods/comedymonkey/home?x=1`, "comedymonkey")?.origin).toBe(RELAY);
    expect(pageAddress("http://127.0.0.1:8787/mods/comedymonkey", "comedymonkey")?.origin).toBe("http://127.0.0.1:8787");
  });

  it("refuses anything else: another channel, plain http elsewhere, a sign-in in the address, a channel that isn't one", () => {
    expect(pageAddress(`${RELAY}/mods/someoneelse`, "comedymonkey")).toBeNull();
    expect(pageAddress(`${RELAY}/mods/comedymonkeyx`, "comedymonkey")).toBeNull();
    expect(pageAddress("http://relay.showsteward.com/mods/comedymonkey", "comedymonkey")).toBeNull();
    expect(pageAddress("https://user:pass@relay.showsteward.com/mods/comedymonkey", "comedymonkey")).toBeNull();
    expect(pageAddress("file:///C:/mods/comedymonkey", "comedymonkey")).toBeNull();
    expect(pageAddress(`${RELAY}/mods/Comedy Monkey`, "Comedy Monkey")).toBeNull();
    expect(pageAddress(null, "comedymonkey")).toBeNull();
    expect(pageAddress("not an address", "comedymonkey")).toBeNull();
  });
});

describe("what the page may do", () => {
  it("moves between the relay's /mods pages only", () => {
    expect(mayNavigate(`${RELAY}/mods/comedymonkey/chat`, RELAY)).toBe(true);
    expect(mayNavigate(`${RELAY}/mods`, RELAY)).toBe(true);
    expect(mayNavigate(`${RELAY}/v1/mods/held`, RELAY)).toBe(false);
    expect(mayNavigate("https://www.twitch.tv/comedymonkey", RELAY)).toBe(false);
    expect(mayNavigate("javascript:alert(1)", RELAY)).toBe(false);
  });

  it("loads and talks to the relay only, and makes no frame from data or blob addresses", () => {
    expect(mayRequest(`${RELAY}/v1/mods/live`, "xhr", ORIGINS)).toBe(true);
    expect(mayRequest("wss://relay.showsteward.com/v1/mods/live", "webSocket", ORIGINS)).toBe(true);
    expect(mayRequest("ws://relay.showsteward.com/v1/mods/live", "webSocket", ORIGINS)).toBe(false);
    expect(mayRequest("https://evil.example/steal", "xhr", ORIGINS)).toBe(false);
    expect(mayRequest("data:image/png;base64,AAAA", "image", ORIGINS)).toBe(true);
    expect(mayRequest("data:text/html,<b>hi</b>", "subFrame", ORIGINS)).toBe(false);
    expect(mayRequest("blob:https://relay.showsteward.com/1234", "mainFrame", ORIGINS)).toBe(false);
    expect(mayRequest("file:///C:/Windows/win.ini", "xhr", ORIGINS)).toBe(false);
  });

  it("opens only plain https links in the browser", () => {
    expect(mayOpenOutside("https://www.twitch.tv/comedymonkey")).toBe(true);
    expect(mayOpenOutside("http://www.twitch.tv/comedymonkey")).toBe(false);
    expect(mayOpenOutside("https://a:b@example.com/")).toBe(false);
    expect(mayOpenOutside("ms-settings:privacy")).toBe(false);
  });
});

describe("the page's calls", () => {
  it("does this window's channel's calls, read whole", () => {
    expect(readCall({ channel: "comedymonkey", call: "chat.send", text: "hello" }, "comedymonkey")).toEqual({
      ok: true,
      params: { channel: "comedymonkey", call: "chat.send", text: "hello" },
    });
  });

  it("refuses another channel's, and anything it doesn't know", () => {
    expect(readCall({ channel: "someoneelse", call: "chat.send", text: "hi" }, "comedymonkey")).toEqual({
      ok: false,
      message: "This window is for comedymonkey only.",
    });
    expect(readCall({ channel: "comedymonkey", call: "user.ban", userId: "1", extra: true }, "comedymonkey").ok).toBe(false);
    expect(readCall({ channel: "comedymonkey", call: "raid.start" }, "comedymonkey").ok).toBe(false);
    expect(readCall("chat.send", "comedymonkey").ok).toBe(false);
  });

  it("hands the same session out again until it nears its end", () => {
    expect(sessionFresh(1_000_000 + SESSION_KEPT_MS + 1, 1_000_000)).toBe(true);
    expect(sessionFresh(1_000_000 + SESSION_KEPT_MS, 1_000_000)).toBe(false);
  });

  it("names the window after the channel", () => {
    expect(windowTitle("comedymonkey")).toBe("Modding comedymonkey");
  });
});

describe("the device key a window's page gives for its session", () => {
  it("takes a P-256 public key in base64url and nothing else", () => {
    const key = "B".repeat(87);
    expect(devicePublicKey({ publicKey: key })).toBe(key);
    expect(devicePublicKey({ publicKey: key + "=" })).toBeNull();
    expect(devicePublicKey({ publicKey: "B".repeat(86) })).toBeNull();
    expect(devicePublicKey({ publicKey: 7 })).toBeNull();
    expect(devicePublicKey(undefined)).toBeNull();
    expect(devicePublicKey("B".repeat(87))).toBeNull();
  });
});
