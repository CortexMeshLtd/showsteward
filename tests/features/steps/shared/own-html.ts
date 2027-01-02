/** HTML of the streamer's own, in a theme of theirs: what each widget and alert has, saved or not yet, and what viewers see of it. */
import { expect } from "vitest";
import { themeHtml } from "../../../../packages/player/src/themes/index.js";
import {
  isLookWidgetType,
  LOOK_TYPES,
  lookPlaceKey,
  lookPlaceType,
  OVERLAY_THEMES,
  type LookContent,
  type LookType,
} from "../../../../packages/protocol/src/index.js";
import {
  BUILT_IN,
  changeHtml,
  changingNow,
  hasHtml,
  hearsOf,
  htmlCalled,
  meetsHtml,
  nameOf,
  pictureOfMine,
  placeCalled,
  saveTheme,
  savedIn,
  throwAway,
  toHtml,
  unsavedIn,
  versionsOf,
} from "../../run/own-html.js";
import { kindNames, type DrawnWith, type OnShow } from "../../run/overlay-page.js";
import { setting } from "../../run/by-name.js";
import { isOn } from "../../run/fields.js";
import { beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alsoDrawn, changedThere } from "./my-themes.js";
import { themeCalled, themeOfMine } from "./themes.js";

export const NOTHING = "nothing of its own";

// ------------------------------------------------------------ what the story takes for granted

/** The goal bar of these stories: its own words say so where it matters ("Nether fund, £35 of £100"). */
const GOAL = { label: "Nether fund", current: 35, target: 100, currency: "GBP" };
async function itsGoal(world: World): Promise<void> {
  const client = await world.client();
  const { defaultLayout: layout } = await client.request("overlayLayouts.get", {});
  const { widgets } = await client.request("overlayWidgets.list", { layout });
  const goal = widgets.find((widget) => widget.type === "goal" && widget.props.label !== GOAL.label);
  if (goal) await world.puts(() => client.request("overlayWidgets.setProps", { layout, id: goal.id, props: GOAL, merge: true }));
}
/** The goal bar of these stories, also before a story in which I then take everything off my overlay. */
export async function goalIsThere(world: World): Promise<void> {
  await world.overlay.hasWidget("goal");
  await itsGoal(world);
  await world.overlay.ready();
}
/** The widgets the story speaks of are on my overlay, and it is on stream. */
export async function widgetsAreThere(world: World): Promise<void> {
  const client = await world.client();
  const { defaultLayout } = await client.request("overlayLayouts.get", {});
  const there = async () => (await client.request("overlayWidgets.list", { layout: defaultLayout })).widgets;
  if (!world.story.some((text) => /^I have the layout|^my overlay is empty/.test(text)))
    for (const type of LOOK_TYPES.filter(isLookWidgetType)) {
      if (!world.story.some((text) => kindNames(type).some((name) => text.includes(`"${name}"`) || text === name))) continue;
      const before = (await there()).some((widget) => widget.type === type);
      if (!before) await world.overlay.hasWidget(type);
      const image = type === "image" && (await there()).find((widget) => widget.type === "image" && !widget.props.asset);
      if (image) {
        const props = { asset: await pictureOfMine(world) };
        await world.puts(() => client.request("overlayWidgets.setProps", { layout: defaultLayout, id: image.id, props, merge: true }));
      }
      if (type === "goal") await itsGoal(world);
    }
  await world.overlay.ready();
}

Given("my overlay is empty", async (world: World) => {
  const client = await world.client();
  const { defaultLayout: layout } = await client.request("overlayLayouts.get", {});
  // Alerts and effects are on every layout, and nothing of theirs is a widget I added.
  const added = async () => (await client.request("overlayLayout.get", { layout })).layout.widgets.filter(({ type }) => type !== "animation-stage");
  for (const { id } of await added()) await client.request("overlayLayout.remove", { layout, id });
  await world.time.settle();
  expect(await added()).toEqual([]);
});

