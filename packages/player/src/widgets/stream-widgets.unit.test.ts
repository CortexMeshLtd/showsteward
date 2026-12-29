import { describe, expect, it } from "vitest";
import { drawnHarness } from "../testing/drawn.js";
import { emoteWall, emotesOf } from "./emote-wall.js";
import { eventList } from "./event-list.js";
import { streamTops } from "./stream-tops.js";

const harness = () => drawnHarness([eventList, streamTops, emoteWall]);

const EVENTS = [
  { id: "e6", kind: "sub", name: "Rookwood", amount: "7 months" },
  { id: "e5", kind: "follow", name: "mossy_owl", amount: "followed" },
  { id: "e4", kind: "gift", name: "alexplays", amount: "5 gift subs" },
  { id: "e3", kind: "cheer", name: "tin_can_tom", amount: "500 bits" },
  { id: "e2", kind: "raid", name: "BlockByBlockBea", amount: "42 raiders" },
  { id: "e1", kind: "donation", name: "DeeDeeBricks", amount: "£5.00" },
];

describe("event list (O-10)", () => {
  it("shows the newest 5 of the kinds switched on, newest at the top or the bottom, and nothing before the first event", () => {
    const h = harness();
    h.place("ev", "event-list", {});
    expect(h.shows("ev")).toBeNull();
    h.place("ev", "event-list", { events: EVENTS });
    expect(h.says("ev").texts.label).toBe("Recent");
    h.timers.advance(3_000);
    expect(h.rows("ev", "event")).toEqual([
      "Rookwood 7 months | sub",
      "mossy_owl followed | follow",
      "alexplays 5 gift subs | gift",
      "tin_can_tom 500 bits | cheer",
      "BlockByBlockBea 42 raiders | raid",
    ]);
    h.place("ev", "event-list", { events: EVENTS, kinds: ["gift", "cheer"], count: 3, newest: "bottom", title: "", amounts: false });
    h.timers.advance(500);
    expect(h.rows("ev", "event")).toEqual(["tin_can_tom | cheer", "alexplays | gift"]);
    expect(h.says("ev")).toMatchObject({ texts: { label: "" }, newest: "bottom" });
    h.place("ev", "event-list", { events: EVENTS, kinds: [] });
    h.timers.advance(500);
    expect(h.shows("ev")).toBeNull();
    h.place("ev", "event-list", { events: EVENTS, count: 11 });
    expect(h.reports.at(-1)).toContain("count must be a whole number from 1 to 10");
  });

  it("lights a new event for 3 seconds while the oldest goes out where it was, and none that the page loads with", () => {
    const h = harness();
    h.place("ev", "event-list", { events: EVENTS.slice(1) });
    const before = h.rows("ev", "event");
    expect(before.at(-1)).toBe("DeeDeeBricks £5.00 | donation");
    const name = '<img src=x onerror="alert(1)">';
    h.place("ev", "event-list", { events: [{ id: "x", kind: "follow", name, amount: "followed" }, ...EVENTS.slice(1)] });
    expect(h.rows("ev", "event")).toEqual([`${name} followed | follow lit`, ...before.slice(0, 4), "DeeDeeBricks £5.00 | donation leaving"]);
    h.timers.advance(400);
    expect(h.rows("ev", "event")).toEqual([`${name} followed | follow lit`, ...before.slice(0, 4)]);
    h.timers.advance(2_600);
    expect(h.rows("ev", "event")[0]).toBe(`${name} followed | follow`);
  });

  it("a name that is covered while its row shows changes in place, and back", () => {
    const h = harness();
    h.place("ev", "event-list", { events: EVENTS });
    const before = h.rows("ev", "event");
    h.place("ev", "event-list", { events: EVENTS.map((e) => (e.id === "e5" ? { ...e, name: "A viewer" } : e)) });
    expect(h.rows("ev", "event")).toEqual(before.map((r) => r.replace("mossy_owl", "A viewer")));
    h.place("ev", "event-list", { events: EVENTS });
    expect(h.rows("ev", "event")).toEqual(before);
  });
});

