/** My layouts: what each has, the scenes each shows on, its source and its address, and what viewers see of each. */
import { expect } from "vitest";
import { layoutProblems, type LayoutProblem } from "../../../../apps/desktop/src/renderer/states/layout-overlay-format.js";
import { deletedToast } from "../../../../apps/desktop/src/renderer/overlays/layouts-format.js";
import {
  DEMO_ID,
  isEffects,
  layoutSourceName,
  withoutPageKey,
  type OverlayLayoutInfo,
  type OverlayLayoutsState,
  type PlayerWidget,
} from "../../../../packages/protocol/src/index.js";
import type { Client } from "../../run/world.js";
import { OverlayPage, type OnShow } from "../../run/overlay-page.js";
import type { Person } from "../../run/people.js";
import { plain } from "../../run/seeing.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertsIn, type Alert } from "./alerts.js";
import { addTo, hasOnly, putSo, readRow, settingOf, widgetCalled, widgetsOf } from "./widgets.js";

const Core = at("core");

// ------------------------------------------------------------ finding them

export const layoutsNow = async (world: World, group?: string | null): Promise<OverlayLayoutsState> =>
  (await world.client()).request("overlayLayouts.get", group === undefined ? {} : { group });
/** By its name: one of the workspace on stream, or else of another. `workspace`: that one's, whichever is on stream. */
export async function layoutNamed(world: World, name: string, workspace?: string | null): Promise<OverlayLayoutInfo & { group: string | null }> {
  const { groups } = await (await world.client()).request("gameLayouts.get", {});
  const inOrder = groups.filter(({ id }) => workspace === undefined || id === workspace).sort((a, b) => Number(b.inUse) - Number(a.inUse));
  for (const { id: group } of inOrder) {
    const found = (await layoutsNow(world, group)).layouts.find((layout) => layout.name === name);
    if (found) return { ...found, group };
  }
  throw new Error(`There is no layout "${name}". There are: ${inOrder.flatMap(({ layouts }) => layouts.map((one) => one.name)).join(" · ")}`);
}
const isThere = async (world: World, name: string): Promise<boolean> => (await layoutsNow(world)).layouts.some((layout) => layout.name === name);
/** The number at the end of a layout's address. */
export const numberAt = (url: unknown): number | null => {
  const [, number] = /\/overlay\/(\d+)(?:[/?#]|$)/.exec(String(url)) ?? [];
  return number === undefined ? null : Number(number);
};
const sceneOf = (world: World, name: string): { name: string; uuid: string } => ({ name, uuid: world.obs.scene(name).uuid });

/** What I do to them on their page: what OBS would not do is among what I am told. */
const asks = (world: World, action: (client: Client) => Promise<{ problem?: string | null }>): Promise<void> =>
  world.does(async (client) => {
    const { problem } = await action(client);
    return { reason: problem ?? undefined };
  });

// ------------------------------------------------------------ making, naming and deleting them

When("I make the layout {string}", (world: World, name: string) =>
  asks(world, (client) => client.request("overlayLayouts.create", { name, start: { kind: "alerts" }, scenes: [] })),
);
When("I make the layout {string}, with:", async (world: World, name: string, { rows }: Under) => {
  let start: { kind: "alerts" | "empty" } | { kind: "copy"; layout: string } = { kind: "alerts" };
  let scenes: { sceneUuid: string }[] = [];
  for (const { what = "", is = "" } of rows) {
    const [, copied] = /^A copy of (.+)$/.exec(is) ?? [];
    if (what === "Show it on") scenes = is.split(", ").map((scene) => ({ sceneUuid: world.obs.scene(scene).uuid }));
    else if (what !== "Start with") throw new Error(`Say what "${what}" of a new layout is, in steps/shared/layouts.ts`);
    else if (copied) start = { kind: "copy", layout: (await layoutNamed(world, copied)).id };
    else if (is === "An empty layout" || is === "Just Alerts") start = { kind: is === "Just Alerts" ? "alerts" : "empty" };
    else throw new Error(`A layout can't start with "${is}"`);
  }
  await asks(world, (client) => client.request("overlayLayouts.create", { name, start, scenes }));
});
When("I rename the layout {string} to {string}", async (world: World, from: string, name: string) => {
  const { id: layout } = await layoutNamed(world, from);
  await asks(world, (client) => client.request("overlayLayouts.rename", { layout, name }));
});
When("I make a copy of the layout {string}", async (world: World, name: string) => {
  const { id: layout } = await layoutNamed(world, name);
  await world.does((client) => client.request("overlayLayouts.duplicate", { layout }));
});
When("I make the layout {string} the default", async (world: World, name: string) => {
  const { id: layout } = await layoutNamed(world, name);
  await world.does((client) => client.request("overlayLayouts.setDefault", { layout }));
});
When("I delete the layout {string}", async (world: World, name: string) => {
  const { id: layout, group } = await layoutNamed(world, name);
  const scenes = (await layoutsNow(world, group)).scenes.flatMap((scene) => (scene.layout === layout ? [scene.name] : []));
  const byDefault = (await defaultNow(world)) ?? "";
  await world.does(async (client) => {
    const { removed, problem, later } = await client.request("overlayLayouts.remove", { layout });
    world.undo = (next) => next.request("overlayLayouts.restore", { removed });
    return { message: deletedToast(name, scenes, byDefault, later), reason: problem };
  });
});
Then("there is no layout {string}", async (world: World, name: string) => expect(await isThere(world, name)).toBe(false));
Then("my layouts are:", async (world: World, { rows }: Under) => {
  expect((await layoutsNow(world)).layouts.map(({ name }) => ({ name }))).toEqual(rows);
});

const defaultNow = async (world: World): Promise<string | undefined> => {
  const { layouts, defaultLayout } = await layoutsNow(world);
  return layouts.find(({ id }) => id === defaultLayout)?.name;
};
Given("the layout {string} is the default", async (world: World, name: string) => {
  const layout = await world.overlay.layoutCalled(name);
  if ((await defaultNow(world)) !== name) await world.puts((client) => client.request("overlayLayouts.setDefault", { layout }));
});
Then("the layout {string} is the default", async (world: World, name: string) => expect(await defaultNow(world)).toBe(name));

// ------------------------------------------------------------ the scenes each shows on

const gives = async (world: World, name: string, layout: string | null): Promise<void> => {
  const scene = sceneOf(world, name);
  const id = layout === null ? null : (await layoutNamed(world, layout)).id;
  await asks(world, (client) => client.request("overlayLayouts.setSceneLayout", { scene, layout: id }));
};
When("I give/gave the scene {string} the layout {string}", async (world: World, scene: string, layout: string) =>
  // One the story hasn't spoken of before is made here.
  (await isThere(world, layout)) ? gives(world, scene, layout) : world.overlay.isIn([{ scene, layout }]),
);
When("the layout {string} is in no scene", async (world: World, name: string) => {
  const { id: layout } = await layoutNamed(world, name);
  await asks(world, (client) => client.request("overlayLayouts.setScenes", { layout, scenes: [] }));
});
When("I leave the scene {string} without an overlay", (world: World, name: string) => gives(world, name, null));
/** All it shows on from now on, in one go. */
async function showsOn(world: World, layout: string, scenes: readonly string[]): Promise<void> {
  const { id } = await layoutNamed(world, layout);
  const its = scenes.map((scene) => sceneOf(world, scene));
  await asks(world, (client) => client.request("overlayLayouts.setScenes", { layout: id, scenes: its }));
}
When("I choose these scenes for the layout {string}:", (world: World, layout: string, { rows }: Under) =>
  showsOn(
    world,
    layout,
    rows.map(({ scene = "" }) => scene),
  ),
);

/** By the sources that are in the scene in OBS, whatever ShowSteward says of it. */
export async function layoutsIn(world: World, scene: string): Promise<string[]> {
  const { layouts } = await layoutsNow(world);
  const { groups } = await (await world.client()).request("gameLayouts.get", {});
  const others = (await Promise.all(groups.filter(({ inUse }) => !inUse).map(({ id }) => layoutsNow(world, id)))).flatMap((one) => one.layouts);
  const { inputs } = world.obs.it;
  return world.obs.scene(scene).items.flatMap(({ sourceUuid, enabled }) => {
    const number = numberAt(inputs.find(({ uuid }) => uuid === sourceUuid)?.settings?.url);
    // Another game's wait in its scenes, hidden, until I pick that game (decision 77).
    if (!enabled && others.some((layout) => layout.number === number)) return [];
    return number === null ? [] : [layouts.find((layout) => layout.number === number)?.name ?? `/overlay/${number}, which is no layout's`];
  });
}
/** What Choose scenes says beside each. */
Then("ShowSteward lists the scenes:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { layouts, scenes } = await layoutsNow(world);
  const named = (id: string): string => layouts.find((layout) => layout.id === id)!.name;
  const all = scenes.map(({ name, holds, through }) => {
    const shows = holds.length > 0 ? holds.map(named).join(", ") : through ? `${named(through.layout)}, through ${through.via}` : "No overlay";
    return { scene: name, shows };
  });
  expect(all).toEqual(expect.arrayContaining(rows));
});

const KINDS: Record<string, LayoutProblem["kind"]> = { "no overlay": "no-overlay", "taken out": "taken-out", "two layouts": "two-layouts" };
const problemsOf = async (world: World, scene: string): Promise<LayoutProblem["kind"][]> => {
  // ShowSteward looks at OBS a little later, once for all of what changed.
  await world.time.advance(3_000);
  return layoutProblems(await layoutsNow(world)).flatMap((one) => ("scene" in one && one.scene.name === scene ? [one.kind] : []));
};
Then("ShowSteward warns about the scene {string}, as {string}", async (world: World, scene: string, why: string) => {
  const kind = KINDS[why];
  if (!kind) throw new Error(`A scene isn't warned about as "${why}". It can be: ${Object.keys(KINDS).join(" · ")}`);
  expect({ [scene]: await problemsOf(world, scene) }).toEqual({ [scene]: [kind] });
});
Then("ShowSteward doesn't warn about the scene {string}", async (world: World, scene: string) =>
  expect({ [scene]: await problemsOf(world, scene) }).toEqual({ [scene]: [] }),
);

// ------------------------------------------------------------ each one's source and address

const addressOf = async (world: World, name: string): Promise<string> => {
  const its = world.obs.it.inputs.find((input) => input.name === name)?.settings?.url;
  return typeof its === "string" ? its : ((await layoutNamed(world, name)).address ?? "");
};
Then("the address of {string} ends in {string}", async (world: World, name: string, end: string) => {
  await world.time.settle();
  expect({ [name]: withoutPageKey(await addressOf(world, name)).slice(-end.length) }).toEqual({ [name]: end });
});
/** The layout a page has been given, by its name. */
async function layoutOn(world: World, page: OverlayPage | undefined): Promise<string> {
  await world.time.sees(() => expect(page?.ready).toBe(true));
  const { id } = page!.state!.layout;
  const { groups } = await (await world.client()).request("gameLayouts.get", {});
  return groups.flatMap(({ layouts }) => layouts).find((layout) => layout.id === id)?.name ?? "none of mine";
}
Then("the source {string} shows the layout {string}", async (world: World, source: string, layout: string) => {
  world.obs.source(source);
  await world.time.sees(async () => expect({ [source]: await layoutOn(world, world.overlay.pageOf(source)) }).toEqual({ [source]: layout }), 500, 5_000);
});
/** Opened by itself, as OBS would open it. */
Then("the address {string} shows the layout {string}", async (world: World, address: string, layout: string) => {
  const [one] = (await layoutsNow(world)).layouts;
  const url = one!.address!.replace(/\/overlay\/\d+/, address);
  const page = new OverlayPage(
    url,
    () => world.time.now(),
    () => undefined,
    world.overlay.troubles,
  );
  try {
    expect({ [address]: await layoutOn(world, page) }).toEqual({ [address]: layout });
  } finally {
    page.close();
  }
});
When("my own browser source {string} shows the layout {string} in the scene {string}", async (world: World, source: string, layout: string, scene: string) => {
  await world.obs.hasScene(scene);
  const { address } = await layoutNamed(world, layout);
  await world.obs.does((obs) => obs.addBrowserSource(scene, source, address!));
  await world.time.advance(3_000);
});
Then("the overlay has loaded {int} more time(s)", async (world: World, times: number) => {
  // Longer than a page waits before it tries again. The real page (@real-overlay) is at rest when it has: its story counts the seconds.
  await (world.realOverlay.isUsed ? world.time.settle() : world.time.advance(3_000));
  expect(world.overlay.loaded).toBe(times);
});

// ------------------------------------------------------------ what is in each

/** Alerts and Effects come with a new layout: a table that says nothing of Effects may leave either out. */
const comesWithIt = ({ type }: PlayerWidget): boolean => type === "animation-stage";
const isIt = async (world: World, widgets: readonly PlayerWidget[], name: string, place: { x?: number; y?: number } = {}): Promise<PlayerWidget> => {
  const all: PlayerWidget[] = [];
  const next = (): Promise<PlayerWidget | undefined> =>
    widgetCalled(
      world,
      widgets.filter((other) => !all.includes(other)),
      name,
    );
  for (let one = await next(); one; one = await next()) all.push(one);
  if (!all[0]) throw new Error(`There is no "${name}" in it`);
  // Of two of the same name, the one that is there.
  return all.find(({ x, y }) => x === (place.x ?? x) && y === (place.y ?? y)) ?? all[0];
};
/** These widgets and no others. What isn't so is given in the table's own words. */
export async function hasThese(world: World, layout: string, rows: Under["rows"]): Promise<void> {
  const { canvas, widgets } = (await (await world.client()).request("overlayLayout.get", { layout })).layout;
  const listed = new Set<PlayerWidget>();
  const wrong: string[] = [];
  for (const row of rows) {
    if (row.is === "not in it") {
      if (await widgetCalled(world, widgets, row.widget ?? "")) wrong.push(`"${row.widget}" is in it`);
      continue;
    }
    const { called, place: said, edges, settings, isShown } = readRow(row);
    const widget = await isIt(world, widgets, called, said);
    const place = Object.assign({ ...said }, ...edges.map((edge) => edge(widget, canvas))) as typeof said;
    if (isShown !== undefined && (widget.visible ?? true) !== isShown) wrong.push(`${called} is ${isShown ? "hidden" : "showing"}`);
    listed.add(widget);
    for (const [side, is] of Object.entries(place) as ["x" | "y" | "width" | "height", number][])
      if (Math.round(widget[side]) !== is) wrong.push(`${called}: ${side} is ${Math.round(widget[side])}, and not ${is}`);
    for (const { what, is } of settings) {
      const wanted = await settingOf(called, what)(is, widget.props, world);
      for (const [key, value] of Object.entries(wanted))
        if (JSON.stringify(widget.props[key]) !== JSON.stringify(value))
          wrong.push(`${called}: ${what} is ${JSON.stringify(widget.props[key])}, and not ${is}`);
    }
  }
  const all = [...listed].some(isEffects);
  const more = widgets.filter((one) => !listed.has(one) && (all || !comesWithIt(one)));
  if (more.length > 0) wrong.push(`it has more: ${more.map(({ type }) => type).join(" · ")}`);
  if (wrong.length > 0) throw new Error(wrong.join("\n"));
}
Given("the layout {string} has:", async (world: World, name: string, { rows }: Under) => hasOnly(world, await world.overlay.layoutCalled(name), rows));
Then("the layout {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  await hasThese(world, (await layoutNamed(world, name)).id, rows);
});
/** What its rows say, and nothing else of it: a widget that isn't there yet comes in. */
export async function changes(world: World, layout: string, rows: Under["rows"]): Promise<void> {
  for (const row of rows) await putSo(world, layout, row, (await widgetCalled(world, await widgetsOf(world, layout), row.widget ?? ""))?.id);
}
When("I change/changed the layout {string} to have:", async (world: World, name: string, { rows }: Under) =>
  changes(world, (await layoutNamed(world, name)).id, rows),
);
When("I set the name of {string} in the layout {string} to {string}", async (world: World, widget: string, name: string, to: string) =>
  changes(world, (await layoutNamed(world, name)).id, [{ widget, name: to }]),
);
When("I add the widget {string} to the layout {string}", async (world: World, widget: string, name: string) => {
  await addTo(world, (await layoutNamed(world, name)).id, widget);
});
export const removes = async (world: World, name: string, layout: string): Promise<void> => {
  const { id } = await isIt(world, await widgetsOf(world, layout), name);
  await world.does(async (client) => {
    const { widget } = await client.request("overlayLayout.remove", { layout, id });
    world.undo = (later) => later.request("overlayLayout.add", { layout, widget: widget as never });
  });
};
When("I remove the widget {string} from the layout {string}", async (world: World, widget: string, name: string) =>
  removes(world, widget, (await layoutNamed(world, name)).id),
);
Given("there is no {string} in the layout {string}", async (world: World, widget: string, name: string) => {
  const layout = await world.overlay.layoutCalled(name);
  if (await widgetCalled(world, await widgetsOf(world, layout), widget)) await removes(world, widget, layout);
});
Then("there is no {string} in the layout {string}", async (world: World, widget: string, name: string) => {
  const { id } = await layoutNamed(world, name);
  expect((await widgetCalled(world, await widgetsOf(world, id), widget)) ?? "none").toBe("none");
});
When("{string} {is} hidden in the layout {string}", async (world: World, widget: string, is: boolean, name: string) => {
  const layout = await world.overlay.layoutCalled(name);
  const { id } = await isIt(world, await widgetsOf(world, layout), widget);
  await world.puts((client) => client.request("overlayLayout.place", { layout, widgets: [{ id, visible: !is }] }));
});
/** What its page asks: all that is so of it, or only one of the two. */
const WHAT_GOES: Readonly<Record<string, { settings: boolean; place: boolean }>> = {
  Settings: { settings: true, place: false },
  "Place, size and anchor": { settings: false, place: true },
};
const copies = async (world: World, widget: string, from: string, to: string, only = "Settings"): Promise<void> => {
  const goes = WHAT_GOES[only];
  if (!goes) throw new Error(`A copy can have only: ${Object.keys(WHAT_GOES).join(" · ")}`);
  const source = await layoutNamed(world, from);
  const target = await layoutNamed(world, to);
  const it = await isIt(world, await widgetsOf(world, source.id), widget);
  const there = (await widgetsOf(world, target.id)).find(({ type }) => type === it.type)?.id ?? null;
  await world.puts((client) =>
    client.request("overlayLayouts.copyWidget", { from: source.id, widget: it.id, to: [{ layout: target.id, widget: there }], ...goes }),
  );
};
When("I copy/copied {string} from the layout {string} to the layout {string}", (world: World, widget: string, from: string, to: string) =>
  copies(world, widget, from, to),
);
When("I copy {string} from the layout {string} to the layout {string}, with only {string}", copies);

