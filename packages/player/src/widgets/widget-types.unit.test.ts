/**
 * The protocol's list of widget types (widget-types.ts) against the code that draws them. A saved setting its type's
 * schema refuses is left out as the overlay is read, so the schema may refuse only what the widget could not use:
 * stricter, and a layout that looked right yesterday would lose something today; laxer, and a bad one takes the
 * widget off the page.
 */
import { LOOK_KINDS, NOW_PLAYING_WIDGET, unfitSettings, WIDGET_TYPES, type WidgetType } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { defaultRegistry } from "../index.js";

const registry = defaultRegistry();
const TYPES = Object.keys(WIDGET_TYPES) as WidgetType[];
/** A widget of the type that draws: a goal bar needs a target. */
const base = (type: WidgetType): Record<string, unknown> => (type === "goal" ? { target: 100 } : {});
const drawn = (type: WidgetType, props: Record<string, unknown>) => registry.get(type)!.props!({ ...base(type), ...props });

const long = (n: number) => "x".repeat(n);
/** Values of every sort a file could hold, at and just past the ends the widgets have. */
const VALUES: readonly unknown[] = [
  null,
  true,
  false,
  ...[-1, 0, 0.5, 1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 15, 16, 19, 20, 21, 24, 30, 32, 49, 50, 60, 61, 80, 81, 96, 97, 100, 120, 200, 201, 300, 301, 500, 501],
  ...[999, 1000, 1001, 3600, 3601, 6000, 60_000, 600_001, 1e9, 1e9 + 1, 8_640_000_000_000, 8_640_000_000_001],
  ...["", " ", "GBP", "gbp", "#fff", "#12345", "#zzz", "red", "rgb(1, 2, 3)", "url(x)", "alerts", "effects", "a.png", "../a", "A b"],
  ...["left", "center", "right", "top", "middle", "bottom", "dark", "light", "theme", "viewer", "twitch", "percent", "votes", "both", "tops", "progress"],
  ...["nothing", "say", "hide", "show", "keep", "own", "charity", "inside", "fill", "slow", "fast", "auto", "animation", "marquee", "cosy", "donations"],
  ...["again", "stay", "newest", "follow", "tiltify", "main"],
  ...[20, 21, 30, 31, 40, 41, 60, 61, 64, 65, 80, 81, 120, 121, 300, 1000, 1001].map(long),
  {},
  { kind: "top-cheerer" },
  [],
  ["follow"],
  ["follow", "cheer"],
  ["nobody"],
  ["followers", "nobody"],
  [1],
  Array.from({ length: 51 }, () => "name"),
  [long(65)],
  [{ kind: "top-cheerer" }],
  [{ kind: "top-cheerer", label: null }],
  [{ kind: "top-cheerer", label: long(31) }],
  [{ kind: "top-cheerer" }, { kind: "top-cheerer" }],
  [{ kind: "top-cheerer" }, { kind: "top-gifter" }, { kind: "top-donor" }, { kind: "biggest-raid" }],
];

describe("the list of widget types", () => {
  it("has the types the page draws, and no others", () => {
    expect([...registry.types()].sort()).toEqual([...TYPES].sort());
  });

  it("has HTML that a streamer can edit for every one of them, and for each thing a stage shows (decision 96)", () => {
    expect(TYPES.filter((type) => type !== "animation-stage" && !Object.hasOwn(LOOK_KINDS, type))).toEqual([]);
    expect(Object.keys(LOOK_KINDS)).toEqual(expect.arrayContaining(["alert", "sound-alert", "name-tag", "replay"]));
  });

  it.each(TYPES)("%s: a setting is refused only when the widget can't use it", (type) => {
    for (const key of Object.keys(WIDGET_TYPES[type].settings.shape))
      for (const value of VALUES) {
        const props = { [key]: value };
        const said = `${type} ${key}: ${JSON.stringify(value).slice(0, 60)}`;
        const as = drawn(type, props);
        if (unfitSettings(type, props).length === 0) expect(as.ok, said).toBe(true);
        // Left out: either it kept the widget off the page, or the widget passed it over.
        else if (as.ok) expect(as, said).toEqual(drawn(type, {}));
      }
  });

  it("only the now-playing card, which is sent its theme, isn't given the overlay's look", () => {
    expect(TYPES.filter((type) => !WIDGET_TYPES[type].themed)).toEqual([NOW_PLAYING_WIDGET]);
    for (const type of TYPES) expect("look" in WIDGET_TYPES[type].live.shape, type).toBe(WIDGET_TYPES[type].themed);
  });
});
