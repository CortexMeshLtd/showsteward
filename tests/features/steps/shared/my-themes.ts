/** Themes of my own, and ShowSteward's where a sentence serves both: having one, making it, what is in it, and what the overlay draws of it. */
import { expect } from "vitest";
import {
  builtInThemeParts,
  drawnTheme,
  isBuiltInOverlayTheme,
  OVERLAY_THEMES,
  overlayThemeTweak,
  type OverlayThemeFont,
  type OverlayThemeId,
  type OwnTheme,
  type ThemeAlert,
} from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { button } from "../../run/by-name.js";
import { isOn } from "../../run/fields.js";
import { beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import { aFont, aPicture } from "../../run/theme-files.js";
import { colourOf, fontOf, partCalled, saysOf, setIn, settingOf, type ThemeLook } from "../../run/theme-looks.js";
import type { Client, World } from "../../run/world.js";
import { alertCalled, sizeOf, type Alert } from "./alerts.js";
import { animationCalled } from "./rewards.js";
import { themeCalled } from "./themes.js";

type Rows = Under["rows"];
const builtIn = (name: string) => OVERLAY_THEMES.find((one) => one.name === name);

export const myThemes = async (world: World): Promise<readonly OwnTheme[]> => (await (await world.client()).request("overlayThemes.list", {})).themes;
export async function myTheme(world: World, name: string): Promise<OwnTheme> {
  const all = await myThemes(world);
  const found = all.find((one) => one.name === name);
  if (!found) throw new Error(`I have no theme "${name}". There are: ${all.map((one) => one.name).join(" · ") || "none"}`);
  return found;
}

// ------------------------------------------------------------ what is in one

/** "Raid", or "Cheer, 1,000 bits or more" for one size of it. */
export function alertPart(name: string): { alert: Alert; size: ReturnType<typeof sizeOf> | null } {
  const [, alert = name, size] = /^([^,]+), (.*)$/.exec(name) ?? [];
  return { alert: alertCalled(alert.toLowerCase()), size: size === undefined ? null : sizeOf(size.replace(/ (?:bits|subs|viewers)\b/, "")) };
}
const isAlert = (name: string): boolean => {
  try {
    return alertPart(name) !== null;
  } catch {
    return false;
  }
};
/** What a row of a theme's table is of: "Raid's animation", and "Raid" alone. */
const animationOf = (what: string): string | null => /^(.*)'s animation$/.exec(what)?.[1] ?? (isAlert(what) ? what : null);
async function alertIn(world: World, theme: string, name: string): Promise<ThemeAlert | undefined> {
  const { alert, size } = alertPart(name);
  const client = await world.client();
  const { alerts } = await client.request("themeAlerts.list", { theme });
  if (size === null) return alerts.find((one) => one.alert === STARTER_ALERT_IDS[alert] && one.variation === null);
  const { variations } = await client.request("alerts.get", { id: STARTER_ALERT_IDS[alert] });
  const number = variations.find(({ min, max }) => min === size.min && max === size.max)?.number;
  return alerts.find((one) => one.alert === STARTER_ALERT_IDS[alert] && one.variation === (number ?? -1));
}
/** The alert whose animation was picked last, in the theme it was picked in: its "Use Cosy's own" is still there. */
export const lookedAt = new WeakMap<World, { theme: string; key: string }>();
for (const { name } of OVERLAY_THEMES)
  button(`Use ${name}'s own`, async (world) => {
    const it = lookedAt.get(world);
    if (!it) throw new Error("No alert's animation was picked before this");
    return (await world.client()).request("themeAlerts.pick", { ...it, animation: null });
  });
/** "Creeper pop, one of mine"; or "Cosy's", which is the theme's own. */
async function picks(world: World, theme: string, name: string, is: string): Promise<void> {
  const row = await alertIn(world, theme, name);
  if (!row) throw new Error(`There is no such alert: "${name}"`);
  const animation = is.endsWith("'s") ? null : await animationCalled(world, is.replace(/, one of mine$/, ""));
  await world.puts((client) => client.request("themeAlerts.pick", { theme, key: row.key, animation }));
  lookedAt.set(world, { theme, key: row.key });
}
async function playsIn(world: World, theme: string, name: string): Promise<string> {
  const row = await alertIn(world, theme, name);
  if (!row) return "no such size";
  if (row.pick !== null && !row.pickGone) return row.name;
  const ours = OVERLAY_THEMES.find(({ id }) => row.own.startsWith(`${id}-`));
  return `${ours?.name ?? row.own}'s`;
}

/** What else a theme has, which another file of sentences knows: its HTML. False, or nothing: it doesn't know that row. */
interface More {
  set(world: World, theme: OwnTheme, what: string, is: string): Promise<boolean>;
  get(world: World, theme: OwnTheme, what: string, is: string): Promise<string | undefined>;
}
const more: More[] = [];
export const alsoInATheme = (it: More): void => void more.push(it);

/** A theme's look, by the names of what is in it. */
export const lookOf = (theme: Pick<OwnTheme, "look" | "parts" | "picture" | "font">): ThemeLook => ({
  from: theme.look,
  parts: theme.parts,
  picture: theme.picture?.name ?? null,
  font: theme.font && nameOfFont(theme.font.name),
});
const nameOfFont = (file: string): string => file.replace(/\.\w+$/, "");

type Draft = Pick<OwnTheme, "parts" | "picture" | "font" | "knobs">;
/** The draft with this row in it, as its page changes it; null for what isn't in a theme's look. */
async function withRow(world: World, draft: Draft, from: OverlayThemeId, what: string, is: string): Promise<Draft | null> {
  const it = settingOf(what);
  if (!it) return null;
  let next = draft;
  if (it.name === "picture" && is !== "none") next = { ...next, picture: await aPicture(world, is) };
  if (it.name === "font" && fontOf(is) === "own") next = { ...next, font: await aFont(world, is) };
  return { ...next, parts: setIn(next.parts, it.part, it.name, is, from) };
}

async function changes(world: World, name: string, rows: Rows, by: (work: (client: Client) => Promise<unknown>) => Promise<unknown>): Promise<void> {
  const ours = builtIn(name);
  if (ours) return tweaks(world, ours.id, rows, by);
  const theme = await myTheme(world, name);
  let draft: Draft = theme;
  const left: Rows = [];
  for (const row of rows) {
    const next = await withRow(world, draft, theme.look, row.what ?? "", row.is ?? "");
    if (next) draft = next;
    else left.push(row);
  }
  const { parts, picture, font, knobs } = draft;
  if (draft !== theme)
    await by((client) =>
      client.request("overlayThemes.save", {
        id: theme.id,
        name,
        parts,
        picture,
        font,
        ...(knobs ? { knobs } : {}),
        html: [],
        keepFiles: true,
        readAt: theme.updated,
      }),
    );
  for (const { what = "", is = "" } of left) {
    const alert = animationOf(what);
    if (alert !== null) await picks(world, theme.id, alert, is);
    else if (!(await anyOf(more, (one) => one.set(world, theme, what, is)))) throw new Error(`Say what "${what}" of a theme is, in steps/shared/my-themes.ts`);
  }
  await leaves(world, name);
}
async function anyOf<T>(all: readonly T[], does: (one: T) => Promise<boolean>): Promise<boolean> {
  for (const one of all) if (await does(one)) return true;
  return false;
}
/** What the card of one of ShowSteward's has: its colour and its font. All else of one is picked for its alerts. */
async function tweaks(world: World, theme: OverlayThemeId, rows: Rows, by: (work: (client: Client) => Promise<unknown>) => Promise<unknown>): Promise<void> {
  for (const { what = "", is = "" } of rows) {
    const alert = animationOf(what);
    if (alert !== null) await picks(world, theme, alert, is);
    else if (what === "Colour" || what === "Accent") {
      const accent = is === "its first one" ? null : colourOf(is, theme);
      await by((client) => client.request("overlayTheme.tweak", { theme, accent }));
    } else if (what === "Font") {
      const font = is === "Theme default" ? "theme" : (fontOf(is) as OverlayThemeFont);
      await by((client) => client.request("overlayTheme.tweak", { theme, font }));
    } else throw new Error(`The card of a theme of ShowSteward's has no "${what}"`);
  }
}

/** All that is so of a theme, for one that must stay as it is. When it was saved is no part of that. */
async function allOf(world: World, name: string): Promise<unknown> {
  const client = await world.client();
  const theme = builtIn(name)?.id ?? (await myThemes(world)).find((one) => one.name === name)?.id;
  if (!theme) return null;
  const { alerts } = await client.request("themeAlerts.list", { theme });
  const plays = alerts.map(({ key, name: animation }) => ({ key, animation }));
  if (isBuiltInOverlayTheme(theme)) return { ...overlayThemeTweak(await client.request("overlayTheme.get", {}), theme), plays };
  const { updated: _updated, useOnSave: _use, ...rest } = await myTheme(world, name);
  const { assets } = await client.request("assets.list", {});
  const files = [rest.picture?.asset, rest.font?.asset].filter(Boolean).map((id) => assets.find((one) => one.id === id)?.name ?? `${id} has gone`);
  return { ...rest, files, plays };
}
const left = new WeakMap<World, Map<string, unknown>>();
/** I have just changed it: how it is now is how I leave it. */
async function leaves(world: World, name: string): Promise<void> {
  const all = left.get(world) ?? new Map<string, unknown>();
  left.set(world, all.set(name, await allOf(world, name)));
}
beforeWhen(/^the theme "(.*)" is as I left it$/, async (world, name) => {
  if (left.get(world)?.has(name) !== true && (await allOf(world, name)) !== null) await leaves(world, name);
});
Then("the theme {string} is as I left it", async (world: World, name: string) => {
  const was = left.get(world)?.get(name);
  if (!was) throw new Error(`I had no theme "${name}"`);
  expect(await allOf(world, name)).toEqual(was);
});

for (const Is of [Given, Then])
  Is("the theme {string} has:", async (world: World, name: string, { rows }: Under) => {
    if (Is === Given) await changes(world, name, rows, world.puts.bind(world));
    await world.time.settle();
    const theme = await themeCalled(world, name);
    const ours = builtIn(name);
    const mine = ours ? null : await myTheme(world, name);
    const look = mine ? lookOf(mine) : await lookOfOurs(world, ours!.id);
    const is = [];
    for (const { what = "", is: said = "" } of rows) {
      const alert = animationOf(what);
      const setting = alert === null ? settingOf(what) : null;
      if (alert !== null) is.push({ what, is: await playsIn(world, theme, alert) });
      else if (setting) is.push({ what, is: saysOf(look, setting.part, setting.name, said) + sizeOfPicture(mine, setting.name, said) });
      else is.push({ what, is: mine ? await elsewhere(world, mine, what, said) : "a theme of ShowSteward's has none" });
    }
    expect(is).toEqual(rows.map((row) => ({ ...row, is: plainly(row.is ?? "") })));
  });
const plainly = (is: string): string => is.replace(/, one of mine$/, "");
/** "Castle.png, 1920 × 1080", where a scenario says how large. */
const sizeOfPicture = (theme: OwnTheme | null, setting: string, said: string): string =>
  setting === "picture" && said.includes("×") ? `, ${theme?.picture?.width} × ${theme?.picture?.height}` : "";
async function elsewhere(world: World, theme: OwnTheme, what: string, said: string): Promise<string> {
  for (const one of more) {
    const is = await one.get(world, theme, what, said);
    if (is !== undefined) return is;
  }
  throw new Error(`Say what "${what}" of a theme is, in steps/shared/my-themes.ts`);
}
async function lookOfOurs(world: World, id: OverlayThemeId): Promise<ThemeLook> {
  const tweak = overlayThemeTweak(await (await world.client()).request("overlayTheme.get", {}), id);
  return { from: id, parts: builtInThemeParts(id, tweak), picture: null, font: null };
}

// ------------------------------------------------------------ having one, and making it

type Start = { kind: "scratch" } | { kind: "built-in"; id: OverlayThemeId } | { kind: "own"; id: string };
/** The theme it is a copy of, by its name. One that says nothing of it is a copy of the one of ShowSteward's in its name ("Creeper Cosy"), if any. */
async function startOf(world: World, name: string, from: string | undefined): Promise<Start> {
  if (from !== undefined) {
    const id = await themeCalled(world, from);
    return isBuiltInOverlayTheme(id) ? { kind: "built-in", id } : { kind: "own", id };
  }
  const inName = OVERLAY_THEMES.find((one) => name.split(/\W+/).includes(one.name));
  return inName ? { kind: "built-in", id: inName.id } : { kind: "scratch" };
}
const COPY_OF = "Copy of";
const ON_STREAM = "Put it on my stream with the change";
/** As its page makes one: the copy first, and then what I change in it. */
async function makes(world: World, name: string, rows: Rows, by: (work: (client: Client) => Promise<unknown>) => Promise<unknown>): Promise<void> {
  const said = (what: string): string | undefined => rows.find((row) => row.what === what)?.is;
  const from = await startOf(world, name, said(COPY_OF));
  const use = said(ON_STREAM);
  await by((client) => client.request("overlayThemes.create", { name, from, ...(use !== undefined && isOn(use) ? { useOnSave: true } : {}) }));
  const rest = rows.filter(({ what }) => what !== COPY_OF && what !== ON_STREAM);
  if (rest.length > 0) await changes(world, name, rest, by);
  else if ((await myThemes(world)).some((one) => one.name === name)) await leaves(world, name);
}
export async function haveTheme(world: World, name: string, rows: Rows = []): Promise<void> {
  if ((await myThemes(world)).some((one) => one.name === name)) return rows.length > 0 ? changes(world, name, rows, world.puts.bind(world)) : undefined;
  await makes(world, name, rows, world.puts.bind(world));
}
Given("I have the theme {string}", (world: World, name: string) => haveTheme(world, name));
Given("I have the theme {string}, with:", (world: World, name: string, { rows }: Under) => haveTheme(world, name, rows));
/** The first is the first I made. Under "picture" and the like is what each has. */
Given("I have these themes:", async (world: World, { rows }: Under) => {
  for (const { name = "", ...has } of rows)
    await haveTheme(
      world,
      name,
      Object.entries(has).flatMap(([what, is]) => (is ? [{ what: what[0]!.toUpperCase() + what.slice(1), is }] : [])),
    );
});
Given("I have {int} themes", async (world: World, count: number) => {
  for (let i = (await myThemes(world)).length; i < count; i++)
    await world.puts((client) => client.request("overlayThemes.create", { name: `Theme ${i + 1}`, from: { kind: "scratch" } }));
  expect(await myThemes(world)).toHaveLength(count);
});
When("I make the theme {string}", (world: World, name: string) => makes(world, name, [], world.does.bind(world)));
When("I make the theme {string}, with:", (world: World, name: string, { rows }: Under) => makes(world, name, rows, world.does.bind(world)));
When("I change the theme {string} to have:", (world: World, name: string, { rows }: Under) => changes(world, name, rows, world.does.bind(world)));
/** Not by me: what I left is as I left it all the same. */
export const changedThere = (world: World, name: string, rows: Rows): Promise<void> => changes(world, name, rows, world.puts.bind(world));
When("the theme {string} is changed in another window to have:", (world: World, name: string, { rows }: Under) => changedThere(world, name, rows));
When("the theme {string} is deleted in another window", async (world: World, name: string) => {
  const { id } = await myTheme(world, name);
  await world.puts((client) => client.request("overlayThemes.remove", { id, switchTo: null }));
  await world.time.settle();
});

Then("there is no theme {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect((await myThemes(world)).map((one) => one.name)).not.toContain(name);
});
Then("my themes are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  expect((await myThemes(world)).map(({ name }) => name).sort()).toEqual(rows.map(({ name = "" }) => name).sort());
});
Then("{string} is still a built-in theme", async (world: World, name: string) => {
  expect(builtIn(name)).toBeDefined();
  expect(await myThemes(world)).toEqual([]);
});