describe("Top of the stream (O-13)", () => {
  const leaders = { "top-cheerer": { name: "tin_can_tom", amount: "1,500 bits" }, "top-gifter": { name: "alexplays", amount: "10 subs" } };

  it("three rows by default; an empty row says Be the first or is hidden; labels and the title can change", () => {
    const h = harness();
    h.place("tops", "stream-tops", { leaders });
    expect(h.says("tops").texts.label).toBe("Top of the stream");
    expect(h.rows("tops", "row")).toEqual([
      "Top cheerer tin_can_tom 1,500 bits | top-cheerer",
      "Top gifter alexplays 10 subs | top-gifter",
      "Biggest donation Be the first | biggest-donation empty",
    ]);
    h.place("tops", "stream-tops", {
      leaders,
      title: "",
      emptyRows: "hide",
      rows: [
        { kind: "biggest-raid", label: "" },
        { kind: "top-cheerer", label: "Bits champ" },
      ],
    });
    expect(h.rows("tops", "row")).toEqual(["Bits champ tin_can_tom 1,500 bits | top-cheerer"]);
    expect(h.says("tops").texts.label).toBe("");
    h.place("tops", "stream-tops", { rows: [{ kind: "top-gifter" }, { kind: "top-gifter" }] });
    expect(h.reports.at(-1)).toContain("can't be chosen twice");
    h.place("tops", "stream-tops", { rows: [{ kind: "top-gifter", label: "x".repeat(31) }] });
    expect(h.reports.at(-1)).toContain("up to 30 characters");
  });

  it("a new leader lights the row for 3 seconds, one further ahead only its amount; the first draw after a load does neither", () => {
    const h = harness();
    h.place("tops", "stream-tops", { leaders });
    const lit = () => h.rows("tops", "row").map((r) => r.split(" | ")[1]!.split(" ")[1] ?? "");
    expect(lit()).toEqual(["", "", "empty"]);
    h.place("tops", "stream-tops", { leaders: { ...leaders, "top-gifter": { name: "Kettle_Kat", amount: "12 subs" } } });
    expect(lit()).toEqual(["", "lead", "empty"]);
    h.timers.advance(3_000);
    expect(lit()).toEqual(["", "", "empty"]);
    h.place("tops", "stream-tops", { leaders: { ...leaders, "top-gifter": { name: "Kettle_Kat", amount: "13 subs" } } });
    expect(lit()).toEqual(["", "ahead", "empty"]);
  });
});

