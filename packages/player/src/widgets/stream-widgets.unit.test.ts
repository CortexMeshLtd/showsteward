import { describe, expect, it } from "vitest";
import { widgetHarness, type FakeElement } from "../testing/fake-dom.js";
import { emoteWall, emotesOf } from "./emote-wall.js";
import { eventList } from "./event-list.js";
import { streamTops } from "./stream-tops.js";

const harness = () => widgetHarness([eventList, streamTops, emoteWall]);

const EVENTS = [
  { id: "e6", kind: "sub", name: "Rookwood", amount: "7 months" },
  { id: "e5", kind: "follow", name: "mossy_owl", amount: "followed" },
  { id: "e4", kind: "gift", name: "alexplays", amount: "5 gift subs" },
  { id: "e3", kind: "cheer", name: "tin_can_tom", amount: "500 bits" },
  { id: "e2", kind: "raid", name: "BlockByBlockBea", amount: "42 raiders" },
  { id: "e1", kind: "donation", name: "DeeDeeBricks", amount: "£5.00" },
];

const rowsOf = (root: FakeElement) =>
  root
    .find("ss-events__row")
    .map((li) => `${li.dataset.kind}:${li.one("ss-events__name")?.textContent}${li.classList.contains("is-leaving") ? " (leaving)" : ""}`);

describe("event list (O-10)", () => {
  it("shows the newest 5 of the kinds switched on, newest at the top or the bottom, and nothing before the first event", () => {
    const h = harness();
    h.place("ev", "event-list", { look: "neon" });
    const root = h.root("ev");
    expect(root.one("ss-card")?.hidden).toBe(true);
    h.place("ev", "event-list", { events: EVENTS, look: "neon" });
    expect(rowsOf(root)).toEqual(["sub:Rookwood", "follow:mossy_owl", "gift:alexplays", "cheer:tin_can_tom", "raid:BlockByBlockBea"]);
    expect(root.one("ss-card__label")?.textContent).toBe("Recent");
    expect(root.dataset.look).toBe("neon");
    h.place("ev", "event-list", { events: EVENTS, kinds: ["gift", "cheer"], count: 3, newest: "bottom", title: "" });
    h.timers.advance(500);
    expect(rowsOf(root)).toEqual(["cheer:tin_can_tom", "gift:alexplays"]);
    expect(root.one("ss-card__label")?.hidden).toBe(true);
    h.place("ev", "event-list", { events: EVENTS, kinds: [] });
    h.timers.advance(500);
    expect(root.one("ss-card")?.hidden).toBe(true);
    h.place("ev", "event-list", { events: EVENTS, count: 11 });
    expect(h.reports.at(-1)).toContain("count must be a whole number from 1 to 10");
  });

  it("a new event slides in with the accent for 3 seconds while the oldest fades out; names are text", () => {
    const h = harness();
    h.place("ev", "event-list", { events: EVENTS.slice(1) });
    const root = h.root("ev");
    expect(root.find("is-new")).toHaveLength(0);
    // Rows already there are not touched: moving one starts its animation, or its fade, again.
    const moved: string[] = [];
    for (const li of root.find("ss-events__row")) {
      const remove = li.remove.bind(li);
      li.remove = () => {
        moved.push(li.dataset.kind!);
        remove();
      };
    }
    h.place("ev", "event-list", { events: [{ id: "x", kind: "follow", name: '<img src=x onerror="alert(1)">', amount: "followed" }, ...EVENTS.slice(1)] });
    expect(rowsOf(root)[0]).toBe('follow:<img src=x onerror="alert(1)">');
    expect(root.find("is-new")).toHaveLength(1);
    expect(rowsOf(root).at(-1)).toBe("donation:DeeDeeBricks (leaving)");
    expect(moved).toEqual([]);
    h.timers.advance(400);
    expect(rowsOf(root)).toHaveLength(5);
    h.timers.advance(2_600);
    expect(root.find("is-new")).toHaveLength(0);
    h.place("ev", "event-list", { events: EVENTS, amounts: false });
    expect(root.dataset.amounts).toBe("off");
  });

  it("a name that is covered while its row shows changes in place, and back", () => {
    const h = harness();
    h.place("ev", "event-list", { events: EVENTS });
    const root = h.root("ev");
    h.place("ev", "event-list", { events: EVENTS.map((e) => (e.id === "e5" ? { ...e, name: "A viewer" } : e)) });
    expect(rowsOf(root)).toEqual(["sub:Rookwood", "follow:A viewer", "gift:alexplays", "cheer:tin_can_tom", "raid:BlockByBlockBea"]);
    expect(root.find("is-new")).toHaveLength(0);
    h.place("ev", "event-list", { events: EVENTS });
    expect(rowsOf(root)[1]).toBe("follow:mossy_owl");
  });
});

