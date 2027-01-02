/** What a person does on a page, and what they see there. Finding things by their words is screen.ts's work. */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { openerOf, placeCalled, settingCalled } from "../../run/by-name.js";
import { whereIs } from "../../run/my-files.js";
import type { Person } from "../../run/people.js";
import { previews, previewWords } from "../../run/previews.js";
import { PAGE_ROUTES } from "../../run/routes.js";
import { eachOpens } from "./studio-page.js";
import { goInSetup, isSetupPage, setupPageCalled } from "../../run/setup-pages.js";
import { saysIt, type Screen } from "../../run/screen.js";
import { at, shape, word, type Under } from "../../run/steps.js";
import { pasted } from "../../run/pasted.js";
import { COMPACT_SIZE } from "../../../../apps/desktop/src/window/compact.js";
import { DEFAULT_SIZES, minimumSize } from "../../../../apps/desktop/src/window/main-window.js";
import { BUILT_IN_SOUNDS } from "../../../../packages/protocol/src/index.js";
import type { World } from "../../run/world.js";

const { Given, When, Then } = at("screen");

type Window = "dashboard" | "studio";
word("window", { "the dashboard": "dashboard", "the Studio": "studio" });
word("is", { is: true, "isn't": false });
word("can", { can: true, "can't": false });
shape("page", /[A-Z][\w -]*?/, (name) => name);
shape("panel", /[A-Z][\w ]*?/, (name) => name);

/** "Albums", or one thing's own page: 'the album "Evening"', 'the wheel "Forfeits"'. */
const goTo = (world: World, name: string): Promise<void> => {
  const [, tab] = /^the giveaways' (History|Settings)$/.exec(name) ?? [];
  if (tab) return world.windows.show("studio", `#giveaways/${tab.toLowerCase()}`).then(() => undefined);
  const [, kind, one] = /^the (album|artist|playlist|wheel|giveaway) "(.+)"$/.exec(name) ?? [];
  return kind === undefined ? world.windows.goTo(name) : world.windows.goTo(`${kind[0]!.toUpperCase()}${kind.slice(1)}s`, one);
};
const here = (world: World): Screen => world.windows.front();

/** Where a setting is that every page shows the work of: I go there for it. */
const ITS_PAGE: Record<string, string> = {
  Theme: "Appearance",
  "Accent colour": "Appearance",
  Density: "Appearance",
  "Reduce motion": "Appearance",
  "Show colour names with status dots": "Appearance",
  Language: "General",
  Clock: "General",
};
async function goToItsPage(world: World, name: string): Promise<void> {
  const page = ITS_PAGE[name];
  // What a dialog asks is answered there: a game has a theme too.
  if (page && (await world.windows.at("studio")?.page.locator("dialog:modal").count())) return;
  if (page && !world.windows.at("studio")?.isOnPage(page)) await world.windows.goTo(page);
}

Given("I am on the {page} page", goTo);
const showWindow = (world: World, name: Window): Promise<Screen> => (name === "dashboard" ? world.windows.strip(false) : world.windows.show(name));
Given("{window} is open", showWindow);
Given("I have {window} open", showWindow);
When("I open {window}", showWindow);
When("I open the compact strip", (world: World) => world.windows.strip(true));
When("I make the compact strip taller", async (world: World) => (await world.windows.strip(true)).size(COMPACT_SIZE.width, 760));
Then("the compact strip says {string}", async (world: World, words: string) => (await world.windows.strip(true)).says(words));
Then("the compact strip doesn't say {string}", async (world: World, words: string) => (await world.windows.strip(true)).saysNot(words));
When("I open the {page} page", goTo);
When("I go to another page", (world: World) => world.windows.away());
When("I go to another page and come back", (world: World) => world.windows.awayAndBack());

