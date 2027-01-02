/** Games as files: exporting one, looking at one, adding it, and what is left of it. */
import { existsSync } from "node:fs";
import path from "node:path";
import { expect } from "vitest";
import { GAME_LAYOUT_LIMITS, gameFileName, OVERLAY_LAYOUT_LIMITS, OWN_THEME_LIMITS, type GameFileInspection } from "../../../../packages/protocol/src/index.js";
import { COLOUR_IN_FILE, gameInAFile, otherFile } from "../../run/game-files.js";
import { savedIn } from "../../run/own-html.js";
import { at, Given, ownWay, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { gameCalled, gamesNow, workspaceCalled } from "../shared/games.js";
import { alsoInATheme } from "../shared/my-themes.js";
import { themeCalled } from "../shared/themes.js";
import { undoes } from "../shared/undo.js";
import { looksAtProfile } from "./games-kept.js";

const Core = at("core");
const DOWNLOADS = "D:\\Downloads";

// ------------------------------------------------------------ out

const exports = async (world: World, name: string, theme: boolean): Promise<void> => {
  const { id } = await gameCalled(world, name);
  const folder = await (await world.disk()).folder(DOWNLOADS);
  // Beside one that is there, as the window that asks where to save it offers.
  const { name: called, ext } = path.parse(gameFileName(name));
  let file = path.join(folder, called + ext);
  for (let n = 2; existsSync(file); n++) file = path.join(folder, `${called}-${n}${ext}`);
  await world.does(async (client) => {
    const { notes } = await client.request("gameLayouts.exportCheck", { id });
    const result = await client.request("gameLayouts.export", { id, path: file, theme });
    return result.saved ? { message: notes.join(" ") } : { reason: `${result.title}. ${result.reason}` };
  });
};
Core.When("I export the game {string}", (world: World, name: string) => exports(world, name, true));
Core.When("I export the game {string} without its theme", (world: World, name: string) => exports(world, name, false));

// ------------------------------------------------------------ in

Given("I have the file {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const otherwise = rows.find(({ what }) => what === "What it is")?.is;
  await (await world.disk()).write(`${DOWNLOADS}\\${name}`, otherwise === undefined ? await gameInAFile(name, rows) : await otherFile(otherwise));
});
/** OBS has been closed since before I had ShowSteward. */
Given("ShowSteward has never seen my scenes in OBS", async (world: World) => {
  await world.obs.closes();
  await world.keepInstead("overlay-scenes", () => ({}));
});
When("another program writes something else in the file {string}", async (world: World, name: string) => {
  const disk = await world.disk();
  // As many layouts as before: only what is in it tells the two apart.
  const rows = [
    { what: "Game", is: "Something else" },
    { what: "Layouts", is: "Main for Live Scene, and Building for BRB" },
  ];
  await disk.write(disk.said(await disk.find(name)), await gameInAFile(name, rows));
});

/** The file I looked at last, and what ShowSteward said was in it. */
const looked = new WeakMap<World, { file: string; found: Extract<GameFileInspection, { ok: true }> }>();
const looksIn = async (world: World, name: string): Promise<void> => {
  const file = await (await world.disk()).find(name);
  // My whole set-up, and not a game: another page of ShowSteward's.
  if (name.endsWith(".showsteward")) return looksAtProfile(world, file);
  looked.delete(world);
  await world.does(async (client) => {
    const found = await client.request("gameLayouts.inspect", { path: file });
    if (!found.ok) return { message: found.refusal.title, reason: found.refusal.text };
    looked.set(world, { file, found });
    return {};
  });
};
Core.When("I choose the file {string}", looksIn);

