/** The page a widget's or an alert's HTML is changed on: opened, typed in, and what its two boxes of code have. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { themeRoute, themeRouteOf, type EditorTab } from "../../../../apps/desktop/src/renderer/overlays/look-routes.js";
import { lookPlaceKey, lookPlaceOf, lookPlaceType, OVERLAY_THEMES, type LookContent, type LookType } from "../../../../packages/protocol/src/index.js";
import { builtInLook } from "../../../../packages/core/src/widget-looks/built-in.js";
import { opens as opensPage } from "../../run/by-name.js";
import { previewed } from "../../run/look-previews.js";
import type { DrawnWith, OnShow } from "../../run/overlay-page.js";
import { BUILT_IN, htmlCalled, nameOf, placeCalled, savesIt } from "../../run/own-html.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, justBefore, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { changesHtml, IN_ANOTHER, widgetsAreThere } from "../shared/own-html.js";
import { themeCalled, themeOfMine } from "../shared/themes.js";

const page = at("screen");
type Box = "HTML" | "CSS";

// ------------------------------------------------------------ opening it

/** What each place had when its page opened, for "the HTML I had". */
const had = new WeakMap<World, { html: string; css: string }>();
const box = (screen: Screen, name: Box): Locator => screen.page.locator(`textarea[aria-label="${name}"]`);
const boxes = async (screen: Screen): Promise<{ html: string; css: string }> => ({
  html: await box(screen, "HTML").inputValue(),
  css: await box(screen, "CSS").inputValue(),
});

export async function opensHtml(world: World, name: string, on: string, tab: EditorTab = "html"): Promise<Screen> {
  // One of ShowSteward's has no page for it: its button asks about a copy first.
  const ours = OVERLAY_THEMES.find((one) => one.name === on);
  if (ours) {
    await widgetsAreThere(world);
    await world.windows.goTo("Themes");
    const screen = await world.windows.show("studio", themeRoute(ours.id, await placeCalled(world, name)));
    await screen.press("Edit the HTML");
    return screen;
  }
  const theme = await themeOfMine(world, on);
  await widgetsAreThere(world);
  await world.windows.goTo("Themes");
  const screen = await world.windows.show("studio", themeRoute(theme, await placeCalled(world, name), tab));
  await world.moment();
  if (tab === "html") had.set(world, await boxes(screen));
  return screen;
}
page.Given("the HTML of {string} is open in the theme {string}", (world: World, name: string, on: string) => opensHtml(world, name, on));
page.When("I open the HTML of {string} in {string}", (world: World, name: string, on: string) => opensHtml(world, name, on));
page.Then("the HTML of {string} is open in the theme {string}", async (world: World, name: string, on: string) => {
  expect(openAt(world)).toEqual({ theme: await themeCalled(world, on), place: lookPlaceKey(await placeCalled(world, name)), tab: "html" });
});
page.Given("I opened the HTML of {string} with the keyboard only", async (world: World, name: string) => {
  const screen = await opensHtml(world, name, "My Marquee");
  // By Tab, from the top of the page into the code, and down to its second line.
  for (let presses = 0; !(await box(screen, "HTML").evaluate((it) => (it as unknown as { matches(selector: string): boolean }).matches(":focus"))); presses++) {
    if (presses > 60) throw new Error("Tab never gets to the code");
    await screen.page.keyboard.press("Tab");
  }
  await screen.key("Ctrl + Home, Down");
});

/** Where the step before left it. */
page.Given("the keyboard is on {string}", async (world: World, name: string) => {
  expect(await world.windows.front().isKeyboardOn(name), `the keyboard is on "${name}"`).toBe(true);
});

/** What the theme editor has open, by the address of the page. */
function openAt(world: World): { theme: string; place: string | null; tab: EditorTab | null } | null {
  const studio = world.windows.at("studio");
  const route = studio && themeRouteOf(new URL(studio.page.url()).hash);
  // Its page of alerts is about one of them, too.
  return route && { theme: route.id, place: route.alert === null ? route.at && lookPlaceKey(route.at) : `alert/${route.alert}`, tab: route.page };
}
page.Then("the theme {string} opens at {string}", async (world: World, on: string, name: string) => {
  const it = openAt(world);
  expect({ theme: it?.theme, place: it?.place }).toEqual({ theme: await themeCalled(world, on), place: lookPlaceKey(await placeCalled(world, name)) });
});

// ------------------------------------------------------------ typing in it