When("I press/pressed {string}", async (world: World, name: string) => here(world).press(await world.deckPage.called(name)));
When("I press/pressed {string} on {string}", (world: World, name: string, on: string) => {
  // What is on a site's own page is pressed there.
  if (world.sites.offers(name, on)) return world.sites.press(name, on);
  if (on === "the dashboard") return world.windows.show("dashboard").then((dashboard) => dashboard.press(name));
  return placeCalled(on)?.(world, name) ?? here(world).press(name, on);
});
When("I press {string} on {who}'s line", (world: World, name: string, who: Person) => here(world).press(name, who.name));
When("I add {string} to {string}", (world: World, words: string, list: string) => here(world).add(words, list));
When("I press {string} {int} times, quickly", (world: World, name: string, times: number) => here(world).press(name, undefined, times));
When("I press {string} {int} times", async (world: World, name: string, times: number) => {
  for (let i = 0; i < times; i++) await here(world).press(name);
});
When("I press the key {string}", (world: World, keys: string) => here(world).key(keys));
Then("the keyboard goes through these in order:", (world: World, { rows }: Under) => here(world).tabsThrough(rows.map(({ what = "" }) => what)));
When("I answer/answered {string}", (world: World, name: string) => here(world).answer(name));
When("I press {string} in the question", (world: World, name: string) => here(world).answer(name));
When("I turn/turned {switch} {string}", async (world: World, on: boolean, name: string) => {
  // My phone has no switches: that is done on my PC, while I look at the phone.
  if (world.deckPage.isShown) return world.does(() => settingCalled(name).set(world, on ? "on" : "off"));
  await goToItsPage(world, name);
  return here(world).turn(name, on);
});
When("I turn/turned {switch} {string} on {string}", (world: World, on: boolean, name: string, row: string) => here(world).turn(name, on, row));
When("I set {string} to {string}", (world: World, name: string, to: string) => here(world).set(name, to));
When("I set these:", async (world: World, { rows }: Under) => {
  for (const { setting = "", to = "" } of rows) await here(world).set(setting, to);
});
When("I paste these lines in {string}:", (world: World, box: string, { rows }: Under) => here(world).paste(rows.map(({ line }) => line).join("\n"), box));
When("I type/typed {string} in {string}", async (world: World, words: string, box: string) => {
  // A place on the computer: where it really is on this one.
  const [, quote = "", place] = /^("?)([A-Z]:\\.*?)"?$/.exec(words) ?? [];
  return here(world).type(place ? `${quote}${(await world.disk()).real(place)}${quote}` : await pasted(world, words), box);
});

When("I choose/chose {string}", (world: World, name: string) => here(world).choose(name));
When("I choose/chose {string} for {string}", async (world: World, choice: string, name: string) => {
  await goToItsPage(world, name);
  return here(world).set(name, choice);
});
When("I open {string}", (world: World, name: string) => {
  const opener = openerOf(name);
  if (opener) return opener(world);
  return name === "Welcome back" ? goInSetup(world, name) : here(world).unfold(name);
});
When("I open the menu of {string}", (world: World, name: string) => here(world).openMenuOf(name));
When("I choose/chose {string} in the menu of {string}", (world: World, choice: string, name: string) => here(world).chooseInMenuOf(choice, name));
When("I point at {string}", (world: World, name: string) => here(world).pointAt(name));
When("I hold down {string}", (world: World, name: string) => here(world).hold(name, true));
When("I let go of {string}", (world: World, name: string) => here(world).hold(name, false));
Then("I can choose these in the menu of {string}:", async (world: World, name: string, { rows }: Under) => {
  await here(world).openMenuOf(name);
  expect(await here(world).menuLines()).toEqual(rows.map(({ choice }) => choice));
  await here(world).key("Escape");
});
/** As long as it asks for, and a little over. */
When("I hold {string} until it goes", async (world: World, name: string) => {
  await here(world).hold(name, true);
  await world.time.advance(1_500);
  await here(world).hold(name, false);
});
When("I double-click {string}", (world: World, name: string) => here(world).doublePress(name));
Then("{string} is one stop for the keyboard", async (world: World, name: string) => {
  await here(world).goWithKeyboard(name);
  const from = await here(world).stop();
  await here(world).key("Tab");
  expect(await here(world).stop(), `"${name}" is left with one Tab`).not.toBe(from);
  await here(world).key("Shift + Tab");
  expect(await here(world).stop(), `"${name}" is come back to with one more`).toBe(from);
});
When("I go to {string} with the keyboard", (world: World, name: string) => here(world).goWithKeyboard(name));
When("I close/closed {window}", (world: World, name: Window) => world.windows.shut(name));

Given("{window} is {int} by {int}", async (world: World, name: Window, width: number, height: number) => world.windows.sized(name, width, height));
When("{window} is {int} by {int}", async (world: World, name: Window, width: number, height: number) => world.windows.sized(name, width, height));
When("{window} is its usual size", async (world: World, name: Window) => void (await world.windows.show(name)));
When("{window} is as small as it goes", async (world: World, name: Window) => world.windows.sized(name, minimumSize(name).width, minimumSize(name).height));
When("{window} is on a portrait monitor", (world: World, name: Window) => world.windows.sized(name, 1080, 1920));

When("I fill/filled in:", async (world: World, { rows }: Under) => {
  for (const { box = "", words = "" } of rows) await here(world).type(words, box);
});

When("I clear/cleared {string}", (world: World, box: string) => here(world).type("", box));
When("I put the cursor after {string} in {string}", (world: World, words: string, box: string) => here(world).goAfter(words, box));

Then("the page says {string}", async (world: World, words: string) => {
  // A deck is told of chat and events twice a second at the most, and then asks for them.
  if (world.deckPage.isShown) await world.time.advance(1_000);
  await here(world).says(words);
});
Then("the page says {string} {int} time(s)", async (world: World, words: string, times: number) => {
  const said = await here(world).timesSaid(words);
  expect({ words, times: said }).toEqual({ words, times });
});
Then("the page doesn't say {string}", (world: World, words: string) => here(world).saysNot(words));
Then("{string} says {string}", async (world: World, name: string, words: string) => {
  // A deck is told a moment after what happened. What a finger holds down says how far it is now.
  if (world.deckPage.isShown && !here(world).isTouched) await world.moment();
  await here(world).saysOf(await world.deckPage.called(name), words);
});
Then("I am told {string}", (world: World, words: string) => here(world).told(words));
Then("no message covers {string} or {string}", async (world: World, one: string, other: string) => {
  await world.time.settle();
  const { covered, free } = await world.windows.front().underMessages();
  // Both are there, or it would say nothing.
  expect(free, `Covered: ${covered.join(" · ")}`).toEqual(expect.arrayContaining([one, other]));
});
Then("I am told:", async (world: World, { rows }: Under) => {
  for (const { words = "" } of rows) await here(world).told(words);
});
Then("{string} has the words {string}", async (world: World, box: string, words: string) =>
  here(world).has(words, box, /^[A-Z]:\\/.test(words) ? await world.disk() : undefined),
);
Then("I can type in {string}", async (world: World, box: string) => expect(await here(world).canType(box)).toBe(true));
Then("the page has nothing to type in", async (world: World) => expect(await here(world).boxes()).toEqual([]));
Then("I can't type in {string}", async (world: World, box: string) => expect(await here(world).canType(box)).toBe(false));
Then("{string} is empty", (world: World, box: string) => here(world).has("", box));
Then("{string} doesn't say {string}", async (world: World, name: string, words: string) => {
  if (world.deckPage.isShown) await world.moment();
  await here(world).saysNot(words, await here(world).thing(name));
});
Then("the page says:", async (world: World, { rows }: Under) => {
  for (const { words = "" } of rows)
    await here(world)
      .says(words)
      .catch((err: Error) => {
        throw new Error(`It doesn't say "${words}". ${err.message}`);
      });
});
Then("these pages say:", async (world: World, { rows }: Under) => {
  for (const { page = "", ...says } of rows) {
    if (page === "the dashboard") await world.windows.show("dashboard");
    else await world.windows.goTo(page);
    for (const words of Object.values(says).filter(Boolean))
      await here(world)
        .says(words)
        .catch((err: Error) => {
          throw new Error(`${page} doesn't say "${words}". ${err.message}`);
        });
  }
});
Then("these say:", async (world: World, { rows }: Under) => {
  for (const { what = "", says = "", switched, "greyed, as": greyed, ...more } of rows) {
    const page = here(world);
    if (Object.keys(more).length > 0) throw new Error(`Say what ${Object.keys(more).join(" and ")} is, under "these say:" (steps/shared/pages.ts)`);
    await page.saysOf(what, says);
    if (switched) await page.is(what, switched === "on" ? "on" : "off");
    // With nothing there, it isn't greyed at all.
    if (greyed === undefined) continue;
    expect({ what, greyed: await page.isDimmed(what) }).toEqual({ what, greyed: greyed !== "" });
    await page.saysOf(what, greyed);
  }
});
// Looking at one that is in front takes no time.
const panel = async (world: World, name: string): Promise<Locator> => {
  const { windows } = world;
  const front = windows.isOpen() && windows.front() === windows.at("dashboard");
  const dashboard = front ? here(world) : await windows.show("dashboard");
  // A button of another panel may have its name: "Chatters".
  const own = dashboard.page
    .getByRole("region", { name, exact: true })
    .or(dashboard.page.getByRole("dialog", { name, exact: true }))
    .filter({ visible: true });
  return (await own.count()) === 1 ? own : dashboard.thing(name);
};
Then("a screen reader reads these buttons:", async (world: World, { rows }: Under) => {
  const names = await here(world).names(["button"]);
  expect(names).toEqual(expect.arrayContaining(rows.map(({ button }) => button)));
});
Then("the {panel} panel says {string}", async (world: World, name: string, words: string) => here(world).says(words, await panel(world, name)));
Then("the {panel} panel doesn't say {string}", async (world: World, name: string, words: string) => here(world).saysNot(words, await panel(world, name)));
Then("the {panel} panel says:", async (world: World, name: string, { rows }: Under) => {
  for (const { words = "" } of rows) await here(world).says(words, await panel(world, name));
});
const opened = (world: World, name: Window): Screen => {
  const screen = world.windows.at(name);
  if (!screen) throw new Error(`The ${name} isn't open`);
  return screen;
};
/** The dashboard is there to be looked at whenever I want. */
const look = async (world: World, name: Window): Promise<Screen> =>
  name === "dashboard" ? (world.windows.at(name) ?? world.windows.show(name)) : opened(world, name);
Then("{window} says {string}", async (world: World, name: Window, words: string) => (await look(world, name)).says(words));
Then("{window} doesn't say {string}", async (world: World, name: Window, words: string) => (await look(world, name)).saysNot(words));
Then("{window} says:", async (world: World, name: Window, { rows }: Under) => {
  for (const { words = "" } of rows) await (await look(world, name)).says(words);
});
/** A card on the dashboard: all of it on one line, with its buttons at the end. */
Then("{string} is folded into one row", async (world: World, name: string) => {
  const { height } = await here(world).box(await here(world).thing(name));
  expect(height, "how high it is").toBeLessThan(64);
});
Then("{window} has no {string}", async (world: World, name: Window, what: string) => {
  const screen = await look(world, name);
  await screen.hasNo(what);
  await screen.saysNot(what);
});
Then("{window} {is} open", async (world: World, name: Window, is: boolean) => {
  if (is && name === "dashboard") {
    // Setup is in the same window.
    expect(await (await look(world, name)).setupPlace(), "where setup is").toBeNull();
  }
  expect(world.windows.at(name) !== null).toBe(is);
});
// Something has opened it: the one ShowSteward starts with doesn't count.
Then("{window} opens", (world: World, name: Window) => void opened(world, name));
Then("the {page} page opens", (world: World, name: string) => {
  const { hash: at } = new URL(here(world).page.url());
  if (at.startsWith("#setup") && isSetupPage(name)) return expect(at).toBe(setupPageCalled(name).route);
  const { hash } = new URL(opened(world, "studio").page.url());
  // Its address says which folder is picked on it, or what of a layout, or which part of it is wanted.
  const parts = { Folders: 2, "Overlay layouts": 1, "Backups and moving": 1, Import: 2, "Channel rewards": 1, Counters: 1, Themes: 1 }[name];
  expect(hash.split("/").slice(0, parts).join("/")).toBe(PAGE_ROUTES[name]);
});
/** As small as it goes, as it opens, a usual monitor, a portrait one, and a big one. */
const SIZES = [minimumSize("studio"), DEFAULT_SIZES.studio, { width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 2560, height: 1440 }];
/** The pages looked at last, in each size: what of its title and its main button is out of view, with nothing scrolled. */
export const fitted = new WeakMap<World, readonly { page: string; at: string; out: string[] }[]>();
/** A page of the menu, or one that something else has to be pressed for. */
const toPage = async (world: World, name: string): Promise<unknown> => (openerOf(name) ?? ((it: World) => goTo(it, name)))(world);
Then("these pages fit in every size of window:", async (world: World, { rows }: Under) => {
  const wrong = [];
  const heads = [];
  for (const { page = "" } of rows) {
    await toPage(world, page);
    for (const { width, height } of SIZES) {
      await here(world).size(width, height);
      const at = `${width} by ${height}`;
      const out = await here(world).sticksOut();
      if (out.length > 0) wrong.push({ page, at, out });
      heads.push({ page, at, out: await here(world).headOutOfView() });
    }
  }
  fitted.set(world, heads);
  expect(wrong).toEqual([]);
});
/** From its top, or from the left where two are on one line. */
Then("the page has, in this order:", async (world: World, { rows }: Under) => {
  const names = rows.map((row) => Object.values(row)[0]!);
  for (const [i, name] of names.entries()) {
    if (i > 0 && !(await here(world).comesAfter(name, names[i - 1]!))) throw new Error(`"${name}" doesn't come after "${names[i - 1]}"`);
  }
});
/** In the Studio's menu, where a group may be folded. */
Then("{string} is the first page under {string}", async (world: World, name: string, group: string) => {
  const { page } = here(world);
  const folded = page.locator("#sidebar button[aria-expanded=false]").filter({ hasText: group });
  if ((await folded.count()) === 1) await folded.click();
  await world.moment();
  expect((await here(world).under(group))[0]).toBe(name);
});
Then("{string} is under {string}", async (world: World, name: string, heading: string) => {
  const page = here(world);
  if (!(await page.isUnder(name, heading))) expect(await page.under(heading)).toContain(name);
});
Then("{string} opens", (world: World, name: string) => here(world).isAt(name));
Then("I see the whole of {string}", async (world: World, words: string) => {
  const disk = await world.disk();
  await here(world).seesWhole(words, (one) => disk.said(one));
});
/** Its pages find it out as they open, so it is said before any is. */
Given("ShowSteward is on a Mac", async (world: World) => {
  await world.core();
  world.computer.isMac = true;
});
Then("the menu is no wider than it was", async (world: World) => {
  const { menuWidth } = here(world);
  expect(menuWidth).not.toBeNull();
  expect(await here(world).menuIsWide()).toBeLessThanOrEqual(menuWidth!);
});
/** A page by what it is, where its address is no help to anybody. */
const PAGE_OF: Readonly<Record<string, string>> = {
  "OBS's own download page": "obsproject.com/download",
  "my own chat on Twitch": "twitch.tv/popout/mychannel/chat",
  "Home Assistant's own sign-in page": "ha.local:8123/auth/authorize",
};
Then("{string} opens in my browser", (world: World, name: string) => {
  const address = PAGE_OF[name] ?? name;
  const { opened, shown } = world.windows.computer;
  // A web page that ShowSteward made, on my own disk.
  if (opened.some((one) => path.basename(one) === address && !shown.includes(one) && existsSync(one))) return;
  // "plex.tv" is app.plex.tv as well.
  const isIt = (one: string): boolean =>
    one === address || one.replace(/^https?:\/\/(www\.)?/, "").startsWith(address) || one.split("/")[2]?.endsWith(`.${address}`) === true;
  if (!opened.map((one) => world.donations.siteOf(one)).some(isIt)) throw new Error(`What opened there is: ${opened.join(" · ") || "nothing"}`);
});

Then("I {can} press {string}", async (world: World, can: boolean, name: string) => expect(await here(world).canPress(name)).toBe(can));
Then("I {can} turn on {string}", async (world: World, can: boolean, name: string) => expect(await here(world).canChange(name)).toBe(can));
Then("I can't turn on {string}, as {string}", async (world: World, name: string, why: string) => {
  expect(await here(world).canChange(name)).toBe(false);
  await here(world).says(why, await here(world).thing(name));
});
Then("I can't press {string}, as {string}", async (world: World, name: string, why: string) => {
  expect(await here(world).canPress(name)).toBe(false);
  expect(await here(world).whyNot(name)).toContain(why);
});
Then("I {can} press {string} on {string}", async (world: World, can: boolean, name: string, on: string) => {
  // Where each row has one of its own, it is called after its row: "Test Hazel".
  const own = `${name} ${on}`;
  expect(await ((await here(world).offers(own)) ? here(world).canPress(own) : here(world).canPress(name, await here(world).thingWith(on, name)))).toBe(can);
});
Then("I can't press {string} on any of these:", async (world: World, name: string, { rows }: Under) => {
  for (const [on = ""] of rows.map((row) => Object.values(row)))
    expect({ on, press: await here(world).canPress(name, await here(world).thingWith(on, name)) }).toEqual({ on, press: false });
});
Then("I can press:", async (world: World, { rows }: Under) => {
  for (const { button = "" } of rows) expect({ button, press: await here(world).canPress(button) }).toEqual({ button, press: true });
});
Then("I can change:", async (world: World, { rows }: Under) => {
  for (const [what = ""] of rows.map((row) => Object.values(row))) expect({ what, change: await here(world).canChange(what) }).toEqual({ what, change: true });
});
Then("the page has no {string}", (world: World, name: string) => here(world).hasNo(name));
Then("the page has none of these:", async (world: World, { rows }: Under) => {
  for (const [name = ""] of rows.map((row) => Object.values(row))) await here(world).hasNo(name);
});
Then("the page has all of these:", async (world: World, { rows }: Under) => {
  for (const [words = ""] of rows.map((row) => Object.values(row))) await here(world).says(words);
});
/** A list of my own words has this in it. */
Then("{string} has {string}", async (world: World, name: string, words: string) => {
  const rows = (await here(world).lists(await here(world).listCalled(name))).flat();
  expect(rows.flat()).toContain(words);
});
Then("{string} has no {string}", async (world: World, name: string, what: string) => here(world).hasNo(what, await here(world).thing(name)));
Then("{string} has no switch", async (world: World, name: string) => expect(await here(world).hasSwitch(name)).toBe(false));
Then("these have no switch:", async (world: World, { rows }: Under) => {
  for (const { what = "" } of rows) expect({ what, switch: await here(world).hasSwitch(what) }).toEqual({ what, switch: false });
});
When("I open the command {string}", async (world: World, name: string) => {
  if (await world.commands.opensBuiltIn(name)) return;
  await world.windows.goTo("Commands");
  await here(world).press(name);
});
Then("the preview shows {string}", async (world: World, words: string) => {
  for (const shows of [...previews, ...previewWords]) if (await shows(world, words)) return;
  await here(world).says(words, await here(world).preview());
});
Then("{string} is in view", async (world: World, name: string) => {
  // A deck is told a moment after what happened.
  if (world.deckPage.isShown) await world.moment();
  if (!(await here(world).isInView(name))) throw new Error(`"${name}" is there, and not all of it is in view`);
});
Then("only these are ticked:", async (world: World, { rows }: Under) => {
  const names = rows.map((row) => Object.values(row)[0]!);
  expect((await here(world).allTicked()).sort()).toEqual([...names].sort());
});
Then("nothing is ticked", async (world: World) => expect(await here(world).allTicked()).toEqual([]));
Then("these are ticked:", async (world: World, { rows }: Under) => {
  const names = rows.map((row) => Object.values(row)[0]!);
  const { ticked, more } = await here(world).ticks(names);
  expect([...ticked, ...more].join(" · ")).toBe(names.join(" · "));
});
Then("{string} is chosen", (world: World, name: string) => here(world).isChosen(name));
Then("I can choose {string} for {string}", async (world: World, choice: string, name: string) => expect(await here(world).choices(name)).toContain(choice));
Then("I can choose these for {string}:", async (world: World, name: string, { rows }: Under) =>
  expect(await here(world).choices(name)).toEqual(
    rows.flatMap(({ choice = "" }) => {
      const [, count] = /^each of (\d+) built-in sounds$/.exec(choice) ?? [];
      if (!count) return [choice];
      expect(BUILT_IN_SOUNDS).toHaveLength(Number(count));
      return BUILT_IN_SOUNDS.map((sound) => sound.name);
    }),
  ),
);
Then("the menu has:", async (world: World, { rows }: Under) => {
  // The Studio's, which is always there: each group with its pages.
  if ("group" in (rows[0] ?? {}))
    return expect(
      [...(await here(world).studioMenu()), { group: "", pages: await here(world).footOfMenu() }].map(({ group, pages }) => ({
        group,
        pages: pages.join(", "),
      })),
    ).toEqual(rows);
  // Only those with a tick to have, when the table says which are ticked.
  if ("ticked" in (rows[0] ?? {})) {
    const menu = await here(world).menu();
    return expect(rows.map(({ choice }) => ({ choice, ticked: menu.get(choice!) ?? "not there" }))).toEqual(rows);
  }
  expect(await here(world).menuLines()).toEqual(rows.map(({ choice }) => choice));
});
Then("{string} is open", async (world: World, name: string) => {
  if (!(await here(world).isUnfolded(name))) throw new Error(`"${name}" is there, and closed`);
});
Then("{string} is folded", async (world: World, name: string) => expect(await here(world).isUnfolded(name)).toBe(false));
Then("{string} closes", async (world: World, name: string) => {
  expect(await here(world).isOpen(name)).toBe(false);
  // Nor is it one of the messages that come up and go by themselves.
  expect((await here(world).messages()).filter((one) => one.includes(name))).toEqual([]);
});

/** "on" and "off" may be a switch, in the column of that name. */
const orSwitches = ({ rows }: Under): Record<string, string | string[]>[] =>
  rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([heading, cell]) => [heading, /^(on|off)$/.test(cell) ? [cell, `${heading}: ${cell}`] : cell])),
  );
