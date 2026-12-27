/** Layout groups and address numbers (decision 77), pure: groups.ts, numbers.ts and how the saved overlay is read. */
import type { PlayerWidget, SavedLayoutGroup } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { changeProblem, onLeftOut, parseOverlaySettings, withoutStarting, type LeftOut, type OverlaySettings } from "./area.js";
import { allGroups, copyGroup, createGroup, everyLayout, groupOfLayout, inGroup, removeGroup, renameGroup, restoreGroup, swapTo } from "./groups.js";
import { replaceWidget, setLayoutScenes } from "./layouts.js";
import { numberOf, scenesKey, withOwnNumbers } from "./numbers.js";

const widget = (id: string, type: string, props: Record<string, unknown> = {}): PlayerWidget => ({
  id,
  type,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  layer: 1,
  visible: true,
  props,
});
const scene = (name: string, layout: string | null) => ({ uuid: `uuid-${name}`, name, layout });
const layout = (id: string, name: string, widgets: PlayerWidget[] = []) => ({ id, name, widgets });

/** Default has Main on Game and Chatting, and Breaks on BRB. */
const base = (more: Record<string, unknown> = {}): OverlaySettings =>
  parseOverlaySettings({
    canvas: { width: 1920, height: 1080 },
    layouts: [layout("main", "Main", [widget("goal", "goal", { current: 5 })]), layout("breaks", "Breaks")],
    defaultLayout: "main",
    scenes: [scene("Game", "main"), scene("Chatting", "main"), scene("BRB", "breaks")],
    perLayout: true,
    ...more,
  });
const minecraft = {
  id: "g-mine",
  name: "Minecraft",
  layouts: [layout("play", "Gameplay", [widget("goal", "goal", { current: 5 })]), layout("talk", "Talk"), layout("rest", "Rest")],
  defaultLayout: "play",
  scenes: [scene("Game", "play"), scene("Chatting", "talk"), scene("BRB", "rest")],
};
const game = { id: "gl-1", name: "Minecraft", group: "g-mine", theme: "neon" };
const numbers = (state: OverlaySettings, id: string): Record<string, number> =>
  Object.fromEntries(
    allGroups(state)
      .find((g) => g.id === id)!
      .layouts.map((l) => [l.id, numberOf(l)]),
  );

/** What each number means, over every group: it must be one set of scenes. */
function meanings(state: OverlaySettings): Map<number, Set<string>> {
  const all = new Map<number, Set<string>>();
  for (const group of allGroups(state)) for (const l of group.layouts) all.set(numberOf(l), (all.get(numberOf(l)) ?? new Set()).add(scenesKey(group, l.id)));
  return all;
}

