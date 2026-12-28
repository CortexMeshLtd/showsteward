import { describe, expect, it } from "vitest";
import type { ActivityEntry, ModClash, ModHere, ModRaidSuggestion, ModViewState, MvChannel } from "@showsteward/protocol";
import {
  answeredByRaid,
  anyLive,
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
  moddingWords,
  modsHere,
  modsHereCount,
  modsHereWords,
  openRoute,
  raidCards,
  raidLine,
  refusalWords,
  showShield,
  suggestsWords,
  whenWords,
  windowTopWords,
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
const suggestion = (id: string, login: string, minutesAgo: number): ModRaidSuggestion => ({
  id,
  by: { userId: "1", login: "pixelwarden", name: "PixelWarden" },
  channel: {
    userId: "9",
    login,
    name: login === "blockbyblockbea" ? "BlockByBlockBea" : login,
    game: "Minecraft",
    viewers: 212,
    raidedYou: "raided you in May",
  },
  at: NOW - minutesAgo * 60_000,
});
const clash = (more: Partial<ModClash> = {}): ModClash => ({
  id: "00000000-0000-4000-8000-000000000001",
  mod: { userId: "2", login: "rookwood", name: "Rookwood" },
  what: "the wheel What to play next",
  yours: { at: at("2026-12-22T09:40:00"), words: "Minecraft, Stardew, Tetris, Peak, Lethal Company" },
  theirs: { at: at("2026-12-21T23:52:00"), words: "Minecraft, Stardew, Peak" },
  until: NOW + 7 * 24 * 60 * 60_000,
  asked: false,
  ...more,
});
const state = (more: Partial<ModViewState> = {}): ModViewState => ({
  on: true,
  ready: true,
  relay: "connected",
  relayWords: null,
  link: null,
  twitch: "ok",
  mods: [],
  modsReadAt: null,
  here: [],
  clashes: [],
  raidSuggestions: [],
  channels: { asked: true, channels: [], open: [] },
  ...more,
});

describe("D-49: mods on the mod view now", () => {
  const two = [here("1", "PixelWarden", "phone", 48), here("1", "PixelWarden", "computer", 5), here("2", "Rookwood", "computer", 12, "helper")];

  it("counts each mod once, whatever they use, and shows nobody while the mod view is off", () => {
    expect(modsHereCount(modsHere(state({ here: two })))).toBe(2);
    expect(modsHere(state({ on: false, here: two }))).toEqual([]);
    expect(modsHere(null)).toEqual([]);
  });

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

describe("D-50 and D-51: a mod's line in Activity", () => {
  const mod = (more: Partial<NonNullable<ActivityEntry["mod"]>> = {}): Pick<ActivityEntry, "mod"> => ({
    mod: { by: { login: "pixelwarden", name: "PixelWarden" }, how: "mod view", undoId: "u1", undone: false, open: null, target: null, ...more },
  });

  it("puts the mod's name first and offers Undo while it can be put back", () => {
    expect(modLineLook(mod())).toEqual({ kind: "line", who: "PixelWarden", how: "mod view", button: { kind: "undo", undoId: "u1" }, undone: false });
    expect(modLineLook(mod({ how: "mod view, on Twitch as PixelWarden" }))?.how).toBe("mod view, on Twitch as PixelWarden");
  });

  it("offers the line's own button when there is no Undo, and nothing once undone", () => {
    expect(modLineLook(mod({ undoId: null, open: "shield-off" }))?.button).toEqual({ kind: "open", open: "shield-off", target: null, label: "Turn off" });
    expect(modLineLook(mod({ undoId: null, open: "raid", target: "s1" }))?.button).toMatchObject({ label: "Open", target: "s1" });
    expect(modLineLook(mod({ undoId: null, open: "clash" }))?.button).toMatchObject({ label: "Choose" });
    expect(modLineLook(mod({ undoId: null, open: null }))?.button).toBeNull();
    expect(modLineLook(mod({ undone: true }))).toMatchObject({ button: null, undone: true });
    expect(modLineLook({})).toBeNull();
  });

  it("draws held changes as the Core words them, without the name again", () => {
    const held = modLineLook(mod({ how: "", undoId: null, items: [] }));
    expect(held).toMatchObject({ kind: "held", who: null, how: null });
  });

  it("shows Undo's refusal as the Core says it, and opens the wheel it is about", () => {
    expect(
      refusalWords("Punishments has changed again since\nRookwood changed it at 20:55. Undo would lose that too, so open the wheel to change it by hand."),
    ).toEqual({
      title: "Punishments has changed again since",
      text: "Rookwood changed it at 20:55. Undo would lose that too, so open the wheel to change it by hand.",
    });
    expect(refusalWords("Nothing to put back")).toEqual({ title: "Nothing to put back", text: null });
    expect(refusalWords(null).title).toBe("That wasn't put back");
    expect(openRoute("wheel", "w1")).toBe("#wheels/w1");
    expect(openRoute("wheel", null)).toBe("#wheels");
    expect(openRoute("note", "v1")).toBeNull();
  });
});

describe("D-51: the clash question", () => {
  it("asks the first not asked yet and not past its time", () => {
    expect(clashToAsk(state({ clashes: [clash({ asked: true }), clash({ id: "00000000-0000-4000-8000-000000000002" })] }), NOW)?.id).toBe(
      "00000000-0000-4000-8000-000000000002",
    );
    expect(clashToAsk(state({ clashes: [clash({ until: NOW - 1 })] }), NOW)).toBeNull();
    expect(clashToAsk(null, NOW)).toBeNull();
  });

  it("words it as drawn, with both sides", () => {
    const words = clashWords(clash(), NOW);
    expect(words.title).toBe("Rookwood changed something you changed too");
    expect(`${words.before}${words.what}${words.after}`).toBe(
      "While ShowSteward was closed, Rookwood changed the wheel What to play next. You had changed it this morning, after their copy was made. Which do you want?",
    );
    expect(words.yours).toEqual({ head: "Yours, now", when: "Today 09:40", words: "Minecraft, Stardew, Tetris, Peak, Lethal Company" });
    expect(words.theirs).toEqual({ head: "Rookwood's", when: "Held yesterday 23:52", words: "Minecraft, Stardew, Peak" });
    expect(words.use).toBe("Use Rookwood's");
    expect(words.footer).toBe("Rookwood sees which you chose, on their page.");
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
  const four = [suggestion("a", "one", 4), suggestion("b", "blockbyblockbea", 1), suggestion("c", "three", 3), suggestion("d", "four", 2)];

  it("shows at most three cards, newest first, and none while the mod view is off", () => {
    expect(raidCards(state({ raidSuggestions: four })).map((s) => s.id)).toEqual(["b", "d", "c"]);
    expect(raidCards(state({ on: false, raidSuggestions: four }))).toEqual([]);
  });

  it("words a card as drawn", () => {
    expect(suggestsWords(four[1]!)).toBe("PixelWarden suggests a raid");
    expect(raidLine(four[1]!)).toBe("Minecraft · 212 watching · raided you in May");
    expect(raidLine({ ...four[1]!, channel: { ...four[1]!.channel, game: "", raidedYou: null } })).toBe("212 watching");
  });

  it("finds the suggestions a raid answers", () => {
    expect(answeredByRaid(four, "BlockByBlockBea").map((s) => s.id)).toEqual(["b"]);
  });
});

describe("D-53 and MV-18: channels you mod for", () => {
  const list = [
    channel("pixel_patch", { appOn: false, level: "helper" }),
    channel("slowbuildsam", { live: true, level: "custom" }),
    channel("comedymonkey", { live: true, held: 2 }),
  ];

  it("shows the shield only when a channel gave the mod view, green while one is live", () => {
    expect(showShield(state())).toBe(false);
    expect(showShield(state({ channels: { asked: false, channels: [list[0]!], open: [] } }))).toBe(true);
    // Somebody chose this account, and Twitch hasn't been asked which channels it mods for: the shield is where that is asked.
    expect(showShield(state({ channels: { asked: false, channels: [], unchecked: true, open: [] } }))).toBe(true);
    expect(anyLive(state({ channels: { asked: true, channels: [list[0]!], open: [] } }))).toBe(false);
    expect(anyLive(state({ channels: { asked: true, channels: list, open: [] } }))).toBe(true);
  });

  it("lists live ones first, with what waits, and Open or Prepare", () => {
    expect(channelRows(list).map((c) => c.login)).toEqual(["comedymonkey", "slowbuildsam", "pixel_patch"]);
    expect(channelLine(list[0]!)).toBe("Offline · their ShowSteward is closed");
    expect(channelLine(list[2]!)).toBe("Live · 2 changes of yours waiting");
    expect(channelAction(list[0]!)).toBe("Prepare");
    expect(channelAction(list[2]!)).toBe("Open");
  });

  it("says which windows are open", () => {
    expect(moddingWords([], list)).toBeNull();
    expect(moddingWords(["comedymonkey"], list)).toBe("Modding comedymonkey");
    expect(moddingWords(["comedymonkey", "slowbuildsam"], list)).toBe("Modding 2 channels");
  });

  it("gives each channel one colour, and the window's top its words", () => {
    expect(channelTone("comedymonkey")).toBe(channelTone("ComedyMonkey"));
    expect(channelTone("comedymonkey")).toBeGreaterThanOrEqual(0);
    expect(channelTone("comedymonkey")).toBeLessThan(6);
    // Six colours, so two channels can share one, but these three don't.
    expect(new Set(["comedymonkey", "slowbuildsam", "pixel_patch"].map(channelTone)).size).toBe(3);
    expect(windowTopWords("trusted", true)).toBe("You're Trusted here. You're live yourself: your own stream carries on in your dashboard.");
    expect(windowTopWords("helper", false)).toBe("You're Helper here.");
    expect(windowTopWords(null, false)).toBe("Chat sent here goes to their chat as you.");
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
