import { describe, expect, it } from "vitest";
import type { ActivityEntry, ModClash, ModHere, ModRaidSuggestion, ModUnmuteAsk, ModViewState, MvChannel } from "@showsteward/protocol";
import {
  answeredByRaid,
  channelAction,
  channelLine,
  channelRows,
  channelTone,
  clashToAsk,
  clashWords,
  dayAndTime,
  hereLine,
  hereRows,
  howLong,
  modLineLook,
  modsHereWords,
  raidCards,
  unmuteWords,
  whenWords,
  wordsAfterName,
} from "./dash-format.js";

const at = (text: string): number => new Date(text).getTime();
const NOW = at("2026-12-22T21:00:00");

const here = (userId: string, name: string, device: ModHere["device"], minutesAgo: number, level: ModHere["level"] = "trusted"): ModHere => ({
  userId,
  login: name.toLowerCase(),
  name,
  level,
  device,
  since: NOW - minutesAgo * 60_000,
});
const channel = (login: string, more: Partial<MvChannel> = {}): MvChannel => ({
  userId: String(login.length),
  login,
  name: login,
  level: "trusted",
  live: false,
  appOn: true,
  held: 0,
  ...more,
});

describe("D-49: mods on the mod view now", () => {
  const two = [here("1", "PixelWarden", "phone", 48), here("1", "PixelWarden", "computer", 5), here("2", "Rookwood", "computer", 12, "helper")];

  it("says it as drawn: the chip, its title, and each row", () => {
    expect(modsHereWords(2)).toEqual({ label: "mods here", title: "2 mods on the mod view" });
    expect(modsHereWords(1)).toEqual({ label: "mod here", title: "1 mod on the mod view" });
    expect(hereLine(two[0]!, NOW)).toBe("Trusted · phone · 48 min");
    expect(hereLine(here("3", "Kettle", "showsteward", 72, "custom"), NOW)).toBe("Custom · ShowSteward · 1 h 12 min");
    expect(howLong(10_000)).toBe("1 min");
    expect(howLong(120 * 60_000)).toBe("2 h");
    expect(hereRows(two).map((h) => `${h.name} ${h.device}`)).toEqual(["PixelWarden phone", "Rookwood computer", "PixelWarden computer"]);
  });
});

describe("D-50: a mod's line in Activity", () => {
  it("offers Undo until it is undone, and a held change doesn't say the mod's name twice", () => {
    const line = (more: Partial<NonNullable<ActivityEntry["mod"]>>) =>
      modLineLook({
        mod: { by: { login: "pixelwarden", name: "PixelWarden" }, how: "mod view", undoId: "u1", undone: false, open: null, target: null, ...more },
      });
    expect(line({})?.button).toEqual({ kind: "undo", undoId: "u1" });
    expect(line({ undone: true })).toMatchObject({ who: "PixelWarden", button: null });
    expect(line({ undoId: null, items: [] })).toMatchObject({ kind: "held", who: null });
  });
});

describe("D-51: the clash question", () => {
  it("says when each of us changed it", () => {
    const clash = { mod: { name: "Rookwood" }, yours: { at: at("2026-12-22T09:40:00") }, theirs: { at: at("2026-12-21T23:52:00") } } as ModClash;
    expect(clashWords(clash, NOW)).toMatchObject({ yours: { when: "Today 09:40" }, theirs: { when: "Held yesterday 23:52" } });
  });

  it("isn't asked again in another window once one has asked it", () => {
    const clashes = [true, false].map((asked) => ({ id: String(asked), asked, until: NOW + 1 }));
    expect(clashToAsk({ on: true, clashes } as unknown as ModViewState, NOW)).toMatchObject({ id: "false" });
  });

  it("says when in plain words", () => {
    expect(whenWords(at("2026-12-22T15:00:00"), NOW)).toBe("this afternoon");
    expect(whenWords(at("2026-12-22T20:00:00"), NOW)).toBe("this evening");
    expect(whenWords(at("2026-12-21T20:00:00"), NOW)).toBe("yesterday");
    expect(whenWords(at("2026-12-20T20:00:00"), NOW)).toBe("on 20 December");
    expect(dayAndTime(at("2026-12-20T23:52:00"), NOW)).toBe("20 Dec 23:52");
  });
});

describe("D-52: raid suggestions", () => {
  const raid = { id: "b", channel: { login: "blockbyblockbea" }, at: NOW } as ModRaidSuggestion;

  it("are answered by a raid however its name is typed, and none show while the mod view is off", () => {
    expect(answeredByRaid([raid], "BlockByBlockBea")).toEqual([raid]);
    expect([true, false].map((on) => raidCards({ on, raidSuggestions: [raid] } as unknown as ModViewState))).toEqual([[raid], []]);
  });
});

describe("MV-20: a mod's question to unmute", () => {
  it("names what viewers would hear: only the streamer's own microphone is theirs", () => {
    const words = (mic: boolean) => unmuteWords({ by: { name: "Rookwood" }, sound: { name: "Guest", mic } } as ModUnmuteAsk);
    expect(words(true)).toMatchObject({ title: "Rookwood asks to unmute your microphone" });
    expect(words(false)).toEqual({ title: "Rookwood asks to unmute Guest", text: "Viewers will hear it as soon as you say yes." });
  });
});

describe("D-53 and MV-18: channels you mod for", () => {
  const list = [
    channel("pixel_patch", { appOn: false, level: "helper" }),
    channel("slowbuildsam", { live: true, level: "custom" }),
    channel("comedymonkey", { live: true, held: 2 }),
  ];

  it("lists live ones first, with what waits, and Open or Prepare", () => {
    expect(channelRows(list).map((c) => c.login)).toEqual(["comedymonkey", "slowbuildsam", "pixel_patch"]);
    expect(channelLine(list[0]!)).toBe("Offline · their ShowSteward is closed");
    expect(channelLine(list[2]!)).toBe("Live · 2 changes of yours waiting");
    expect(channelAction(list[0]!)).toBe("Prepare");
    expect(channelAction(list[2]!)).toBe("Open");
  });
});

describe("MV-18: a channel's own colour", () => {
  it("is the same each time, and three channels don't share one", () => {
    expect(channelTone("comedymonkey")).toBe(channelTone("ComedyMonkey"));
    expect(new Set(["comedymonkey", "slowbuildsam", "pixel_patch"].map(channelTone)).size).toBe(3);
  });
});

describe("wordsAfterName", () => {
  const w = (text: string, bold = false) => ({ text, bold });
  it("takes out the mod's name the dashboard draws itself, and the space after it", () => {
    expect(wordsAfterName([w("Rookwood", true), w(" added quote "), w("#4", true)], "Rookwood")).toEqual([w("added quote "), w("#4", true)]);
    expect(wordsAfterName([w("Rookwood", true), w(" "), w("banned "), w("x", true)], "Rookwood")).toEqual([w("banned "), w("x", true)]);
  });
  it("leaves other words as they are", () => {
    const words = [w("Rookwood", true), w(" added a quote")];
    expect(wordsAfterName(words, null)).toBe(words);
    expect(wordsAfterName(words, "PixelWarden")).toBe(words);
    expect(wordsAfterName([w("Rookwood"), w(" added")], "Rookwood")).toEqual([w("Rookwood"), w(" added")]);
  });
});