describe("Top of the stream (O-13)", () => {
  const leaders = { "top-cheerer": { name: "tin_can_tom", amount: "1,500 bits" }, "top-gifter": { name: "alexplays", amount: "10 subs" } };

  it("three rows by default; an empty row says Be the first or is hidden; labels and the title can change", () => {
    const h = harness();
    h.place("tops", "stream-tops", { leaders });
    const root = h.root("tops");
    const rows = () =>
      root
        .find("ss-tops__row")
        .map((r) =>
          r.hidden ? "-" : `${r.one("ss-tops__label")?.textContent}|${r.one("ss-tops__name")?.textContent}|${r.one("ss-tops__amount")?.textContent}`,
        );
    expect(root.one("ss-card__label")?.textContent).toBe("Top of the stream");
    expect(rows()).toEqual(["Top cheerer|tin_can_tom|1,500 bits", "Top gifter|alexplays|10 subs", "Biggest donation|Be the first|"]);
    h.place("tops", "stream-tops", {
      leaders,
      title: "",
      emptyRows: "hide",
      rows: [
        { kind: "biggest-raid", label: "" },
        { kind: "top-cheerer", label: "Bits champ" },
      ],
    });
    expect(rows()).toEqual(["-", "Bits champ|tin_can_tom|1,500 bits"]);
    expect(root.one("ss-card__label")?.hidden).toBe(true);
    h.place("tops", "stream-tops", { rows: [{ kind: "top-gifter" }, { kind: "top-gifter" }] });
    expect(h.reports.at(-1)).toContain("can't be chosen twice");
    h.place("tops", "stream-tops", { rows: [{ kind: "top-gifter", label: "x".repeat(31) }] });
    expect(h.reports.at(-1)).toContain("up to 30 characters");
  });

  it("a new leader lights the row for 3 seconds; the first draw after a load does not", () => {
    const h = harness();
    h.place("tops", "stream-tops", { leaders });
    const root = h.root("tops");
    const lit = () => root.find("ss-tops__row").map((r) => (r.classList.contains("is-lead") ? "lead" : r.classList.contains("is-bump") ? "bump" : ""));
    expect(lit()).toEqual(["", "", ""]);
    h.place("tops", "stream-tops", { leaders: { ...leaders, "top-gifter": { name: "Kettle_Kat", amount: "12 subs" } } });
    expect(lit()).toEqual(["", "lead", ""]);
    h.timers.advance(3_000);
    expect(lit()).toEqual(["", "", ""]);
    h.place("tops", "stream-tops", { leaders: { ...leaders, "top-gifter": { name: "Kettle_Kat", amount: "13 subs" } } });
    expect(lit()).toEqual(["", "bump", ""]);
  });
});