/** What the last list a scenario spoke of had: "as it was". */
const listed = new WeakMap<World, Under>();
/** How many the list looked at last has. */
const lines = new WeakMap<World, number>();
const listHas = (world: World, under: Under): Promise<void> =>
  "Heading" in (under.rows[0] ?? {}) ? here(world).listsUnder(orSwitches(under)) : here(world).list(orSwitches(under));
Then("the list has:", async (world: World, under: Under) => {
  await listHas(world, under);
  listed.set(world, under);
  lines.set(world, under.rows.length);
});
Then("the list is as it was", (world: World) => listHas(world, listed.get(world)!));
Then("I can press these on every line of the list:", async (world: World, { rows }: Under) => {
  const without = await here(world).linesWithout(
    rows.map(({ button = "" }) => button),
    lines.get(world)!,
  );
  expect(without).toEqual([]);
});
/** A colour is seen, and what a button opens is tried; the rest is written there. */
const written = (rows: Under["rows"]): Under["rows"] =>
  rows.map((row) => Object.fromEntries(Object.entries(row).filter(([what]) => !/^(opens|dot|colour)$/.test(what))));
async function areColoured(world: World, rows: Under["rows"]): Promise<void> {
  for (const { what = "", dot, colour = dot } of rows) if (colour) expect({ what, colour: await here(world).colourOf(what) }).toEqual({ what, colour });
}
Then("the list {string} has:", async (world: World, name: string, { rows }: Under) => {
  // Help's: the steps of each are there, folded or not.
  if ("steps" in (rows[0] ?? {})) return expect(await here(world).problems()).toEqual(rows);
  if ("beside it" in (rows[0] ?? {}))
    return expect((await here(world).ticksIn(name)).map((one) => ({ icon: one.name, ticked: one.ticked, "beside it": one.beside }))).toEqual(rows);
  if ("address" in (rows[0] ?? {}) && name === "ShowSteward's sources in OBS") return expect(await here(world).obsSources()).toEqual(rows);
  await here(world).list(written(rows), await here(world).listCalled(name));
  await areColoured(world, rows);
  lines.set(world, rows.length);
  await openTheirs(world, name, rows);
});
/** What the button of each opens, tried one after another. */
async function openTheirs(world: World, name: string, rows: Under["rows"]): Promise<void> {
  const tried = rows.flatMap(({ what, button = "Open", opens }) => (opens ? [{ button, on: what, opens }] : []));
  if (tried.length === 0) return;
  const unfolded = await here(world)
    .isUnfolded(name)
    .catch(() => false);
  await eachOpens(world, tried, async () => {
    if (unfolded && !(await here(world).isUnfolded(name))) await here(world).unfold(name);
  });
}
/** Whatever else is in it. */
Then("the list {string} has these among others:", async (world: World, name: string, under: Under) => {
  await here(world).list(orSwitches({ ...under, rows: written(under.rows) }), await here(world).listCalled(name), "some of");
  await openTheirs(world, name, under.rows);
});
/** On the place the page has for it; anywhere, where the whole page takes one. */
When("I drop the file {string} on the page", async (world: World, name: string) => {
  const place = "Drop pictures, videos, sounds or fonts here";
  const hasPlace = (await here(world).page.getByText(place).count()) > 0;
  await here(world).drop(await whereIs(world, name), hasPlace ? place : undefined);
});
When("I choose {string} in the list {string}", async (world: World, name: string, list: string) => {
  const where = await here(world).listCalled(list);
  const named = { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?! ?\\w)`) };
  const row = where.getByRole("option", named).or(where.getByRole("button", named)).filter({ visible: true });
  if ((await row.count()) !== 1)
    throw new Error(`There are ${await row.count()} of "${name}" in "${list}". It has: ${(await here(world).lists(where)).flat().join(" · ")}`);
  await row.click();
  await world.moment();
});
Then("{string} {is} in the list {string}", async (world: World, name: string, is: boolean, list: string) => {
  const where = await here(world).listCalled(list);
  const rows = [...(await here(world).lists(where)).flat(), [...(await here(world).cards(where))]];
  expect({ name, in: rows.some((row) => row.some((words) => words === name || words.startsWith(`${name} `))) }).toEqual({ name, in: is });
});
Then("the list {string} has only {string}", async (world: World, name: string, only: string) => {
  await here(world).list([{ only }], await here(world).listCalled(name));
});
for (const [how, which] of [
  ["starts", "the first"],
  ["ends", "the last"],
] as const)
  Then(`the list {string} ${how} with:`, async (world: World, name: string, { rows }: Under) => {
    await here(world).list(written(rows), await here(world).listCalled(name), which);
    await areColoured(world, rows);
  });
/** The list last spoken of: "them". */
const spoken = new WeakMap<World, string>();
export const listSpokenOf = (world: World): string => spoken.get(world)!;
Then("the list {string} has {int} rows", async (world: World, name: string, count: number) => {
  spoken.set(world, name);
  expect(await here(world).rowsOf(name)).toBe(count);
});
Then("the list is empty", async (world: World) => expect((await here(world).lists()).flat()).toEqual([]));
Then("{string} {is} in the list", async (world: World, name: string, is: boolean) => {
  // The whole page's, behind a question as well: it is still there while I am asked.
  const menu = (await here(world).names(["menuitem", "menuitemcheckbox", "menuitemradio"])).map((words) => [words]);
  const cards = (await here(world).cards()).map((words) => [words]);
  // The first: a preview of the overlay has one of its own in it.
  const rows = [...(await here(world).lists(here(world).page.locator("body").first())).flat(), ...cards, ...menu];
  // A quote stands there in quotation marks.
  const isIt = (words: string): boolean => words === name || words.replace(/^["“](.*)["”]$/, "$1") === name || words.startsWith(`${name} `);
  expect({ name, in: rows.some((row) => row.some(isIt)) }).toEqual({ name, in: is });
});

Then("{string} has no number", async (world: World, name: string) => expect(await here(world).numberOf(name)).toBe(""));
/** One after the other as fast as a held key goes: nothing waits for what the one before it did. */
When("I press the key {string} {int} times", (world: World, keys: string, times: number) => here(world).key(keys, times));
Then("{string} isn't open", async (world: World, name: string) => expect(await here(world).isOpen(name)).toBe(false));
Then("the keyboard is still in the question", async (world: World) => expect(await here(world).isInQuestion()).toBe(true));
Then("the keyboard is in no box", async (world: World) => expect(await here(world).isInBox()).toBe(false));
Then("no menu is open", async (world: World) => expect(await here(world).hasMenu()).toBe(false));
Then("the keyboard is on the page's title", async (world: World) => expect(await here(world).focus()).toBe(await here(world).title()));
Then("the keyboard is on {string}", async (world: World, name: string) => {
  if (!(await here(world).isKeyboardOn(name))) throw new Error(`The keyboard is on: ${await here(world).focus()}`);
});
Then("{string} is beside {string}", async (world: World, one: string, other: string) => {
  if (!(await here(world).isBeside(one, other))) throw new Error(`"${one}" isn't beside "${other}"`);
});
Then("{string} comes after {string}", async (world: World, one: string, other: string) => {
  expect({ [one]: await here(world).comesAfter(one, other) }).toEqual({ [one]: true });
});
Then("{string} isn't beside {string}", async (world: World, one: string, other: string) => {
  if (await here(world).isBeside(one, other)) throw new Error(`"${one}" is beside "${other}"`);
});
for (const how of ["I am asked", "the question says"]) Then(`${how} {string}`, (world: World, words: string) => here(world).asked(words));
Then("{string} is {switch}", (world: World, name: string, on: boolean) => here(world).is(name, on ? "on" : "off"));
Then("{string} is set to {string}", (world: World, name: string, to: string) => here(world).is(name, to));
Then("my settings are:", async (world: World, { rows }: Under) => {
  const now = [];
  for (const { setting = "", is = "" } of rows) {
    const said = await here(world).setting(setting);
    now.push({ setting, is: saysIt(said, is) ? is : said });
  }
  expect(now).toEqual(rows);
});