// ------------------------------------------------------------ deleting one

const deletes =
  (animations?: "base" | "delete") =>
  async (world: World, name: string, instead?: string | Under): Promise<void> => {
    const { id } = await myTheme(world, name);
    const switchTo = typeof instead === "string" ? await themeCalled(world, instead) : null;
    await world.does((client) => client.request("overlayThemes.remove", { id, switchTo, ...(animations ? { animations } : {}) }));
  };
When("I delete the theme {string}", deletes());
When("I delete the theme {string} and use {string} instead", deletes());
When("I delete the theme {string}, and keep the animations in it", deletes("base"));
When("I delete the theme {string}, and the animations in it", deletes("delete"));

// ------------------------------------------------------------ what the overlay draws of it

/** What is drawn of one part that is no setting of the theme's: its HTML. */
type Draws = (world: World, part: string, what: string, is: string) => Promise<string | undefined>;
const drawing: Draws[] = [];
export const alsoDrawn = (draws: Draws): void => void drawing.push(draws);
/** The theme the pages on air were sent, as their player draws it. */
async function drawnNow(world: World): Promise<ThemeLook> {
  const [page] = world.overlay.onAir();
  if (!page?.state) throw new Error("No overlay is on air");
  const { info, parts, picture, font } = drawnTheme(page.state.theme ?? { look: "marquee", accent: null, font: "theme" });
  const client = await world.client();
  /** Its name in my files, where the page can really have it. */
  const nameOf = async (asset: string): Promise<string> => {
    const { status } = await fetch(new URL(`/assets/${encodeURIComponent(asset)}`, page.address));
    if (status !== 200) return `a file the page can't have (${status})`;
    return (await client.request("assets.get", { id: asset })).name;
  };
  return { from: info.id, parts, picture: picture && (await nameOf(picture)), font: font && nameOfFont(await nameOf(font.asset)) };
}
Then("on stream, the theme draws:", async (world: World, { rows }: Under) => {
  await world.time.sees(
    async () => {
      const look = await drawnNow(world);
      const is = [];
      for (const { part = "", what = "", is: said = "" } of rows) {
        const id = partCalled(part);
        const setting = id && settingOf(`${part}${part.endsWith("s") ? "'" : "'s"} ${what.toLowerCase()}`);
        if (setting) is.push({ part, what, is: saysOf(look, id, setting.name, said) });
        else is.push({ part, what, is: await drawnElsewhere(world, part, what, said) });
      }
      expect(is).toEqual(rows);
    },
    100,
    2_000,
  );
});
async function drawnElsewhere(world: World, part: string, what: string, said: string): Promise<string> {
  for (const draws of drawing) {
    const is = await draws(world, part, what, said);
    if (is !== undefined) return is;
  }
  throw new Error(`Say what "${what}" of "${part}" is on stream, in steps/shared/my-themes.ts`);
}