/** A box can be behind the other where there is no room for both. */
async function comesTo(screen: Screen, name: Box): Promise<Locator> {
  const it = box(screen, name);
  if (!(await it.isVisible())) await screen.set("Show", name);
  return it;
}
/** The two beside or over each other, where the page has room: to turn from one to the other takes a moment, in which the first is kept. */
async function bothBoxes(screen: Screen): Promise<void> {
  if ((await box(screen, "HTML").isVisible()) && (await box(screen, "CSS").isVisible())) return;
  if ((await screen.page.getByRole("radio", { name: "Both", exact: true }).filter({ visible: true }).count()) === 1) await screen.set("Show", "Both");
}
/** It is saved once the preview has drawn it, however long that takes: I am told of it then. */
justBefore(/^I am told "(Saved|Not saved)/, async (world) => {
  if (!world.windows.isOpen() || !openAt(world)?.tab) return;
  const screen = world.windows.front();
  await world.time.sees(() => screen.told("Saved").catch(() => screen.told("Not saved")), 250, 10_000);
});
/** Every value its HTML can have, under "Values": the code beside it may have the same words. */
page.Then("the values say:", async (world: World, { rows }: Under) => {
  const all = await world.windows
    .front()
    .page.locator(".wl-val")
    .evaluateAll((found) => (found as unknown as { innerText: string }[]).map(({ innerText }) => innerText.replace(/\s+/g, " ").trim()));
  for (const row of rows) expect(all, "the values").toContainEqual(expect.stringContaining(`${row.value} ${row["what it is"]}`));
});
const DRAWN_MS = 1_000;
async function types(world: World, name: Box, change: (has: string) => string): Promise<void> {
  const it = await comesTo(world.windows.front(), name);
  await it.fill(change(await it.inputValue()));
  // Until ShowSteward has it and the preview has drawn it, unless the story is about what comes before that.
  if (!world.toCome.some((words) => IN_ANOTHER.test(words))) await world.time.advance(DRAWN_MS);
}
const isOpenHere = async (world: World, name: string, on: string): Promise<boolean> => {
  const it = openAt(world);
  return it?.tab === "html" && it.theme === (await themeOfMine(world, on)) && it.place === lookPlaceKey(await placeCalled(world, name));
};
page.When("I change/changed the HTML of {string} in {string} to {string}", async (world: World, name: string, on: string, html: string) => {
  if (!(await isOpenHere(world, name, on))) return changesHtml(world, name, on, html);
  const it: LookContent = await htmlCalled(world, html, lookPlaceType(await placeCalled(world, name)));
  if (it.files.length > 0) throw new Error(`"${html}" has files, which can't be typed: change it before the page is open`);
  await bothBoxes(world.windows.front());
  await types(world, "HTML", () => it.html);
  await types(world, "CSS", () => it.css);
});
page.When("I put {string} on line {int} of the {word} of {string}", async (world: World, words: string, line: number, name: string) => {
  await types(world, name as Box, (has) => {
    const lines = has.split("\n");
    while (lines.length < line - 1) lines.push("");
    lines.splice(line - 1, 0, words);
    return lines.join("\n");
  });
});
page.When("I put the HTML of {string} right", async (world: World) => {
  const before = had.get(world)!;
  await types(world, "HTML", () => before.html);
  await types(world, "CSS", () => before.css);
});

// ------------------------------------------------------------ what it has

/** The HTML of this name, as it is where the page is open. */
async function wanted(world: World, what: string): Promise<{ html: string; css: string }> {
  if (what === "the HTML I had" || what === "the last HTML that was right") return had.get(world)!;
  if (what === "the HTML and the CSS I typed") return boxes(world.windows.front());
  const { theme, place: key } = openAt(world)!;
  const place = lookPlaceOf(key!)!;
  if (what.startsWith("the same HTML as every other ")) {
    const { look, builtIn } = await (await world.client()).request("widgetLooks.open", { theme, place: { kind: "type", type: lookPlaceType(place) } });
    return look?.current ?? builtIn;
  }
  const [, set] = /^(.+)'s built-in card$/.exec(what) ?? [];
  // As it is written down, and not as my page is given it: that is what is looked at.
  if (set) {
    const { html, css } = builtInLook(lookPlaceType(place), OVERLAY_THEMES.find(({ name }) => name === set)!.id);
    return { html, css };
  }
  if (what === BUILT_IN) return (await (await world.client()).request("widgetLooks.open", { theme, place })).builtIn;
  return htmlCalled(world, what, lookPlaceType(place));
}
const further = (html: string, line: number): string =>
  html
    .split("\n")
    .map((one, nth) => (nth === line - 1 ? `  ${one}` : one))
    .join("\n");
page.Then("the editor has {string}", async (world: World, what: string) => {
  const [, line] = /^line (\d+) two spaces further in$/.exec(what) ?? [];
  const before = had.get(world)!;
  const { html, css } = line ? { html: further(before.html, Number(line)), css: before.css } : await wanted(world, what);
  await world.time.sees(async () => expect(await boxes(world.windows.front()), "what is in the code").toEqual({ html, css }), 250, 5_000);
});
/** They come once the preview has drawn it and moved it. */
page.Then("the checks say {string}", (world: World, words: string) => world.time.sees(() => world.windows.front().says(words), 250, 5_000));
/** Its other pages: one from its own menu, and between the three from what each has on it. */
for (const [name, tab] of Object.entries({ Look: "style", HTML: "html", Versions: "versions" } as const))
  opensPage(name, async (world) => {
    const screen = world.windows.front();
    const now = openAt(world)?.tab;
    if (now === tab) return;
    if (tab === "versions" && now === "html") return screen.chooseInMenuOf("Versions", "More");
    const { theme, place } = openAt(world)!;
    await world.windows.show("studio", themeRoute(theme, lookPlaceOf(place!), tab));
    await world.moment();
  });
