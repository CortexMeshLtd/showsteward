/** Workspaces (sets of layouts), the games that use them, and which game, workspace and theme are on stream. */
import { expect } from "vitest";
import { OVERLAY_THEMES, type GameLayoutsState, type LayoutGroupInfo } from "../../../../packages/protocol/src/index.js";
import { beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { hasThese, layoutsNow, numberAt } from "./layouts.js";
import { themeCalled } from "./themes.js";
import { hasOnly } from "./widgets.js";

const DEFAULT = "Default";
export const gamesNow = async (world: World): Promise<GameLayoutsState> => (await world.client()).request("gameLayouts.get", {});
export async function workspaceCalled(world: World, name: string): Promise<LayoutGroupInfo> {
  const { groups } = await gamesNow(world);
  const found = groups.find((group) => group.name === name);
  if (!found) throw new Error(`There is no workspace "${name}". There are: ${groups.map((group) => group.name).join(" · ")}`);
  return found;
}
export async function gameCalled(world: World, name: string): Promise<GameLayoutsState["games"][number]> {
  const { games } = await gamesNow(world);
  const found = games.find((game) => game.name === name);
  if (!found) throw new Error(`There is no game "${name}". There are: ${games.map((game) => game.name).join(" · ")}`);
  return found;
}

// ------------------------------------------------------------ workspaces

const list = (cell: string): string[] => cell.split(", ").filter((one) => one !== "");
const scenesOf = (world: World, cell: string) => list(cell).map((name) => ({ name, uuid: world.obs.scene(name).uuid }));

/** What the rows say of its layouts: which there are, the widgets in each and the scenes it shows on. An empty cell says nothing. */
async function becomes(world: World, workspace: string, rows: Under["rows"]): Promise<void> {
  const { id: group } = await workspaceCalled(world, workspace);
  for (const { layout: name = "", widgets = "", scenes = "" } of rows) {
    if (name === "") continue;
    const there = (await layoutsNow(world, group)).layouts.find((layout) => layout.name === name)?.id;
    const layout =
      there ??
      (await world.puts((client) => client.request("overlayLayouts.create", { ...(group && { group }), name, start: { kind: "alerts" }, scenes: [] }))).id;
    if (widgets !== "")
      await hasOnly(
        world,
        layout,
        list(widgets).map((widget) => ({ widget })),
      );
    if (scenes !== "") await world.puts((client) => client.request("overlayLayouts.setScenes", { layout, scenes: scenesOf(world, scenes) }));
  }
}
/** A new one has the layouts the rows name, and no other. */
async function haveWorkspace(world: World, name: string, rows: Under["rows"]): Promise<void> {
  const isThere = (await gamesNow(world)).groups.some((group) => group.name === name);
  if (!isThere) await world.puts((client) => client.request("layoutGroups.create", { name }));
  const [first] = (await workspaceCalled(world, name)).layouts;
  const names = rows.flatMap(({ layout = "" }) => (layout === "" ? [] : [layout]));
  if (!isThere && names[0] !== undefined && !names.includes(first!.name))
    await world.puts((client) => client.request("overlayLayouts.rename", { layout: first!.id, name: names[0]! }));
  // Where a story says nothing of scenes, it is in every one, as the overlay is.
  if (!isThere && !rows.some((row) => row.scenes)) {
    await world.overlay.ready();
    const scenes = world.obs.it.scenes.map((scene) => scene.name).join(", ");
    rows = [{ ...rows[0], layout: names[0] ?? first!.name, scenes }, ...rows.slice(1)];
  }
  await becomes(world, name, rows);
}
Given("I have the workspace {string}", (world: World, name: string) => haveWorkspace(world, name, []));
Given("I have the workspace {string}, with:", (world: World, name: string, { rows }: Under) => haveWorkspace(world, name, rows));
/** A row for each layout. */
Given("I have these workspaces:", async (world: World, { rows }: Under) => {
  for (const name of new Set(rows.map((row) => row.name ?? "")))
    await haveWorkspace(
      world,
      name,
      rows.filter((row) => row.name === name),
    );
});
Given("the workspaces' layouts are on these scenes:", async (world: World, { rows }: Under) => {
  await world.overlay.ready();
  for (const { workspace = "", layout = "", scenes = "" } of rows) {
    for (const scene of list(scenes)) await world.obs.hasScene(scene);
    await world.time.advance(3_000);
    await becomes(world, workspace, [{ layout, scenes }]);
  }
});
/** OBS keeps the source of each in a scene, the ones off stream too. Those on just the same scenes share one, so each has another scene as well. */
Given("the scene {string} has the overlay sources of {int} workspaces", async (world: World, scene: string, many: number) => {
  await world.overlay.ready();
  for (let n = (await gamesNow(world)).groups.length; n < many; n++) await haveWorkspace(world, `Workspace ${n + 1}`, [{ layout: "Main", scenes: "" }]);
  const scenes = [scene, ...Array.from({ length: many }, (_, n) => `Scene of workspace ${n + 1}`)];
  for (const name of scenes) await world.obs.hasScene(name);
  await world.time.advance(3_000);
  for (const [n, { name, layouts }] of (await gamesNow(world)).groups.entries())
    await becomes(world, name, [{ layout: layouts[0]!.name, scenes: `${scene}, ${scenes[n + 1]!}` }]);
  const its = (): string[] => world.obs.scene(scene).items.map((item) => item.sourceName);
  await world.time.sees(() => expect(its().length, `the overlay sources in ${scene}: ${its().join(" · ")}`).toBe(many), 1_000, 10_000);
});
When("I make the workspace {string}", (world: World, name: string) =>
  world.does(async (client) => ({ reason: (await client.request("layoutGroups.create", { name })).problem })),
);
When("I change the workspace {string} to have:", (world: World, name: string, { rows }: Under) => becomes(world, name, rows));
When("I delete the workspace {string}", async (world: World, name: string) => {
  const { id: group } = await workspaceCalled(world, name);
  if (group === null) throw new Error("Default can't be deleted");
  await world.does(async (client) => {
    const { removed, problem } = await client.request("layoutGroups.remove", { group });
    world.undo = (later) => later.request("layoutGroups.restore", { removed });
    return { message: `${name} deleted`, reason: problem };
  });
});
Then("my workspaces are:", async (world: World, { rows }: Under) => {
  expect((await gamesNow(world)).groups.map(({ name }) => ({ name }))).toEqual(rows);
});
/** These layouts and no others, by what each has; or the widgets of the only one. */
Then("the workspace {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  const { layouts } = await workspaceCalled(world, name);
  if (rows.every((row) => "widget" in row)) return hasThese(world, layouts[0]!.id, rows);
  expect(layouts.map((layout) => layout.name).sort()).toEqual(rows.map(({ layout }) => layout).sort());
  for (const { layout: called = "", widgets, scenes } of rows) {
    const { id, scenes: its } = layouts.find((layout) => layout.name === called)!;
    if (widgets !== undefined)
      await hasThese(
        world,
        id,
        list(widgets).map((widget) => ({ widget })),
      );
    if (scenes !== undefined) expect({ [called]: [...its].sort() }).toEqual({ [called]: list(scenes).sort() });
  }
});
const workspaceNow = async (world: World, name: string): Promise<unknown> => {
  const { id, layouts, defaultLayout } = await workspaceCalled(world, name);
  const client = await world.client();
  const widgets = await Promise.all(layouts.map(async ({ id: layout }) => (await client.request("overlayLayout.get", { layout })).layout.widgets));
  return { id, layouts, defaultLayout, widgets };
};
const gameNow = (world: World, name: string): Promise<unknown> => gameCalled(world, name);
const before = new WeakMap<World, Map<string, unknown>>();
for (const [kind, look] of [
  ["workspace", workspaceNow],
  ["game", gameNow],
] as const) {
  // It may not be there yet, or be deleted: then the last it was is what counts.
  beforeWhen(new RegExp(`^the ${kind} "(.*)" is as I left it$`), async (world, name) => {
    const all = before.get(world) ?? new Map<string, unknown>();
    before.set(world, all);
    const { groups, games } = await gamesNow(world);
    if ([...(kind === "game" ? games : groups)].some((one) => one.name === name)) all.set(`${kind} ${name}`, await look(world, name));
  });
  Then(`the ${kind} {string} is as I left it`, async (world: World, name: string) => {
    const was = before.get(world)?.get(`${kind} ${name}`);
    expect(was, `the ${kind} "${name}" was there`).toBeDefined();
    expect(await look(world, name)).toEqual(was);
  });
}

