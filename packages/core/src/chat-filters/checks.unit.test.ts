/** What each filter catches (S-35). */
import type { ChatFilterSettings, ChatFragment } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { CHAT_FILTER_DEFAULTS, withSites } from "./area.js";
import { caughtBy, isShouted, partsOf } from "./checks.js";
import { findLinks, isAllowed, siteFrom, sitesIn } from "./links.js";

const usual = ["youtube.com", "youtu.be", "clips.twitch.tv", "twitch.tv/comedymonkey"];
const hosts = (text: string, disguised = true) => findLinks(text, disguised).map((l) => l.host + l.path);

describe("links", () => {
  it("finds addresses, with and without https://, however many", () => {
    expect(hosts("see https://www.Example.com/Page?x=1#y and bit.ly/abc, or example.net!")).toEqual(["example.com/page", "bit.ly/abc", "example.net"]);
    expect(hosts("(https://example.com/a).")).toEqual(["example.com/a"]);
    expect(hosts("https://youtube.com@evil.example.net/x")).toEqual(["evil.example.net/x"]);
    expect(hosts("ｅｘａｍｐｌｅ．ｃｏｍ")).toEqual(["example.com"]);
    expect(hosts("example。com")).toEqual(["example.com"]);
  });

  it("does not take quick typing, numbers, files or e-mail-like text for a link", () => {
    for (const text of ["ok.so what", "hello.there", "do.it now", "3.5 hours", "v1.2.3", "wait...what", "e.g. this", "gg.wp", "the index.html file", "10.30pm"])
      expect(hosts(text), text).toEqual([]);
  });

  it("finds one written to get round this, only while asked to", () => {
    for (const text of ["example dot com", "example(.)com", "example . com", "example [dot] com", "example DOT gg"]) {
      expect(hosts(text), text).toHaveLength(1);
      expect(hosts(text, false), text).toHaveLength(0);
    }
    for (const text of ["the dot com bubble", "a polka dot net curtain", "Great stream. Online now", "that is it. Live soon"])
      expect(hosts(text), text).toEqual([]);
  });

  it("an allowed site covers what is under it and nothing that only looks like it", () => {
    const allowed = (text: string, sites = usual) => findLinks(text, true).every((l) => isAllowed(l, sites));
    expect(allowed("https://m.youtube.com/watch?v=1 youtu.be/abc www.twitch.tv/ComedyMonkey/clips clips.twitch.tv/Cosy")).toBe(true);
    for (const text of ["youtube.com.example.net/x", "notyoutube.com/x", "twitch.tv/somebody", "twitch.tv/comedymonkey2"])
      expect(allowed(text), text).toBe(false);
  });

  it("a site can be pasted as a whole link", () => {
    expect(siteFrom(" https://www.Example.com/Just-This-Page/?utm=1 ")).toBe("example.com/just-this-page");
    expect(siteFrom("imgur.com")).toBe("imgur.com");
    for (const bad of ["imgur", "", "two words.com", "http://", "."]) expect(siteFrom(bad), bad).toBeNull();
  });

  it("reads the sites in the streamer's own replies", () => {
    expect(sitesIn(["Join us: https://discord.gg/abc", "Tip at ko-fi.com/someone or discord.gg/abc", "no link"])).toEqual([
      "discord.gg/abc",
      "ko-fi.com/someone",
    ]);
  });
});

describe("capitals", () => {
  it("counts letters that could be either, over the share and the length set", () => {
    expect(isShouted("THIS IS THE BEST STREAM", 70, 12)).toBe(true);
    expect(isShouted("This Is Fine Really It Is", 70, 12)).toBe(false);
    expect(isShouted("LOL OMG", 70, 12)).toBe(false);
    // Three words in capitals each: only the share decides. 11 of the first one's 16 letters are capitals, 14 of the second's 16.
    expect(isShouted("THIS IS GREAT today", 60, 12)).toBe(true);
    expect(isShouted("THIS IS GREAT today", 70, 12)).toBe(false);
    expect(isShouted("ALL OF IT HERE NOW ok", 80, 12)).toBe(true);
    expect(isShouted("ALL OF IT HERE NOW ok", 100, 12)).toBe(false);
    expect(isShouted("ALL OF IT is", 100, 12)).toBe(false);
    expect(isShouted("ALL OF IT HERE", 100, 12)).toBe(false); // eleven letters and spaces
    expect(isShouted("ALL OF IT HERE NOW", 100, 12)).toBe(true);
  });
  it("leaves scripts without capitals, names and links alone", () => {
    expect(isShouted("これはとても長いメッセージですよね", 50, 12)).toBe(false);
    expect(isShouted("hi @LOUDNAMEHERE and HTTPS://EXAMPLE.COM/ABC", 50, 12)).toBe(false);
  });
});

describe("a message", () => {
  const on = (over: Partial<ChatFilterSettings> = {}): ChatFilterSettings => ({ ...withSites(CHAT_FILTER_DEFAULTS, () => usual), ...over });
  const emote = (text: string): ChatFragment => ({ type: "emote", text, id: "25" }) as unknown as ChatFragment;
  const words = (text: string): ChatFragment => ({ type: "text", text }) as unknown as ChatFragment;

  it("an emote's name is not typed text, and emotes and emoji count together", () => {
    const parts = partsOf("LUL hi LUL 👍🏽👨‍👩‍👧🇬🇧", [emote("LUL"), words(" hi "), emote("LUL"), words(" 👍🏽👨‍👩‍👧🇬🇧")]);
    expect(parts.emotes).toBe(5);
    expect(parts.typed).not.toContain("LUL");
    expect(partsOf("5 stars * #1").emotes).toBe(0);
  });

  it("the first filter in order is the one named, and it says why without the word", () => {
    const settings = on();
    expect(caughtBy(partsOf("you bastard, see imgur.com/a"), settings)).toEqual({ filter: "swearing", because: "****", link: null });
    expect(caughtBy(partsOf("see imgur.com/a/8x2k"), settings)).toMatchObject({ filter: "links", because: "imgur.com/a/8x2k", link: { host: "imgur.com" } });
    expect(caughtBy(partsOf("youtube.com/a then imgur.com/b"), settings)).toMatchObject({ because: "imgur.com/b" });
    expect(caughtBy(partsOf("THIS IS THE BEST STREAM"), settings)).toEqual({ filter: "capitals", because: null, link: null });
    expect(caughtBy(partsOf("😀".repeat(9)), settings)).toEqual({ filter: "emotes", because: "9 emotes", link: null });
    expect(caughtBy(partsOf("😀".repeat(8)), settings)).toBeNull();
    expect(caughtBy(partsOf("hello there friend"), settings)).toBeNull();
    expect(caughtBy(partsOf("you bastard"), settings, ["links"])).toBeNull();
  });
});