// ------------------------------------------------------------ in a theme

Given("my theme {string} has my own HTML for {string}", async (world: World, on: string, name: string) => {
  await hasHtml(world, await themeOfMine(world, on), name, "my own HTML");
  await widgetsAreThere(world);
});
Given("my theme {string} has my own HTML for:", async (world: World, on: string, { rows }: Under) => {
  const theme = await themeOfMine(world, on);
  const kinds = new Set<LookType>();
  for (const name of rows.flatMap((row) => Object.values(row))) {
    // For a kind of widget and for one of them by itself: two that can be told apart.
    const kind = lookPlaceType(await placeCalled(world, name));
    await hasHtml(world, theme, name, kinds.has(kind) ? `my own HTML for ${name}` : "my own HTML");
    kinds.add(kind);
  }
  await widgetsAreThere(world);
});
Given("in the theme {string}, {string} is drawn with {string}", async (world: World, on: string, name: string, html: string) => {
  await widgetsAreThere(world);
  // A theme that is built in has nothing else.
  if (html === BUILT_IN && OVERLAY_THEMES.some((one) => one.name === on)) return;
  await hasHtml(world, await themeOfMine(world, on), name, html);
});
Then("in the theme {string}, {string} is drawn with {string}", async (world: World, on: string, name: string, html: string) => {
  const it = await savedIn(world, await themeCalled(world, on), name);
  expect(html === NOTHING ? (it.own ? it.html : NOTHING) : it.html, `"${name}" in "${on}" is drawn with`).toBe(html);
});

/** In my window, and not saved. `is`: exactly this, which the story calls that from now on. */
export async function changesHtml(world: World, name: string, on: string, html: string, is?: LookContent): Promise<void> {
  const theme = await themeOfMine(world, on);
  await widgetsAreThere(world);
  const place = await placeCalled(world, name);
  if (is) meetsHtml(world, html, lookPlaceType(place), is);
  const { content, from } = await toHtml(world, theme, place, html);
  const atOnce = world.toCome.some((text) => IN_ANOTHER.test(text));
  const kept = await changeHtml(world, theme, place, content, from, atOnce);
  if (kept !== true) world.answered = [kept];
  if (!atOnce) await world.time.settle();
}
When("I change/changed the HTML of {string} in {string} to {string}", (world: World, name: string, on: string, html: string) =>
  changesHtml(world, name, on, html),
);
When("I save the theme {string}", async (world: World, on: string) => {
  const theme = await themeCalled(world, on);
  await world.does(() => saveTheme(world, theme));
});
When("I throw away my changes to {string}", async (world: World, on: string) => {
  const theme = await themeCalled(world, on);
  await world.does(() => throwAway(world, theme));
});
/** The switch of the question a copy is made with. Left alone, the copy only goes on stream when I put it there. */
const goesOn = new WeakMap<World, boolean>();
setting("Put it on my stream with the change", {
  get: (world) => Promise.resolve(goesOn.get(world) ? "on" : "off"),
  set: (world, to) => Promise.resolve(goesOn.set(world, isOn(to))),
});
When("I copy the theme {string} as {string}", async (world: World, on: string, name: string) => {
  const id = await themeCalled(world, on);
  const kind = OVERLAY_THEMES.some((one) => one.id === id) ? "built-in" : "own";
  await world.does((client) =>
    client.request("overlayThemes.create", { name, from: { kind, id } as never, ...(goesOn.get(world) ? { useOnSave: true } : {}) }),
  );
});
/** It has it open as well, and saves its own change of what I am in the middle of changing. */
export const IN_ANOTHER = /^the theme ".*" is changed in another window$/;
When("the theme {string} is changed in another window", async (world: World, on: string) => {
  const theme = await themeCalled(world, on);
  const client = await world.client();
  const place = await changingNow(world, theme);
  // I am changing nothing in it: then it is no matter what is changed there.
  if (!place) return changedThere(world, on, [{ what: "Border", is: "8 px" }]);
  const type = lookPlaceType(place);
  const content = await htmlCalled(world, "a window of its own", type);
  meetsHtml(world, "the other window's HTML", type, content);
  // No time goes by: mine isn't kept yet when this one is.
  const { look } = await client.request("widgetLooks.open", { theme, place });
  const kept = look
    ? await client.request("widgetLooks.saveDraft", { id: look.id, revision: look.revision, content })
    : await client.request("widgetLooks.start", { theme, place, content });
  if (!kept.ok) throw new Error(`The other window can't change it: ${kept.reason}`);
  const { themes } = await client.request("overlayThemes.list", {});
  const { name, parts, picture, font, knobs, updated } = themes.find((one) => one.id === theme)!;
  const html = [{ place, look: kept.look.id, revision: kept.look.revision, hash: kept.look.check.hash }];
  const saved = await client.request("overlayThemes.save", { id: theme, name, parts, picture, font, knobs, keepFiles: true, html, readAt: updated });
  await hearsOf(world, theme, place);
  if (!saved.ok) throw new Error(`The other window can't save it: ${saved.reason}`);
  await world.time.settle();
});