// ------------------------------------------------------------ games

/** A theme that was deleted since: it was mine, and a game has it still. */
const DELETED = "a theme of mine, since deleted";
/** `has`: before the story, a theme no ShowSteward comes with is one I have made. */
async function gameWith(world: World, rows: Under["rows"], has = false) {
  const form: { group?: string | null; theme?: string } = {};
  let isDeleted = false;
  for (const { what = "", is = "" } of rows)
    if (what === "Layouts") form.group = (await workspaceCalled(world, is)).id;
    else if (what !== "Theme") throw new Error(`Say what "${what}" of a game is, in steps/shared/games.ts`);
    else if (is === DELETED) {
      isDeleted = true;
      form.theme = (
        await world.puts((client) => client.request("overlayThemes.create", { from: { kind: "built-in", id: "clean" }, name: "A theme I had" }))
      ).id;
    } else form.theme = has ? await themeOfMine(world, is) : await themeCalled(world, is);
  return { form, isDeleted };
}
async function themeOfMine(world: World, name: string): Promise<string> {
  const { themes } = await (await world.client()).request("overlayThemes.list", {});
  if (OVERLAY_THEMES.some((one) => one.name === name) || themes.some((one) => one.name === name)) return themeCalled(world, name);
  return (await world.puts((client) => client.request("overlayThemes.create", { from: { kind: "built-in", id: "marquee" }, name }))).id;
}
const themeOnStream = async (world: World): Promise<string> => (await (await world.client()).request("overlayTheme.get", {})).theme;
async function haveGame(world: World, name: string, rows: Under["rows"]): Promise<void> {
  const { form, isDeleted } = await gameWith(world, rows, true);
  const theme = form.theme ?? (await themeOnStream(world));
  await world.puts((client) => client.request("gameLayouts.add", { name, group: form.group ?? null, theme: theme }));
  if (isDeleted) await world.puts((client) => client.request("overlayThemes.remove", { id: theme }));
}
Given("I have no games", async (world: World) => {
  const client = await world.client();
  for (const { id } of (await gamesNow(world)).games) await client.request("gameLayouts.remove", { id });
  expect((await gamesNow(world)).games).toEqual([]);
});
Given("I have the game {string}", (world: World, name: string) => haveGame(world, name, []));
Given("I have the game {string}, with:", (world: World, name: string, { rows }: Under) => haveGame(world, name, rows));
Given("I have the game {string}, with layouts of its own and the theme {string}", async (world: World, name: string, theme: string) => {
  await haveWorkspace(world, name, []);
  await haveGame(world, name, [
    { what: "Layouts", is: name },
    { what: "Theme", is: theme },
  ]);
});
When("I add the game {string} with the theme {string}", async (world: World, name: string, called: string) => {
  const theme = await themeCalled(world, called);
  await world.does((client) => client.request("gameLayouts.add", { name, group: null, theme }));
});
When("I add the game {string} with the layouts of {string}", async (world: World, name: string, of: string) => {
  const { group, theme } = await gameCalled(world, of);
  await world.does((client) => client.request("gameLayouts.add", { name, group, theme }));
});
When("I change the layouts of {string}", async (world: World, name: string) => {
  const { group } = await gameCalled(world, name);
  const [first] = (await layoutsNow(world, group)).layouts;
  await world.does((client) => client.request("overlayLayout.add", { layout: first!.id, widget: { type: "chat" } }));
});
/** steps/viewers/games.ts says this for both as well. */
export async function changesGame(world: World, name: string, { rows }: Pick<Under, "rows">): Promise<void> {
  const { id } = await gameCalled(world, name);
  const { form } = await gameWith(world, rows);
  await world.does((client) => client.request("gameLayouts.update", { id, ...(form as object) }));
}
When("I delete the game {string}", async (world: World, name: string) => {
  const { id } = await gameCalled(world, name);
  await world.does(async (client) => {
    const { removed } = await client.request("gameLayouts.remove", { id });
    world.undo = (later) => later.request("gameLayouts.restore", { removed });
    return { message: `${name} deleted` };
  });
});
/** Picked on the dashboard. "Default" is no game. */
const picks = async (world: World, name: string): Promise<void> => {
  const id = name === DEFAULT ? null : (await gameCalled(world, name)).id;
  await world.does(async (client) => ({ message: (await client.request("gameLayouts.use", { id })).note }));
};
When("I choose the game {string}", picks);
/** The viewers' games are "the game" as well: steps/viewers/games.ts says it for both. */
export async function hasInIt(world: World, name: string, { rows }: Pick<Under, "rows">): Promise<void> {
  const { group, theme, wrong } = await gameCalled(world, name);
  const { form } = await gameWith(world, rows);
  expect(wrong).toEqual([]);
  expect({ group, theme }).toMatchObject(form);
}