// ------------------------------------------------------------ on stream, layout by layout

Given("the layout {string} is on stream", async (world: World, name: string) => {
  await world.overlay.layoutCalled(name);
  await world.overlay.ready();
  const { showing } = await layoutsNow(world);
  if ((await layoutNamed(world, name)).id !== showing) {
    // Where the story has scenes of its own, the one on air has it. Elsewhere it gets a scene with its own name.
    if (!world.story.some((words) => words.startsWith("OBS has the scenes"))) return world.overlay.comesOn(name);
    const { name: onAir } = world.obs.it.scenes.find(({ uuid }) => uuid === world.obs.it.programSceneUuid)!;
    await gives(world, onAir, name);
    expect(world.answered).toEqual([]);
  }
});
Then("the layout {string} is on stream", async (world: World, name: string) => {
  await world.time.sees(async () => expect(await Promise.all(world.overlay.onAir().map((page) => layoutOn(world, page)))).toEqual([name]), 500, 5_000);
});

/** The page of a layout's own source, whether it is on air or not. */
export async function pageFor(world: World, name: string): Promise<OverlayPage> {
  const { number, obs } = await layoutNamed(world, name);
  const source = obs?.source ?? world.obs.it.inputs.find(({ settings }) => numberAt(settings?.url) === number)?.name ?? layoutSourceName(name);
  const page = world.overlay.pageOf(source);
  if (!page) throw new Error(`OBS has no page open for the layout "${name}"`);
  return page;
}
const words = (said: string): string => plain(said.replace(": ", " "));
/** What can be seen of it, and nothing else. A widget with several lines has a row for each. */
Then("on stream, the layout {string} has:", (world: World, name: string, { rows }: Under) =>
  world.time.sees(
    async () => {
      const page = await pageFor(world, name);
      const shown = page.shows().filter((one): one is OnShow & { widget: PlayerWidget } => one.widget !== null && !one.play?.id.startsWith(DEMO_ID));
      const wanted: { row: Record<string, string>; says: string[] }[] = [];
      for (const row of rows)
        if (row.widget) wanted.push({ row, says: row.says ? [row.says] : [] });
        else wanted.at(-1)!.says.push(row.says ?? "");
      const listed = new Set<OnShow>();
      for (const { row, says } of wanted) {
        const { called, place } = readRow(Object.fromEntries(Object.entries(row).filter(([heading]) => heading !== "says")));
        const one = shown.find(({ names }) => names.includes(called));
        if (!one) throw new Error(`"${called}" isn't there. There is: ${shown.map(({ names }) => names[0]).join(" · ") || "nothing"}`);
        listed.add(one);
        const { x, y, width, height } = one.widget;
        expect({ x, y, width, height }, `"${called}" in the layout "${name}"`).toMatchObject(place);
        if (says.length === 0) continue;
        // Their badges stand before their name, in words: "SUB SubSam evening", or a picture's "Sub".
        const withoutBadges = (line: string, said = ""): string =>
          line.endsWith(said) && /^(?:(?:mod|vip|sub) ?)*$/i.test(line.slice(0, -said.length)) ? said : line;
        if (one.lines.length > 0) expect(one.lines.map((line, i) => withoutBadges(words(line.words), says.map(words)[i]))).toEqual(says.map(words));
        else expect(words(one.words)).toContain(words(says.join(" ")));
      }
      const more = shown.filter((one) => !listed.has(one));
      if (more.length > 0) throw new Error(`There is more: ${more.map(({ names }) => names[0]).join(" · ")}`);
    },
    100,
    5_000,
  ),
);