page.Then("I can start it from these:", async (world: World, { rows }: Under) => {
  const all = await world.windows.front().page.locator("dialog:modal .te-start-card b").allInnerTexts();
  expect(all.map((one) => one.trim())).toEqual(rows.map(({ choice }) => choice));
});
page.Then("the keyboard is out of the code", async (world: World) => expect(await world.windows.front().cursor()).toBeNull());

// ------------------------------------------------------------ its preview

/** The one the page is about, or a question over it: its HTML can be the theme's own, drawn by the page itself. */
const inPreview = async (world: World): Promise<OnShow & { drawnWith: DrawnWith }> => {
  const all = previewed(world);
  const isAsked = (await world.windows.front().page.locator("dialog:modal").count()) > 0;
  const drawn = all.filter(({ drawnWith }) => drawnWith);
  const one = (isAsked ? drawn.at(-1) : drawn[0]) ?? null;
  if (!one?.drawnWith) throw new Error(`The preview draws nothing. On it: ${all.map(({ names }) => names[0]).join(" · ") || "nothing"}`);
  return { ...one, drawnWith: one.drawnWith };
};
/** The built-in alert of a sound is drawn by the page I am on, or by the overlay's player in it, and never by the page of previews. */
const isSoundsOwn = async (world: World): Promise<boolean> =>
  previewed(world).length === 0 && (await world.windows.front().page.locator(".sn-sal, .ss-sound-alert").filter({ visible: true }).count()) === 1;
/** It is drawn a moment after the last key, once the page of the previews has loaded it. */
const SOON = 5_000;
page.Then("the preview is drawn with {string}", async (world: World, what: string) => {
  const it = openAt(world);
  // One further down is drawn once I am there.
  const stage = world.windows.front().page.locator(".wl-stage").filter({ visible: true }).first();
  if (previewed(world).length === 0 && (await stage.count()) > 0) await stage.scrollIntoViewIfNeeded();
  await world.time.sees(
    async () => {
      if (await isSoundsOwn(world)) return expect(BUILT_IN, "the preview is drawn with").toBe(what);
      const { drawnWith, type } = await inPreview(world);
      const { html, css } = it?.tab === "html" ? await wanted(world, what) : { html: "", css: "" };
      const kind = (type === "play" ? "alert" : type) as LookType;
      if (it?.tab !== "html") return expect(drawnWith.look === null ? BUILT_IN : nameOf(world, kind, drawnWith), "the preview is drawn with").toBe(what);
      if (what === BUILT_IN) return expect(drawnWith.look, "HTML of mine in the preview").toBeNull();
      expect({ html: drawnWith.html, css: drawnWith.css }, "what the preview is drawn with").toEqual({ html, css });
    },
    100,
    SOON,
  );
});

// ------------------------------------------------------------ a widget's own page

/** What each part of a kind is written as in its HTML: what the page looks for. */
const PARTS: Readonly<Record<string, readonly string[]>> = {
  "the amounts": ["{amount}"],
  "its title": ["{label}"],
  "its label": ["{label}"],
  "the names": ["{name}"],
  "the size of its text": ["--ss-size"],
  "the time": ["{time}", "{status}", "--seconds"],
  "the card": [".on-card"],
  "the first line": ["{first}"],
  "the colour of names": ["--name-colour"],
  "the shares": ["{share}"],
  "the total": ["{votes}"],
};
Given("the HTML of {string} in {string} leaves out {string}", async (world: World, name: string, on: string, what: string) => {
  const out = PARTS[what];
  if (!out) throw new Error(`Say how "${what}" is written in HTML, in steps/looks/html-editor.ts`);
  const theme = await themeOfMine(world, on);
  const place = await placeCalled(world, name);
  const { builtIn } = await (await world.client()).request("widgetLooks.open", { theme, place });
  // The built-in one has every part there is; without this one, it leaves out nothing else.
  const without = (text: string): string =>
    out.reduce(
      (so, part) =>
        so.replaceAll(
          part.startsWith("{") ? part : new RegExp(`${part.replace(".", "\\.")}(?![\\w-])`, "g"),
          part.startsWith("{") ? "" : `${part[0] === "." ? ".x" : "--x"}-gone`,
        ),
      text,
    );
  const content = { html: without(builtIn.html), css: without(builtIn.css), files: [] };
  await changesHtml(world, name, on, `my own HTML without ${what}`, content);
  await savesIt(world, theme);
});
page.Then("only {string} says {string}", async (world: World, name: string, words: string) => {
  const screen = world.windows.front();
  await screen.saysOf(name, words);
  expect(await screen.timesSaid(words), `how many times the page says "${words}"`).toBe(1);
});