// ------------------------------------------------------------ on stream

Given("the game {string} is on stream", async (world: World, name: string) => {
  await world.overlay.ready();
  await picks(world, name);
  await isGame(world, name);
});
const isGame = async (world: World, name: string): Promise<void> => {
  const { game, games } = await gamesNow(world);
  const told = world.answered.length > 0 ? `I was told: ${world.answered.join(" ")}` : "I was told nothing";
  expect({ "the game on stream": games.find(({ id }) => id === game)?.name ?? DEFAULT }, told).toEqual({ "the game on stream": name });
  const its = games.find(({ id }) => id === game);
  await isWorkspace(world, its && !its.wrong.includes("layouts-gone") ? its.group : null);
};
/** By the layout each page on air was given, and by what ShowSteward says of it. */
async function isWorkspace(world: World, group: string | null): Promise<void> {
  const { groups } = await gamesNow(world);
  const wanted = groups.find(({ id }) => id === group)!;
  await world.time.sees(
    async () => {
      const inUse = (await gamesNow(world)).groups.find((one) => one.inUse)?.name;
      expect({ "the workspace on stream": inUse }).toEqual({ "the workspace on stream": wanted.name });
      for (const page of world.overlay.onAir()) {
        const id = page.state?.layout.id;
        // The page of a source that only another workspace has is empty.
        if (page.state?.layout.widgets.length === 0) continue;
        const whose = groups.find(({ layouts }) => layouts.some((layout) => layout.id === id))?.name;
        expect({ "a page on air is of the workspace": whose }).toEqual({ "a page on air is of the workspace": wanted.name });
      }
    },
    500,
    5_000,
  );
}
Then("the game {string} is on stream", isGame);
Then("the workspace {string} is on stream", async (world: World, name: string) => isWorkspace(world, (await workspaceCalled(world, name)).id));
/** By what the pages on air draw with; ShowSteward alone is asked while there are none. */
Then("the theme {string} is on stream", async (world: World, name: string) => {
  const wanted = await themeCalled(world, name);
  await world.time.sees(
    async () => {
      expect({ "the theme on stream": await themeOnStream(world) }).toEqual({ "the theme on stream": wanted });
      for (const { state } of world.overlay.onAir())
        if (wanted.startsWith("own-")) expect(state?.theme?.own, "a page on air draws with a theme of mine").toBeDefined();
        else expect({ "a page on air draws with": state?.theme?.look }).toEqual({ "a page on air draws with": wanted });
    },
    500,
    5_000,
  );
});