describe("emote wall (O-12)", () => {
  let seq = 0;
  const line = (userId: string, fragments: unknown[], name = `viewer${userId}`) => ({ id: `m${++seq}`, userId, name, badges: [], action: false, fragments });
  const kappa = { emote: "25", text: "Kappa" };
  const floating = (root: FakeElement) => root.find("ss-ewall__emote").length;

  it("floats up to 3 emotes a message as Twitch's pictures; commands, hidden bots and plain text add none", () => {
    const h = harness();
    h.place("wall", "emote-wall", { hiddenNames: ["Nightbot"], combo: false });
    const root = h.root("wall");
    h.emit("overlay.chat.message", line("1", [kappa, { text: " " }, kappa, kappa, kappa, kappa]));
    expect(floating(root)).toBe(3);
    expect(root.one("ss-ewall__img")?.src).toBe("https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0");
    h.emit("overlay.chat.message", line("2", [{ text: "!lurk " }, kappa]));
    h.emit("overlay.chat.message", line("3", [kappa], "nightbot"));
    h.emit("overlay.chat.message", line("4", [{ text: "hello 🎉" }]));
    expect(floating(root)).toBe(3);
    h.place("wall", "emote-wall", { emoji: true, combo: false });
    h.emit("overlay.chat.message", line("4", [{ text: "hello 🎉👩‍🚀" }]));
    expect(floating(root)).toBe(5);
    // A picture that will not load becomes a tile with the emote's name.
    const img = root.one("ss-ewall__img")!;
    img.dispatch("error");
    expect(root.find("ss-ewall__emote").some((e) => e.dataset.kind === "tile" && e.textContent === "Kappa")).toBe(true);
    h.timers.advance(6_000);
    expect(floating(root)).toBe(0);
    expect(emotesOf({ id: "m", userId: "1", name: "a", badges: [], action: false, fragments: [{ text: "👍🏽 ok" }] }, true).map((e) => e.text)).toEqual(["👍🏽"]);
  });

  it("at most 'max' on screen; a new one waits up to 2 seconds for room, then is skipped", () => {
    const h = harness();
    h.place("wall", "emote-wall", { max: 5, perMessage: 1, combo: false, speed: "fast" });
    const root = h.root("wall");
    for (let i = 0; i < 8; i++) h.emit("overlay.chat.message", line(String(i), [kappa]));
    expect(floating(root)).toBe(5);
    // Fast is 3.2 s (±15%): the first ones go after the waiting ones have waited too long.
    h.timers.advance(2_700);
    h.timers.advance(1_200);
    expect(floating(root)).toBe(0);
    // One sent 2 seconds in has room in time: all five have gone by 3.7 s, and it is up.
    for (let i = 0; i < 5; i++) h.emit("overlay.chat.message", line(String(i), [kappa]));
    h.timers.advance(2_000);
    h.emit("overlay.chat.message", line("5", [kappa]));
    expect(floating(root)).toBe(5);
    h.timers.advance(1_700);
    expect(floating(root)).toBe(1);
    h.timers.advance(4_000);
    expect(floating(root)).toBe(0);
    h.place("wall", "emote-wall", { max: 5, perMessage: 1, combo: false, speed: "slow" });
    for (let i = 0; i < 6; i++) h.emit("overlay.chat.message", line(String(i), [kappa]));
    expect(floating(root)).toBe(5);
    h.place("wall", "emote-wall", { on: false });
    expect(floating(root)).toBe(0);
    h.emit("overlay.chat.message", line("9", [kappa]));
    expect(floating(root)).toBe(0);
  });

  it("3 different people with the same emote in 10 seconds start a combo that counts up and leaves 3 seconds after the last", () => {
    const h = harness();
    h.place("wall", "emote-wall", {});
    const root = h.root("wall");
    const burst = root.one("ss-ewall__combo")!;
    const creep = { emote: "emotesv2_abc", text: "creepHug" };
    h.emit("overlay.chat.message", line("1", [creep]));
    h.emit("overlay.chat.message", line("1", [creep]));
    h.emit("overlay.chat.message", line("2", [creep]));
    expect(burst.hidden).toBe(true);
    h.emit("overlay.chat.message", line("3", [creep]));
    expect(burst.hidden).toBe(false);
    expect(root.one("ss-ewall__label")?.textContent).toBe("creepHug×33 people at once");
    expect(root.find("is-gathering").length).toBe(3);
    h.timers.advance(2_000);
    h.emit("overlay.chat.message", line("4", [creep]));
    expect(root.one("ss-ewall__times")?.textContent).toBe("×4");
    h.timers.advance(2_900);
    expect(burst.hidden).toBe(false);
    h.timers.advance(100);
    expect(burst.classList.contains("is-leaving")).toBe(true);
    h.timers.advance(500);
    expect(burst.hidden).toBe(true);
    h.place("wall", "emote-wall", { comboAt: 21 });
    expect(h.reports.at(-1)).toContain("comboAt must be a whole number from 2 to 20");
  });
});