When("I tick {string}", (world: World, name: string) => here(world).turn(name, true));
When("I let go of {string} above {string}", (world: World, _held: string, other: string) => here(world).letGoAbove(other));
Then("I have copied these lines:", async (world: World, { rows }: Under) => {
  expect((await here(world).copied()).split("\n")).toEqual(rows.map(({ line }) => line));
});
Then("I have copied {string}", async (world: World, words: string) => expect(await here(world).copied()).toBe(words));

When("I save it in the folder {string} as {string}", async (world: World, folder: string, name: string) => {
  const { computer } = world.windows;
  await mkdir(path.join(computer.home, folder), { recursive: true });
  const file = path.join(computer.home, folder, name);
  await world.time.during(computer.choose(file));
  await world.moment();
  (await world.disk()).called.set(name, file);
});
Then("a screen reader reads out:", async (world: World, { rows }: Under) => {
  const silent = [];
  for (const { name = "" } of rows) if (!(await here(world).readsOut(name))) silent.push(name);
  expect(silent, "not read out").toEqual([]);
});
Then("my changes are still on the page", async (world: World) => expect(await here(world).typedAndGone()).toEqual([]));
Then("I am not asked anything", (world: World) => here(world).notAsked());
Then("{string} is amber", async (world: World, name: string) => expect(await here(world).isAmber(name)).toBe(true));
/** What it stands on is. */
Then("{string} is red", async (world: World, words: string) => {
  // A notification can say the same words over the page: the page's own are meant when it has them.
  const said = here(world).page.getByText(words, { exact: true }).filter({ visible: true });
  const onPage = here(world).page.locator("#content").getByText(words, { exact: true }).filter({ visible: true });
  const stands = await ((await onPage.count()) > 0 ? onPage : said).evaluate((el) => {
    const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { backgroundColor: string } };
    interface El {
      parentElement: El | null;
    }
    for (let at: El | null = el as unknown as El; at; at = at.parentElement) {
      const { backgroundColor } = getComputedStyle(at);
      if (!/^transparent$|[,/] ?0\)$/.test(backgroundColor)) return backgroundColor;
    }
    return "nothing";
  });
  const [red = 0, green = 0, blue = 0] = (stands.replace(/^color\(\w+/, "").match(/[\d.]+/g) ?? []).map(Number);
  expect({ on: stands, red: red > 1.3 * green && red > 1.3 * blue }).toEqual({ on: stands, red: true });
});
Then("{string} is dimmed", async (world: World, name: string) => expect(await here(world).isDimmed(name)).toBe(true));
Then("each row of the list goes right across it", async (world: World) => expect(await here(world).shortRows()).toEqual([]));
Then("{string} isn't dimmed", async (world: World, name: string) => expect(await here(world).isDimmed(name)).toBe(false));

/** Each of its boxes by the words beside it, and the whole of what is in it. */
Then("the page has these to change:", async (world: World, { rows }: Under) => {
  const screen = world.windows.front();
  const has: Record<string, string>[] = [];
  for (const { words = "" } of rows) has.push({ words, is: await screen.valueOf(words) });
  expect(has).toEqual(rows);
});
