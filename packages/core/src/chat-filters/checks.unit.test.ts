/** What each filter catches (S-35). */
import type { ChatFragment } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { isShouted, partsOf } from "./checks.js";
import { findLinks, siteFrom } from "./links.js";
const hosts = (text: string, disguised = true) => findLinks(text, disguised).map((l) => l.host + l.path);

describe("links", () => {
  it("finds addresses, with and without https://, however many", () => {
    expect(hosts("see https://www.Example.com/Page?x=1#y and bit.ly/abc, or example.net!")).toEqual(["example.com/page", "bit.ly/abc", "example.net"]);
    expect(hosts("(https://example.com/a).")).toEqual(["example.com/a"]);
    expect(hosts("https://youtube.com@evil.example.net/x")).toEqual(["evil.example.net/x"]);
    expect(hosts("ｅｘａｍｐｌｅ．ｃｏｍ")).toEqual(["example.com"]);
    expect(hosts("example。com")).toEqual(["example.com"]);
  });

  it("does not take a word, half an address or nothing for a site", () => {
    for (const bad of ["imgur", "", "two words.com", "http://", "."]) expect(siteFrom(bad), bad).toBeNull();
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
});

describe("a message", () => {
  const emote = (text: string): ChatFragment => ({ type: "emote", text, id: "25" }) as unknown as ChatFragment;
  const words = (text: string): ChatFragment => ({ type: "text", text }) as unknown as ChatFragment;

  it("an emote's name is not typed text, and emotes and emoji count together", () => {
    const parts = partsOf("LUL hi LUL 👍🏽👨‍👩‍👧🇬🇧", [emote("LUL"), words(" hi "), emote("LUL"), words(" 👍🏽👨‍👩‍👧🇬🇧")]);
    expect(parts.emotes).toBe(5);
    expect(parts.typed).not.toContain("LUL");
    expect(partsOf("5 stars * #1").emotes).toBe(0);
  });
});