/** As the window has it: the name it offers, each layout on the scene of the same name, and the HTML I say to keep. */
function adds(world: World, rows: Under["rows"] = []) {
  const it = looked.get(world);
  if (!it) throw new Error(`I haven't looked at a file that can be added: ${world.answered.join(" ")}`);
  const { file, found } = it;
  const scenes = found.layouts.map(({ match }) => match);
  let isHtmlKept = false;
  for (const { what = "", is = "" } of rows) {
    const layout = /^Scene for (.+)$/.exec(what)?.[1];
    const at = found.layouts.findIndex(({ name }) => name === layout);
    if (what === "Its HTML") isHtmlKept = is === "kept";
    else if (at < 0) throw new Error(`Say what "${what}" of adding a game is, in steps/overlays/game-files.ts`);
    else {
      scenes[at] = found.scenes.find(({ name }) => name === is) ?? null;
      if (!scenes[at]) throw new Error(`ShowSteward has no scene "${is}" to choose. It has: ${found.scenes.map(({ name }) => name).join(" · ")}`);
    }
  }
  const looks = isHtmlKept ? (found.theme?.looks ?? []).flatMap(({ hash }) => (hash ? [hash] : [])) : [];
  return { path: file, hash: found.hash, name: found.suggested, scenes, looks };
}
Then("my theme {string} has my own HTML for {string}", async (world: World, on: string, name: string) => {
  expect((await savedIn(world, await themeCalled(world, on), name)).own, `"${name}" in "${on}" has HTML of its own`).toBe(true);
});
alsoInATheme({
  set: () => Promise.resolve(false),
  async get(world, { id, parts }, what, is) {
    if (what === "Colours" && is === "those in the file") {
      const other = Object.values(parts).filter(({ accent }) => accent !== COLOUR_IN_FILE);
      return other.length === 0 ? is : JSON.stringify(other);
    }
    if (what === "The HTML of Goal bar" && is === "that of the theme it was made from")
      return (await savedIn(world, id, "Goal bar")).own ? "HTML of its own" : is;
    return undefined;
  },
});
/** Each game I added from a file, by what I was told of it: its Undo is there for a while, whatever I do meanwhile. */
const added = new WeakMap<World, Record<string, string>>();
undoes((world, words) => {
  const id = added.get(world)?.[words];
  if (id === undefined) return Promise.resolve(null);
  return Promise.resolve(async () => {
    const back = await (await world.client()).request("gameLayouts.undoImport", { id });
    return back.ok ? { message: back.kept.join(" ") } : back;
  });
});
const addsIt = async (world: World, rows?: Under["rows"]): Promise<void> => {
  const params = adds(world, rows);
  await world.does(async (client) => {
    const { id, name, problem } = await client.request("gameLayouts.import", params);
    const words = `${name} added. Pick it on the Dashboard to use it.`;
    added.set(world, { ...added.get(world), [words]: id });
    return { message: words, reason: problem };
  });
};
Core.When("I add the game from the file", (world: World) => addsIt(world));
Core.When("I add the game from the file, with:", (world: World, { rows }: Under) => addsIt(world, rows));
Given("I added the game {string} from a friend's file", async (world: World, name: string) => {
  const disk = await world.disk();
  const file = `${name.replace(/ \d+$/, "").toLowerCase().replaceAll(" ", "-")}.showsteward-game`;
  if ((await disk.every(file)).length === 0) await disk.write(`${DOWNLOADS}\\${file}`, await gameInAFile(file, []));
  await looksIn(world, file);
  await addsIt(world);
  await gameCalled(world, name);
});
/** It goes just as the game itself is about to be written, with all that goes before it there already. */
When("ShowSteward crashes while it adds the game from the file", async (world: World) => {
  const params = adds(world);
  const client = await world.client();
  const { is } = (await world.disk()).waitsAt(/[\\/]overlay-layout\.json$/);
  let isThere = false;
  void is.then(() => (isThere = true));
  // Nobody hears the answer: it is gone by then.
  client.request("gameLayouts.import", params).catch(() => undefined);
  await world.time.sees(() => expect(isThere, "it has come to writing the game").toBe(true), 50, 10_000);
  await world.crash();
});

// ------------------------------------------------------------ what there is of it