// ------------------------------------------------------------ not saved yet

Then("my unsaved HTML for {string} in {string} is {string}", async (world: World, name: string, on: string, html: string) => {
  const place = await placeCalled(world, name);
  const it = (await unsavedIn(world, await themeCalled(world, on))).get(lookPlaceKey(place));
  expect(it ? nameOf(world, lookPlaceType(place), it) : "none", `my unsaved HTML for "${name}" in "${on}"`).toBe(html);
});
Then("I have no unsaved HTML in {string}", async (world: World, on: string) => {
  expect([...(await unsavedIn(world, await themeCalled(world, on))).keys()], `not saved in "${on}"`).toEqual([]);
});
/** What the editor says beside it as it is opened, advice as well as mistakes. */
Then("the HTML of {string} in {string} has {string} in it, and no problems", async (world: World, name: string, on: string, words: string) => {
  const place = await placeCalled(world, name);
  const { look, builtIn, check } = await (await world.client()).request("widgetLooks.open", { theme: await themeCalled(world, on), place });
  expect((look?.current ?? builtIn).html).toContain(words);
  expect((look?.check ?? check).problems.map(({ text }) => text)).toEqual([]);
});

// ------------------------------------------------------------ versions

Given("the versions of {string} in {string} are:", async (world: World, name: string, on: string, { rows }: Under) => {
  const theme = await themeOfMine(world, on);
  await widgetsAreThere(world);
  // The first is what it had before I changed anything.
  for (const { HTML = "" } of rows.toReversed()) if (HTML !== BUILT_IN) await hasHtml(world, theme, name, HTML);
  expect((await versionsOf(world, theme, name)).map(({ version, HTML }) => ({ version, HTML }))).toEqual(rows);
});
Then("the versions of {string} in {string} are:", async (world: World, name: string, on: string, { rows }: Under) => {
  const all = await versionsOf(world, await themeCalled(world, on), name);
  expect(all.map((one) => Object.fromEntries(Object.keys(rows[0]!).map((head) => [head, one[head as keyof typeof one]])))).toEqual(rows);
});
Given("{string} has {int} versions in {string}", async (world: World, name: string, many: number, on: string) => {
  const theme = await themeOfMine(world, on);
  await widgetsAreThere(world);
  for (let nth = 1; nth < many; nth++) await hasHtml(world, theme, name, nth === 1 ? "my first change" : `my change ${nth}`);
  expect(await versionsOf(world, theme, name)).toHaveLength(many);
});
Then("{string} has {int} versions in {string}", async (world: World, name: string, many: number, on: string) => {
  expect(await versionsOf(world, await themeCalled(world, on), name), `the versions of "${name}" in "${on}"`).toHaveLength(many);
});
for (const Is of [Given, Then])
  Is("the oldest version of {string} in {string} is {string}", async (world: World, name: string, on: string, html: string) => {
    expect((await versionsOf(world, await themeCalled(world, on), name)).at(-1)?.HTML).toBe(html);
  });

