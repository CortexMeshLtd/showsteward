import type { AlertLookState, LookPlace, LookSummary, OwnTheme } from "@showsteward/protocol";
import { LOOK_TYPES, lookPlaceKey, OVERLAY_THEMES } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { htmlCount, htmlStep, navGroups, oneName, onesOf, placedWidgets, placeName, placesAbove, type PlacedWidget } from "./theme-places.js";
import { startCards } from "./theme-start-format.js";

const widget = (id: string, type: PlacedWidget["type"], name: string): PlacedWidget => ({ id, type, name, layout: "main", width: 400, height: 80, props: {} });
const WIDGETS = [
  widget("nether", "goal", "Goal: Nether fund"),
  widget("chat", "chat", "Chat"),
  widget("wool", "goal", "Goal: Wool"),
  widget("deaths", "counter", "Counter: Deaths"),
];
const ALERTS = {
  alerts: [
    {
      ...{ id: "cheer", type: "cheer", name: "Cheer alert", label: "Cheer", hasCard: true },
      variations: [
        { number: 2, words: "1,000 or more", hasCard: true },
        { number: 3, words: "a video", hasCard: false },
      ],
    },
    { id: "raid", type: "raid", name: "Raid alert", label: "Raid", hasCard: false, variations: [] },
  ],
} as unknown as Pick<AlertLookState, "alerts">;
const nether: LookPlace = { kind: "widget", type: "goal", widget: "nether" };
const cheer: LookPlace = { kind: "alert", alert: "cheer", variation: null };
const big: LookPlace = { ...cheer, variation: 2 };

describe("where HTML goes in a theme (S-O75)", () => {
  it("follows the alert, the kind and then the built-in one", () => {
    expect(placesAbove(big).map(lookPlaceKey)).toEqual(["alert/cheer", "alert"]);
    expect(placesAbove(cheer).map(lookPlaceKey)).toEqual(["alert"]);
    expect(placesAbove(nether).map(lookPlaceKey)).toEqual(["goal"]);
    expect(placesAbove({ kind: "type", type: "goal" })).toEqual([]);
  });

  it("offers each widget of the kind, and the alerts that have a card", () => {
    expect(onesOf("goal", WIDGETS, ALERTS).map((o) => o.name)).toEqual(["Nether fund", "Wool"]);
    expect(onesOf("alert", WIDGETS, ALERTS).map((o) => [o.name, lookPlaceKey(o.place)])).toEqual([
      ["Cheer", "alert/cheer"],
      ["Cheer, 1,000 or more", "alert/cheer/2"],
    ]);
    // Every sound has the same small alert, and every command and reward the same name tag.
    for (const type of ["sound-alert", "name-tag", "replay"] as const) expect(onesOf(type, WIDGETS, ALERTS)).toEqual([]);
  });

  it("is called by its kind and its own name, and says when what it was for has gone", () => {
    const name = (place: LookPlace) => placeName(place, oneName(place, WIDGETS, ALERTS));
    expect([{ kind: "type", type: "goal" } as const, nether, big].map(name)).toEqual(["Goal bar", "Goal bar: Nether fund", "Alert card: Cheer, 1,000 or more"]);
    expect(name({ kind: "widget", type: "chat", widget: "chat" })).toBe("Chat");
    // One whose animation has no card any more still has its name.
    expect(oneName({ kind: "alert", alert: "raid", variation: null }, WIDGETS, ALERTS)).toBe("Raid");
    expect(oneName({ ...nether, widget: "gone" }, WIDGETS, ALERTS)).toBe("A deleted widget");
    expect(oneName({ ...cheer, alert: "gone" }, WIDGETS, ALERTS)).toBe("A deleted alert");
    expect([htmlStep(nether, "Nether fund"), htmlStep({ kind: "type", type: "goal" }, "Goal bar")]).toEqual([
      "the HTML of Nether fund",
      "the HTML of goal bars",
    ]);
  });

  it("lists every kind once, those on the overlay first, and one of them under its kind", () => {
    const groups = navGroups(WIDGETS, ALERTS, [nether, big]);
    expect(groups.map((g) => g.heading)).toEqual(["Parts", "Widgets on your overlay", "Other widgets"]);
    expect(groups[0]!.items.map((i) => i.label)).toEqual(["Alert card", "Sound alert", "Chat", "Now playing", "Name tag", "Instant replay"]);
    expect(groups[1]!.items.map((i) => [i.label, i.ones.map((o) => o.name)])).toEqual([
      ["Goal bar", ["Nether fund"]],
      ["Counter", []],
    ]);
    expect(groups[0]!.items[0]!.ones.map((o) => o.name)).toEqual(["Cheer, 1,000 or more"]);
    const all = groups.flatMap((g) => g.items.map((i) => lookPlaceKey(i.at)));
    expect([...all].sort()).toEqual([...LOOK_TYPES].sort());
    expect(new Set(all).size).toBe(all.length);
    // Nothing is on an empty overlay, so there is no heading for it.
    expect(navGroups([], null, []).map((g) => g.heading)).toEqual(["Parts", "Other widgets"]);
  });

  it("finds each widget in every layout once, and names the layout when there are two", async () => {
    const lists: Record<string, object[]> = {
      main: [
        { id: "nether", type: "goal", width: 1, height: 1, props: { label: "Nether fund" } },
        { id: "pic", type: "image", width: 1, height: 1, props: {} },
      ],
      chatting: [{ id: "nether", type: "goal", width: 2, height: 2, props: {} }],
    };
    const layouts = [
      { id: "main", name: "Gameplay" },
      { id: "chatting", name: "Just chatting" },
    ];
    const request = (method: string, params: { layout?: string }): Promise<unknown> =>
      Promise.resolve(method === "overlayLayouts.get" ? { layouts } : { widgets: lists[params.layout!] });
    const found = await placedWidgets({ request } as never);
    expect(found.map((w) => [w.id, w.layout, w.width])).toEqual([
      ["nether", "main", 1],
      ["pic", "main", 1],
    ]);
    expect(found[0]!.name).toMatch(/ in Gameplay$/);
  });

  it("counts on the theme's card what has HTML of its own", () => {
    const count = (theme: Pick<OwnTheme, "looks" | "ones">) => htmlCount(theme);
    expect(count({})).toBeNull();
    expect(count({ looks: { alert: "look-a" } })).toBe("Alerts with their own HTML");
    expect(count({ looks: { goal: "look-a" } })).toBe("1 widget with its own HTML");
    expect(count({ looks: { goal: "look-a" }, ones: { widgets: { nether: "look-b" }, alerts: {} } })).toBe("2 widgets with their own HTML");
    expect(count({ looks: { goal: "look-a", alert: "look-b" } })).toBe("2 parts with their own HTML");
    expect(count({ looks: { "sound-alert": "look-a" } })).toBe("Sound alert with its own HTML");
    expect(count({ looks: { "sound-alert": "look-a", alert: "look-b" } })).toBe("Alerts and the sound alert with their own HTML");
    expect(count({ looks: { "sound-alert": "look-a", goal: "look-b" } })).toBe("2 parts with their own HTML");
    expect(count({ looks: { "name-tag": "look-a" } })).toBe("Name tag with its own HTML");
    expect(count({ looks: { replay: "look-a", alert: "look-b" } })).toBe("Alerts and the instant replay with their own HTML");
    expect(count({ looks: { "name-tag": "look-a", replay: "look-b" } })).toBe("2 parts with their own HTML");
    expect(count({ looks: { wheel: "look-a", image: "look-b" } })).toBe("2 widgets with their own HTML");
  });
});

