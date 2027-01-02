import type { AlertLookState, LookPlace } from "@showsteward/protocol";
import { LOOK_TYPES, lookPlaceKey } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { htmlStep, navGroups, oneName, placedWidgets, placeName, type PlacedWidget } from "./theme-places.js";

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
});