describe("emote wall (O-12)", () => {
  let seq = 0;
  const line = (userId: string, fragments: unknown[], name = `viewer${userId}`) => ({ id: `m${++seq}`, userId, name, badges: [], action: false, fragments });
  const kappa = { emote: "25", text: "Kappa" };
  const wall = () => {
    const h = harness();
    return { ...h, floating: () => h.items("wall", "emote").length, combo: () => h.items("wall", "combo")[0] };
  };

  it("floats up to 3 emotes a message, each with its picture and its own way up; commands, hidden bots and plain text add none", () => {
    const h = wall();
    h.place("wall", "emote-wall", { hiddenNames: ["Nightbot"], combo: false });
    h.emit("overlay.chat.message", line("1", [kappa, { text: " " }, kappa, kappa, kappa, kappa]));
    expect(h.floating()).toBe(3);
    const ways = h.items("wall", "emote");
    expect(ways[0]).toMatchObject({
      texts: { emote: "Kappa" },
      pieces: { emote: [{ text: "Kappa", picture: "/chat-pictures/e.25", alone: true }] },
      classes: [],
      lives: true,
    });
    expect(new Set(ways.map((e) => e.key)).size).toBe(3);
    for (const { vars } of ways) {
      expect(vars["--left"]).toBeGreaterThanOrEqual(0);
      expect(vars["--left"]).toBeLessThanOrEqual(92);
      expect(vars["--seconds"]).toBeGreaterThanOrEqual(4.25);
      expect(vars["--seconds"]).toBeLessThanOrEqual(5.75);
      expect(vars["--passed"]).toBe(0);
    }
    expect(h.says("wall").vars).toEqual({ "--size": 72 });
    h.emit("overlay.chat.message", line("2", [{ text: "!lurk " }, kappa]));
    h.emit("overlay.chat.message", line("3", [kappa], "nightbot"));
    h.emit("overlay.chat.message", line("4", [{ text: "hello 🎉" }]));
    expect(h.floating()).toBe(3);
    h.place("wall", "emote-wall", { emoji: true, combo: false });
    h.emit("overlay.chat.message", line("4", [{ text: "hello 🎉👩‍🚀" }]));
    expect(h.floating()).toBe(5);
    expect(h.items("wall", "emote").at(-1)?.pieces).toEqual({ emote: [{ text: "👩‍🚀", alone: true, emoji: true }] });
    // HTML that comes on meanwhile is told how far each has got.
    h.timers.advance(1_000);
    h.emit("overlay.chat.message", line("5", [kappa]));
    expect(h.items("wall", "emote").map((e) => e.vars["--passed"])).toEqual([1, 1, 1, 1, 1, 0]);
    h.timers.advance(6_000);
    expect(h.floating()).toBe(0);
    expect(emotesOf({ id: "m", userId: "1", name: "a", badges: [], action: false, fragments: [{ text: "👍🏽 ok" }] }, true).map((e) => e.text)).toEqual(["👍🏽"]);
  });

  it("at most 'max' on screen; a new one waits up to 2 seconds for room, then is skipped", () => {
    const h = wall();
    h.place("wall", "emote-wall", { max: 5, perMessage: 1, combo: false, speed: "fast" });
    for (let i = 0; i < 8; i++) h.emit("overlay.chat.message", line(String(i), [kappa]));
    expect(h.floating()).toBe(5);
    // Fast is 3.2 s (±15%): the first ones go after the waiting ones have waited too long.
    h.timers.advance(2_700);
    h.timers.advance(1_200);
    expect(h.floating()).toBe(0);
    // One sent 2 seconds in has room in time: all five have gone by 3.7 s, and it is up.
    for (let i = 0; i < 5; i++) h.emit("overlay.chat.message", line(String(i), [kappa]));
    h.timers.advance(2_000);
    h.emit("overlay.chat.message", line("5", [kappa]));
    expect(h.floating()).toBe(5);
    h.timers.advance(1_700);
    expect(h.floating()).toBe(1);
    h.timers.advance(4_000);
    expect(h.floating()).toBe(0);
    h.place("wall", "emote-wall", { max: 5, perMessage: 1, combo: false, speed: "slow" });
    for (let i = 0; i < 6; i++) h.emit("overlay.chat.message", line(String(i), [kappa]));
    expect(h.floating()).toBe(5);
    h.place("wall", "emote-wall", { on: false });
    expect(h.floating()).toBe(0);
    h.emit("overlay.chat.message", line("9", [kappa]));
    expect(h.floating()).toBe(0);
  });

  it("3 different people with the same emote in 10 seconds start a combo that counts up and leaves 3 seconds after the last", () => {
    const h = wall();
    h.place("wall", "emote-wall", {});
    const creep = { emote: "emotesv2_abc", text: "creepHug" };
    h.emit("overlay.chat.message", line("1", [creep]));
    h.emit("overlay.chat.message", line("1", [creep]));
    h.emit("overlay.chat.message", line("2", [creep]));
    expect(h.combo()).toBeUndefined();
    h.emit("overlay.chat.message", line("3", [creep]));
    expect(h.combo()).toMatchObject({
      texts: { emote: "creepHug", name: "creepHug", times: "×3", people: "3 people at once" },
      pieces: { emote: [{ picture: "/chat-pictures/e.emotesv2_abc" }] },
      vars: { "--people": 3 },
      classes: [],
    });
    expect(h.items("wall", "emote").map((e) => e.classes)).toEqual([["gathering"], ["gathering"], ["gathering"]]);
    h.timers.advance(500);
    expect(h.floating()).toBe(0);
    h.timers.advance(1_500);
    h.emit("overlay.chat.message", line("4", [creep]));
    expect(h.combo()?.texts.times).toBe("×4");
    h.timers.advance(2_900);
    expect(h.combo()?.classes).toEqual([]);
    h.timers.advance(100);
    expect(h.combo()?.classes).toEqual(["going"]);
    h.timers.advance(500);
    expect(h.shows("wall")).toBeNull();
    h.place("wall", "emote-wall", { comboAt: 21 });
    expect(h.reports.at(-1)).toContain("comboAt must be a whole number from 2 to 20");
  });

  it("a made-up wall for the Studio's previews goes on for as long as it is asked for, with a combo that stays", () => {
    const h = wall();
    h.place("wall", "emote-wall", { sample: { combo: null } });
    expect(h.floating()).toBe(8);
    h.timers.advance(20_000);
    expect(h.floating()).toBe(8);
    h.place("wall", "emote-wall", { sample: { combo: 3 } });
    h.timers.advance(20_000);
    h.place("wall", "emote-wall", { sample: { combo: 5 }, comboLabel: false });
    expect(h.combo()).toMatchObject({ vars: { "--people": 5 }, classes: ["no-label"] });
    h.place("wall", "emote-wall", {});
    expect(h.combo()?.classes).toEqual(["going"]);
    h.timers.advance(500);
    expect(h.shows("wall")).toBeNull();
    expect(h.timers.pending()).toBe(0);
  });
});
