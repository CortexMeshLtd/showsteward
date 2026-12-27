import { MODVIEW_CLOSE } from "@showsteward/protocol/modview";
import { describe, expect, it } from "vitest";
import { readOptions, pathFor, readPath } from "./options.js";
import { closeMeaning, closeTime, liveFor, minutesSeconds, plural, refusedWords, youAre } from "./words.js";

describe("words worked out from values", () => {
  it("counts, levels and times", () => {
    expect(plural(1, "choice", "choices")).toBe("1 choice");
    expect(plural(1200, "choice", "choices")).toBe("1,200 choices");
    expect(youAre("helper")).toBe("you're a Helper");
    expect(youAre("trusted")).toBe("you're Trusted");
    expect(liveFor(0, 6_127_000, false)).toBe("1:42");
    expect(liveFor(0, 6_127_000, true)).toBe("1:42:07");
    expect(minutesSeconds(1120)).toBe("18:40");
    expect(minutesSeconds(3725)).toBe("1:02:05");
  });

  it("names the refusals as MV-02 draws them", () => {
    expect(refusedWords("not-a-mod", "streamer", null, false).title).toBe("You're not a mod in streamer's chat");
    expect(refusedWords("not-given", "streamer", null, false)).toMatchObject({ title: "streamer hasn't given you the mod view", tryAgain: "plain" });
    expect(refusedWords("taken-away", "streamer", null, true).body).toContain("just now");
    expect(refusedWords("taken-away", "streamer", null, false).tryAgain).toBeNull();
  });

  it("reads the relay's close codes and the time in a close's reason", () => {
    expect(closeMeaning(MODVIEW_CLOSE.notGiven)).toEqual({ kind: "refused", refused: "not-given" });
    expect(closeMeaning(MODVIEW_CLOSE.takenAway)).toEqual({ kind: "refused", refused: "taken-away" });
    expect(closeMeaning(MODVIEW_CLOSE.notAMod)).toEqual({ kind: "refused", refused: "no-longer" });
    expect(closeMeaning(MODVIEW_CLOSE.signedOut)).toEqual({ kind: "sign-in" });
    expect(closeMeaning(MODVIEW_CLOSE.replaced)).toEqual({ kind: "replaced" });
    expect(closeMeaning(1006)).toEqual({ kind: "again" });
    expect(closeTime("1700000000000")).toBe(1_700_000_000_000);
    expect(closeTime("replaced")).toBeNull();
    expect(closeTime("17e12")).toBeNull();
  });
});

describe("the page's options and addresses", () => {
  const options = {
    channel: "streamer",
    clientId: "abcdefghijklmnopqrstuvwxyz0123",
    twitchAuthBase: "https://id.twitch.tv",
    twitchApiBase: "https://api.twitch.tv",
    redirectUri: "https://relay.example/mods/",
  };

  it("reads the options with zod, and refuses rather than cleans", () => {
    expect(readOptions(JSON.stringify(options))).toEqual(options);
    expect(readOptions(JSON.stringify({ ...options, extra: 1 }))).toBeNull();
    expect(readOptions(JSON.stringify({ ...options, twitchApiBase: "not a url" }))).toBeNull();
    expect(readOptions("")).toBeNull();
    expect(readOptions("{")).toBeNull();
  });

  it("reads and writes /mods addresses", () => {
    expect(readPath("/mods")).toEqual({ channel: null, area: null });
    expect(readPath("/mods/Streamer/chat")).toEqual({ channel: "streamer", area: "chat" });
    expect(readPath("/mods/not-a-login/chat")).toEqual({ channel: null, area: null });
    expect(readPath("/mods/streamer/CHAT")).toEqual({ channel: "streamer", area: null });
    expect(pathFor({ channel: "streamer", area: "home" })).toBe("/mods/streamer");
    expect(pathFor({ channel: "streamer", area: "live" })).toBe("/mods/streamer/live");
    expect(pathFor({ channel: null, area: "live" })).toBe("/mods");
  });
});