const isThere: Record<string, (world: World, name: string) => Promise<boolean>> = {
  game: async (world, name) => (await gamesNow(world)).games.some((one) => one.name === name),
  workspace: async (world, name) => (await gamesNow(world)).groups.some((one) => one.name === name),
  theme: async (world, name) => (await (await world.client()).request("overlayThemes.list", {})).themes.some((one) => one.name === name),
  counter: async (world, name) => (await world.counters.named(name)) !== null,
};
const PICTURE = "the picture from the file";
/** Its things by name, and its picture, which is the only one a story like this has. */
async function has(world: World, what: string): Promise<boolean> {
  if (what === PICTURE) return (await (await world.client()).request("assets.list", { origin: "mine" })).assets.length > 0;
  const [, kind = "", name = ""] = /^the (\w+) "(.+)"$/.exec(what) ?? [];
  const look = isThere[kind];
  if (!look) throw new Error(`Say how "${what}" is looked for, in steps/overlays/game-files.ts`);
  return look(world, name);
}
Then("I have none of these:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const still: string[] = [];
  for (const { what = "" } of rows) if (await has(world, what)) still.push(what);
  expect(still, "what I have still").toEqual([]);
});
/** What there may be after it was taken out again: all that came with it but what I am told stays. */
Then("nothing else from the file is left", async (world: World) => {
  const it = looked.get(world)?.found;
  if (!it) throw new Error("I haven't added a game from a file");
  const said = world.answered.join(" ");
  const its: [thing: string, stays: RegExp][] = [
    [`the game "${it.suggested}"`, /^$/],
    [`the workspace "${it.suggested}"`, /Its layouts stay/],
    ...(it.theme?.own ? ([[`the theme "${it.theme.name}"`, new RegExp(`${it.theme.name.replace(/[()]/g, "\\$&")} stays`)]] as [string, RegExp][]) : []),
    ...it.adds.counters.map((name): [string, RegExp] => [`the counter "${name}"`, new RegExp(`The counter ${name} stays`)]),
    [PICTURE, /pictures or fonts stays/],
  ];
  await world.time.settle();
  for (const [thing, stays] of its)
    expect({ [thing]: (await has(world, thing)) ? "is there" : "is gone" }).toEqual({ [thing]: stays.test(said) ? "is there" : "is gone" });
});
Then("there is no game {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect({ [name]: await isThere.game!(world, name) }).toEqual({ [name]: false });
});

// ------------------------------------------------------------ as it is fitted to my picture

const widgetsOf = async (world: World, workspace: string) => {
  const client = await world.client();
  const { layouts } = await workspaceCalled(world, workspace);
  const all = await Promise.all(layouts.map(({ id: layout }) => client.request("overlayLayout.get", { layout })));
  const canvas = all[0]!.layout.canvas;
  const widgets = all.flatMap(({ layout }) => layout.widgets);
  if (widgets.length === 0) throw new Error(`The workspace "${workspace}" has no widgets`);
  return { canvas, widgets };
};
Then("every widget of the workspace {string} is inside my canvas", async (world: World, name: string) => {
  const { canvas, widgets } = await widgetsOf(world, name);
  const outside = widgets.filter(({ x, y, width, height }) => x < 0 || y < 0 || x + width > canvas.width || y + height > canvas.height);
  expect(outside).toEqual([]);
});
/** By the middle of it: which side of the picture's middle that is, both ways. */
const cornerOf = ({ x, y, width, height }: Record<"x" | "y" | "width" | "height", number>, canvas: Record<"width" | "height", number>): string =>
  `${y + height / 2 < canvas.height / 2 ? "top" : "bottom"} ${x + width / 2 < canvas.width / 2 ? "left" : "right"}`;
Then("every widget of the workspace {string} is in the corner it was in", async (world: World, name: string) => {
  const { canvas, widgets } = await widgetsOf(world, name);
  // As the file has them, one in each corner in this order (run/game-files.ts).
  const inOrder = [...widgets].sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
  expect(inOrder.map((widget) => cornerOf(widget, canvas))).toEqual(["top left", "top right", "bottom left", "bottom right"]);
});
Given("my canvas is {int} by {int}", async (world: World, width: number, height: number) => {
  const { defaultLayout: layout } = await (await world.client()).request("overlayLayouts.get", {});
  await world.puts((client) => client.request("overlayLayout.fitCanvas", { layout, width, height }));
});

// ------------------------------------------------------------ as many as there can be