describe("layout groups", () => {
  it("swaps another group in and back without leaving a trace, and a change to one leaves the rest as they were", () => {
    const state = base({ groups: [minecraft, { ...minecraft, id: "g-a", name: "A", layouts: [layout("a", "A")], defaultLayout: "a", scenes: [] }] });
    const there = swapTo(state, "g-mine");
    expect(there.layouts.map((l) => l.id)).toEqual(["play", "talk", "rest"]);
    expect(there).toMatchObject({ group: { id: "g-mine", name: "Minecraft" }, defaultLayout: "play" });
    expect(there.groups!.map((g) => g.id)).toEqual(["default", "g-a"]);
    expect(swapTo(there, "default")).toEqual(state);
    expect(swapTo(swapTo(there, "g-a"), "default")).toEqual(state);

    const changed = inGroup(state, groupOfLayout(state, "talk")!, (s) => ({ ...s, defaultLayout: "talk" }));
    expect(changed.groups!.find((g) => g.id === "g-mine")).toMatchObject({ defaultLayout: "talk" });
    expect({ ...changed, groups: null }).toEqual({ ...state, groups: null });
    expect(() => inGroup(state, "g-gone", (s) => s)).toThrow("not there any more");
  });

  it("are made with just Alerts or as a copy, renamed, deleted and put back; Default keeps its name and stays", () => {
    let id = 0;
    const made = parseOverlaySettings(createGroup(base(), "g-new", " Racing ", "race"));
    expect(made.groups).toMatchObject([{ id: "g-new", name: "Racing", layouts: [{ id: "race", name: "Main" }], defaultLayout: "race", scenes: [] }]);
    expect(made.groups![0]!.layouts[0]!.widgets.every((w) => w.type === "animation-stage")).toBe(true);
    for (const name of ["racing", "Default"]) expect(() => createGroup(made, "g-2", name, "x")).toThrow("You already have one called");

    // A copy is on the same scenes, so it has the same sources in OBS.
    const copied = parseOverlaySettings(copyGroup(made, "default", "g-copy", () => `c-${++id}`));
    const copy = copied.groups!.find((g) => g.id === "g-copy")!;
    expect(copy).toMatchObject({ name: "Default copy", defaultLayout: "c-1", scenes: [{ layout: "c-1" }, { layout: "c-1" }, { layout: "c-2" }] });
    expect(copy.layouts.map(numberOf)).toEqual(copied.layouts.map(numberOf));

    expect(renameGroup(copied, "g-copy", "Default 2").groups!.map((g) => g.name)).toContain("Default 2");
    expect(() => renameGroup(copied, "default", "Usual")).toThrow("can't be renamed");
    expect(() => removeGroup(copied, "default")).toThrow("can't be deleted");
    const { state, removed } = removeGroup(copied, "g-copy");
    expect(everyLayout(state).map((l) => l.id)).toEqual(["main", "breaks", "race"]);
    expect(parseOverlaySettings(restoreGroup(state, removed))).toEqual(copied);
  });

  it("of the game in use are on top; when they go, Default's are, and the game has them again when they come back", () => {
    const state = base({ groups: [minecraft], games: [game], game: "gl-1", themeWithoutGame: "clean" });
    expect(state.group).toEqual({ id: "g-mine", name: "Minecraft" });
    const { state: without, removed } = removeGroup(state, "g-mine");
    const read = parseOverlaySettings(without);
    expect(read.group).toBeUndefined();
    expect(read).toMatchObject({ defaultLayout: "main", game: "gl-1", games: [game] });
    expect(parseOverlaySettings(restoreGroup(read, removed))).toEqual(state);
    // With no game picked, Default's are in use whatever the file says.
    expect(parseOverlaySettings({ ...state, game: undefined })).toEqual(base({ groups: [minecraft], games: [game] }));
  });

  it("show what runs the same in every group: a goal's amount, and a countdown a backup must not start", () => {
    const state = base({ groups: [minecraft] });
    const given = replaceWidget(state, "main", widget("goal", "goal", { current: 25 }));
    expect(everyLayout(given).flatMap((l) => l.widgets.map((w) => w.props.current))).toEqual([25, 25]);
    const counting = (endsAt: number | null) =>
      base({ groups: [{ ...minecraft, layouts: [layout("play", "Gameplay", [widget("back", "countdown", { endsAt })])], defaultLayout: "play" }] });
    expect(everyLayout(withoutStarting(counting(9_000), counting(null))).flatMap((l) => l.widgets.map((w) => w.props.endsAt))).toContain(null);
  });
});

describe("reading the saved overlay", () => {
  it("leaves out a group or a game that can't be read, says so, and keeps the rest", () => {
    const heard: LeftOut[] = [];
    const stop = onLeftOut((left) => heard.push(left));
    const read = base({
      groups: [minecraft, { ...minecraft, id: "g-bad", layouts: [] }, { ...minecraft, id: "g-same-layouts" }],
      games: [game, { ...game, id: "gl-2", theme: 7 }],
    });
    stop();
    expect(read.groups!.map((g) => g.id)).toEqual(["g-mine"]);
    expect(read.games).toEqual([game]);
    expect(heard).toEqual([
      { what: "layout group", id: "g-bad" },
      { what: "layout group", id: "g-same-layouts" },
      { what: "game", id: "gl-2" },
    ]);
    // A file from before has none of it, and is Default.
    for (const key of ["group", "groups", "games", "game", "themeWithoutGame"]) expect(base()).not.toHaveProperty(key);
  });

  it("refuses a change that would lose a group, rather than leaving the group out", () => {
    const state = base({ groups: [minecraft] });
    expect(changeProblem(state)).toBeNull();
    expect(changeProblem({ ...state, groups: [{ ...state.groups![0]!, layouts: [] }] })).toContain("at least one layout");
    expect(changeProblem({ ...state, groups: [{ ...state.groups![0]!, layouts: [...state.layouts] }] })).toContain("same id");
  });
});