/** In every scene: the overlay sources with their eye on are those of this game's layouts for the scene, and nobody else's. */
Then("OBS draws the overlay sources of {string} only", async (world: World, name: string) => {
  const { games, groups } = await gamesNow(world);
  const game = games.find((one) => one.name === name);
  const { id: group } = groups.find(({ id }) => id === (game?.group ?? null))!;
  const { layouts, scenes } = await layoutsNow(world, group);
  const numbers = new Map(layouts.map((layout) => [layout.id, layout.number]));
  // It follows a moment after the game is picked.
  await world.time.sees(
    () => {
      const drawn = world.obs.it.scenes.map(({ name: scene, items }) => {
        const its = items.flatMap(({ enabled, sourceUuid }) => {
          const number = numberAt(world.obs.it.inputs.find(({ uuid }) => uuid === sourceUuid)?.settings?.url);
          return enabled && number !== null ? [number] : [];
        });
        return { scene, draws: its };
      });
      const wanted = world.obs.it.scenes.map(({ name: scene, uuid }) => {
        const layout = scenes.find((one) => one.uuid === uuid)?.layout;
        const number = layout ? numbers.get(layout) : undefined;
        return { scene, draws: number == null ? [] : [number] };
      });
      const inWords = (all: typeof wanted): string => all.map(({ scene, draws }) => `${scene}: ${draws.join(", ") || "none"}`).join(" · ");
      if (inWords(drawn) !== inWords(wanted)) throw new Error(`OBS draws (by the number in the address) ${inWords(drawn)}\nand not ${inWords(wanted)}`);
    },
    500,
    5_000,
  );
});