// ------------------------------------------------------------ on stream

const theOne = (world: World, name: string): OnShow & { drawnWith: DrawnWith } => {
  const [one] = world.overlay.called(name);
  // An alert on its built-in card: its page is its animation's.
  if (one?.type === "play" && !one.drawnWith) return { ...one, drawnWith: { html: "", css: "", files: [], look: null } };
  if (!one?.drawnWith) throw new Error(`"${name}" isn't on stream. On stream now:\n  ${world.overlay.inWords()}`);
  return { ...one, drawnWith: one.drawnWith };
};
/** What a scenario would call what it is drawn with. A theme's own is "the built-in HTML", or that theme's by its name. */
const drawnWith = (world: World, { type, drawnWith: it }: ReturnType<typeof theOne>): string[] => {
  const kind = (type === "play" ? "alert" : type) as LookType;
  if (it.look !== null) return [nameOf(world, kind, it)];
  if (type === "play") return [BUILT_IN];
  const from = OVERLAY_THEMES.filter(({ id }) => {
    const { html, css } = themeHtml(id, kind);
    return html === it.html && css === it.css;
  });
  return [BUILT_IN, ...from.map(({ name }) => `${name}'s HTML`)];
};
/** "Creeper Cosy's HTML" is that of the built-in theme it was made from. */
const inFull = (html: string): string => {
  const from = OVERLAY_THEMES.find(({ name }) => html.endsWith("'s HTML") && html.includes(name));
  return from ? `${from.name}'s HTML` : html;
};
/** A page opens HTML of mine beside what it shows, and changes over once it is there. */
const SOON = 5_000;
for (const Is of [Given, Then])
  Is("on stream, {string} is drawn with {string}", async (world: World, name: string, html: string) => {
    if (Is === Given) await widgetsAreThere(world);
    await world.time.sees(
      () => {
        const is = drawnWith(world, theOne(world, name));
        if (!is.includes(inFull(html))) throw new Error(`"${name}" is drawn with ${is.join(", ")}, not with ${html}`);
      },
      100,
      SOON,
    );
  });

/** "mine for Goal bar": what the theme on stream has for that; "Marquee's": the one that comes with it. */
alsoDrawn(async (world, part, what, is) => {
  if (what !== "HTML") return undefined;
  const one = theOne(world, part);
  const [, of] = /^mine for (.+)$/.exec(is) ?? [];
  if (of === undefined) return drawnWith(world, one).includes(`${is} HTML`) ? is : drawnWith(world, one).join(", ");
  const { theme } = await (await world.client()).request("overlayTheme.get", {});
  const { own, html } = await savedIn(world, theme, of);
  return own && drawnWith(world, one).includes(html) ? is : drawnWith(world, one).join(", ");
});

const seen = (world: World, name: string): unknown => {
  const { words, drawnWith: it } = theOne(world, name);
  return { words, look: it.look, html: it.html, css: it.css };
};
const was = new WeakMap<World, Map<string, unknown>>();
beforeWhen(/^on stream, "(.*)" looks as it did$/, async (world, name = "") => {
  const all = was.get(world) ?? new Map<string, unknown>();
  was.set(world, all);
  if (all.has(name)) return;
  await widgetsAreThere(world);
  await world.time.sees(() => void all.set(name, seen(world, name)));
});
Then("on stream, {string} looks as it did", async (world: World, name: string) => {
  const before = was.get(world)?.get(name);
  // Had it changed, it would have by now.
  await world.time.advance(2_000);
  await world.time.sees(() => expect(seen(world, name), `"${name}" on stream`).toEqual(before));
});