describe("address numbers", () => {
  it("are shared by layouts on the same scenes, and Default's stay when another group's scenes change", () => {
    const state = base({ groups: [minecraft] });
    // Breaks and Rest are both on BRB alone. Main is on both of the others, so Gameplay and Talk have their own.
    expect(numbers(state, "default")).toEqual({ main: 1, breaks: 2 });
    expect(numbers(state, "g-mine")).toEqual({ play: 3, talk: 4, rest: 2 });

    const obs = ["Game", "Chatting", "BRB"].map((name) => ({ name, uuid: `uuid-${name}` }));
    const rest = (now: OverlaySettings, scenes: string[]) =>
      parseOverlaySettings(
        inGroup(now, "g-mine", (s) =>
          setLayoutScenes(
            s,
            "rest",
            obs.filter((o) => scenes.includes(o.name)),
            obs,
          ),
        ),
      );
    const more = rest(state, ["BRB", "Chatting"]);
    expect(numbers(more, "default")).toEqual({ main: 1, breaks: 2 });
    expect(numbers(more, "g-mine").rest).toBeGreaterThan(4);
    // Back on the same scenes, it has the same source again.
    expect(numbers(rest(more, ["BRB"]), "g-mine").rest).toBe(2);
    // Default's own scenes change: it keeps its number, and the other group's changes.
    const moved = parseOverlaySettings(setLayoutScenes(state, "breaks", obs.slice(1), obs));
    expect(numbers(moved, "default")).toEqual({ main: 1, breaks: 2 });
    expect(numbers(moved, "g-mine").rest).not.toBe(2);
  });

  it("never mean two sets of scenes, for any groups and whichever is in use, and Default's never change", () => {
    // A small generator with a fixed seed, so a failure is the same failure every time.
    let seed = 77;
    const pick = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const names = ["A", "B", "C", "D"];
    const group = (id: string): SavedLayoutGroup => {
      const layouts = Array.from({ length: 1 + pick(4) }, (_, i) => ({ ...layout(`${id}-${i}`, `L${i}`), ...(pick(4) > 0 ? { number: 1 + pick(6) } : {}) }));
      const scenes = names.filter(() => pick(4) > 0).map((name) => scene(name, layouts[pick(layouts.length)]!.id));
      return { id, name: id, layouts, defaultLayout: layouts[0]!.id, scenes };
    };
    for (let run = 0; run < 300; run++) {
      const [first, ...others] = ["default", "g-1", "g-2", "g-3"].map(group);
      const { layouts, defaultLayout, scenes } = first!;
      // Default's own numbers are different to begin with, as they are once read.
      const own = layouts.map((l, i) => ({ ...l, number: i + 1 }));
      const state = parseOverlaySettings({ ...base(), nextNumber: undefined, layouts: own, defaultLayout, scenes, groups: others });
      for (const [number, means] of meanings(state)) expect(means.size, `run ${run}, number ${number}`).toBe(1);
      for (const g of allGroups(state)) expect(new Set(g.layouts.map(numberOf)).size, `run ${run}, ${g.id}`).toBe(g.layouts.length);
      expect(state.layouts.map(numberOf)).toEqual(own.map((l) => l.number));
      expect(parseOverlaySettings(state)).toEqual(state);
      const swapped = swapTo(state, "g-2");
      const games = [{ ...game, group: "g-2" }];
      expect(parseOverlaySettings({ ...swapped, games, game: "gl-1" })).toEqual({ ...swapped, games, game: "gl-1" });
    }
  });

  it("of a profile's groups are changed together when another profile has them", () => {
    const state = base({ groups: [minecraft] });
    const own = withOwnNumbers(state, [state]);
    const taken = new Set(everyLayout(state).map(numberOf));
    expect(everyLayout(own).filter((l) => taken.has(numberOf(l)))).toEqual([]);
    for (const means of meanings(own).values()) expect(means.size).toBe(1);
    expect(numbers(own, "g-mine").rest).toBe(numbers(own, "default").breaks);
  });
});