const FILLS: Record<string, (world: World) => Promise<unknown>> = {
  layouts: async (world) => {
    const client = await world.client();
    const { layouts } = await client.request("overlayLayouts.get", {});
    for (let n = layouts.length; n < OVERLAY_LAYOUT_LIMITS.layouts; n++)
      await client.request("overlayLayouts.create", { name: `Layout ${n + 1}`, start: { kind: "empty" }, scenes: [] });
  },
  games: async (world) => {
    const { games } = await gamesNow(world);
    const client = await world.client();
    for (let n = games.length; n < GAME_LAYOUT_LIMITS.games; n++)
      await client.request("gameLayouts.add", { name: `Game ${n + 1}`, group: null, theme: "clean" });
  },
  workspaces: async (world) => {
    const client = await world.client();
    // Default is one more than there can be.
    for (let n = (await gamesNow(world)).groups.length; n <= GAME_LAYOUT_LIMITS.groups; n++)
      await client.request("layoutGroups.create", { name: `Workspace ${n}` });
  },
  themes: async (world) => {
    const client = await world.client();
    for (let n = (await client.request("overlayThemes.list", {})).themes.length; n < OWN_THEME_LIMITS.themes; n++)
      await client.request("overlayThemes.create", { from: { kind: "built-in", id: "clean" }, name: `Theme ${n + 1}` });
  },
  counters: async (world) => {
    const client = await world.client();
    const { counters, max } = await client.request("counters.list", {});
    for (let n = counters.length; n < max; n++) await client.request("counters.create", { name: `Counter ${n + 1}` });
  },
};
Given("I have as many {string} as there can be", async (world: World, things: string) => {
  const fills = FILLS[things];
  if (!fills) throw new Error(`Say how there come to be as many "${things}" as there can be. There are: ${Object.keys(FILLS).join(" · ")}`);
  await world.puts(() => fills(world));
});

// ------------------------------------------------------------ a file that is no good

Given("the file {string} is damaged", async (world: World, name: string) => {
  const disk = await world.disk();
  const whole = await gameInAFile(name, []);
  // Its end never came, as when a chat app cuts a big file short.
  await disk.write(`${DOWNLOADS}\\${name}`, whole.subarray(0, Math.floor(whole.length / 2)));
});

// ------------------------------------------------------------ on the Game layouts page

const Page = at("screen");
Page.Then("I can't choose {string} for {string}", async (world: World, option: string, name: string) => {
  const list = world.windows.front().page.locator("dialog:modal").getByRole("combobox", { name, exact: true });
  const all = await list
    .locator("option")
    .evaluateAll((every) => (every as unknown as { label: string; disabled: boolean }[]).map(({ label, disabled }) => ({ label, disabled })));
  const it = all.find(({ label }) => label === option);
  if (!it) throw new Error(`"${name}" doesn't offer "${option}". It has: ${all.map(({ label }) => label).join(" · ")}`);
  expect(it).toEqual({ label: option, disabled: true });
});
Page.Then("{string} and {string} are on one line", async (world: World, one: string, other: string) => {
  const { page } = world.windows.front();
  const middle = async (name: string): Promise<number> => {
    const box = await page.locator("dialog:modal").getByRole("button", { name, exact: true }).boundingBox();
    return Math.round(box!.y + box!.height / 2);
  };
  expect(Math.abs((await middle(one)) - (await middle(other))), `how far ${one} and ${other} are from one line, in pixels`).toBeLessThanOrEqual(1);
});
/** Each game's row: what its two lists are set to, and whether it is on stream. */
ownWay("Then", "the list has:", async (world: World, { rows }: Under) => {
  const all = world.windows.front().page.getByRole("list", { name: "Games", exact: true });
  if ((await all.count()) !== 1 || !rows.every((row) => "Game" in row)) return false;
  const read = async (): Promise<Record<string, string>[]> =>
    Promise.all(
      (await all.getByRole("listitem").all()).map(async (row) => {
        const chosen = async (what: string, otherwise: number): Promise<string> => {
          const list = row.getByRole("combobox", { name: new RegExp(`^${what} for `) });
          if ((await list.count()) === 1) return list.evaluate((el) => (el as unknown as { selectedOptions: { label: string }[] }).selectedOptions[0]!.label);
          return (await row.locator(".gl-fixed").nth(otherwise).innerText()).trim();
        };
        return {
          Game: (await row.locator("b").first().innerText()).trim(),
          Layouts: await chosen("Layouts", 0),
          Theme: await chosen("Theme", 1),
          "On stream": (await row.getByText("On stream", { exact: true }).count()) > 0 ? "yes" : "",
        };
      }),
    );
  // Only the columns the story has.
  await world.time.sees(async () => expect(await read()).toMatchObject(rows), 100, 5_000);
});