describe("what there is to start from (S-O78)", () => {
  const look = (theme: string, place: LookPlace, more: Partial<LookSummary> = {}): LookSummary =>
    ({
      id: `look-${theme}`,
      hash: theme,
      home: { theme: `own-${theme}`, place },
      themeName: theme,
      named: true,
      held: false,
      passes: true,
      ...more,
    }) as LookSummary;
  const goal: LookPlace = { kind: "type", type: "goal" };

  it("is the other themes' for the same kind, and nothing unsaved, held or broken", () => {
    const looks = [
      ...[look("Punk", goal), look("Mine", goal), look("Arcade", nether), look("Chat", { kind: "type", type: "chat" })],
      ...[look("Draft", goal, { named: false }), look("Held", goal, { held: true }), look("Old", goal, { passes: false })],
    ];
    const cards = startCards({ theme: "own-Mine", place: nether }, looks);
    expect(cards.map((c) => c.title)).toEqual(["Punk's", "The built-in one", "Almost empty", "A file…"]);
    expect(cards[0]).toMatchObject({ start: { kind: "theme", theme: "own-Punk" }, look: { id: "look-Punk", hash: "Punk" }, text: "A copy. Punk won't change" });
  });

  it("has each built-in set's card for an alert", () => {
    const cards = startCards({ theme: "own-mine", place: cheer }, []);
    expect(cards.map((c) => c.title)).toEqual([...OVERLAY_THEMES.map((t) => `${t.name}'s built-in card`), ...["Almost empty", "A file…"]]);
    expect(new Set(cards.map((c) => c.key)).size).toBe(cards.length);
    // Shown for one kind of game at a time, beside what is always there.
    expect(cards.filter((c) => c.game === "racing").map((c) => c.animation)).toEqual(["pit-board-cheer", "heritage-stripes-cheer"]);
    expect(cards.filter((c) => c.game === undefined).map((c) => c.key)).toEqual(["empty", "file"]);
  });
});