/** Its picture and its sound, and none of either in any other. */
Then("{who}'s {alert} alert plays in the layout {string} only", async (world: World, who: Person, alert: Alert, name: string) => {
  const isIts = ({ play }: OnShow): boolean => play?.lane === "alerts" && play.card?.alert === alert && play.card.values.user === who.name;
  const { layouts } = await layoutsNow(world);
  await world.time.sees(
    async () => {
      const its = await pageFor(world, name);
      if (!its.shows().some(isIts)) throw new Error(`It isn't in "${name}". On stream now:\n  ${world.overlay.inWords()}`);
      // One that began before what I did last may have had all of its sound by now.
      if (alertsIn(world).length > 0) expect(its.sounds().filter(({ loud }) => loud > 0).length, `sounds in "${name}"`).toBeGreaterThan(0);
    },
    100,
    5_000,
  );
  for (const other of layouts.filter((layout) => layout.name !== name)) {
    const page = world.obs.it.inputs.some(({ settings }) => numberAt(settings?.url) === other.number) ? await pageFor(world, other.name) : null;
    if (page?.shows().some(isIts)) throw new Error(`It plays in "${other.name}" as well`);
    if (page?.sounds().some(({ loud }) => loud > 0)) throw new Error(`"${other.name}" can be heard as well`);
  }
});

// ------------------------------------------------------------ on its page, where there is none

/** Overlay layouts follows this for as long as it is open, with this layout in it: the demo lives by it. */
const editors = new WeakMap<World, () => void>();
export function leavesEditor(world: World): void {
  editors.get(world)?.();
  editors.delete(world);
}
const opens = async (world: World, name: string): Promise<void> => {
  const { id: layout } = await layoutNamed(world, name);
  await world.does((client) => client.request("layoutDemo.show", { layout }));
  if (!editors.has(world)) {
    const leave = (await world.client()).subscribe("layoutDemo.state", () => undefined);
    editors.set(world, leave);
    world.after(() => leavesEditor(world));
  }
  // OBS goes to its scene a moment later.
  await world.time.advance(1_000);
};
Core.Given("I have the layout {string} open", async (world: World, name: string) => {
  await world.overlay.layoutCalled(name);
  await opens(world, name);
});
Core.When("I open the layout {string}", opens);
Core.When("I go to another page", async (world: World) => {
  if (!editors.has(world)) throw new Error("No page is open to go from");
  leavesEditor(world);
  // It goes on for a moment: another page of Overlay layouts may follow it.
  await world.time.advance(3_000);
});
