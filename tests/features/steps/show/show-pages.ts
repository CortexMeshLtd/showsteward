/** The Studio's pages of a show and of one of its parts: what I do there, and what is saved of it. */
import { expect } from "vitest";
import { SHOW_LIMITS, type Show, type ShowPart } from "../../../../packages/protocol/src/index.js";
import { newPartId } from "../../../../apps/desktop/src/renderer/shows/show-things.js";
import { longLength, partRoute, showRoute } from "../../../../apps/desktop/src/renderer/shows/shows-format.js";
import { actionStep, sameSteps, stepWords } from "../../run/rules-world.js";
import { opens as opensByName } from "../../run/by-name.js";
import type { Screen } from "../../run/screen.js";
import { panelBox } from "../../run/dashboard-page.js";
import { card, isOnPart, lastPart, notSaved, partList, partsOnPage, thingsOnPage } from "../../run/show-page.js";
import { at, Given, Then, type Under } from "../../run/steps.js";
import { checkLook } from "../../../../apps/desktop/src/renderer/preshow/preshow-format.js";
import type { World } from "../../run/world.js";
import { aPartDoes, changeShow, haveShow, myShow, pickShow, showCalled, thing, withPart } from "../shared/my-show.js";
import { animationCalled } from "../shared/rewards.js";
import { msOf } from "../shared/words.js";
import { wasLiveWith } from "./pre-show.js";

const Seen = at("screen");
const here = (world: World): Screen => world.windows.front();
const MINUTE = 60_000;

// ------------------------------------------------------------ going there

const opens = (words: string, open: (world: World, name: string) => Promise<unknown>): void => {
  Seen.Given(`I have ${words} open`, open);
  Seen.When(`I open ${words}`, open);
};
/** From the page they are listed on, so that Back has somewhere to go. */
const goTo = async (world: World, route: string): Promise<void> => {
  if (!world.windows.at("studio")) await world.windows.goTo("Running order");
  await world.windows.show("studio", route);
};
opens("the show {string}", async (world, name) => goTo(world, showRoute((await showCalled(world, name)).show.id)));
opens("the part {string}", async (world, name) => {
  const { shows } = await (await world.client()).request("shows.get", {});
  const mine = (await myShow(world)).show;
  const show = [mine, ...shows.map((one) => one.show)].find(({ parts }) => parts.some((part) => part.name === name));
  if (!show) throw new Error(`No show of mine has a part "${name}". "${mine.name}" has: ${mine.parts.map((part) => part.name).join(" · ")}`);
  await goTo(world, partRoute(show.id, show.parts.find((part) => part.name === name)!.id));
});

for (const page of ["Running order", "Raid welcome", "Recaps"]) opensByName(page, (world) => world.windows.goTo(page));
opensByName("Running order, Pre-show check", (world) => world.windows.show("studio", "#running-order/check"));
opensByName("Running order, Chat", async (world) => {
  const { show } = await myShow(world);
  await goTo(world, partRoute(show.id, show.parts.find(({ name }) => name === "Chat")!.id));
});
// Each is there on the dashboard as it is.
opensByName("the Running order panel", async (world) =>
  expect((await panelBox(await world.windows.show("dashboard"), "Running order")).height).toBeGreaterThan(0),
);
opensByName("the Rehearsal bar", async (world) => expect(await (await world.windows.show("dashboard")).offers("End rehearsal")).toBe(true));

// ------------------------------------------------------------ what I do there

Seen.When("I delete/deleted the show {string}", async (world: World, name: string) => {
  await goTo(world, showRoute((await showCalled(world, name)).show.id));
  await here(world).press("Delete");
  await world.moment();
});
const NAME = "Name of this part";
/** On the part's own page; from the page of the show I go there, and back. */
Seen.When("I rename the part {string} to {string}", async (world: World, name: string, to: string) => {
  const page = here(world);
  const wasThere = await isOnPart(page);
  if (!wasThere) await page.press(`Open ${name}`);
  await page.has(name, NAME);
  await page.type(to, NAME);
  if (!wasThere) await page.press("Back");
});
Seen.When("I type a title of {int} letters", (world: World, letters: number) => here(world).type("a".repeat(letters), "Title"));
/** What the menu of "Add something" calls the thing that has this setting. */
const ADDS: Record<string, string> = {
  Scene: "Switch scene",
  Message: "Send a message in chat",
  Title: "Title and category",
  Category: "Title and category",
};
Seen.When("I fill in the part {string} with:", async (world: World, name: string, { rows }: Under) => {
  const page = here(world);
  await page.has(name, NAME);
  for (const { what = "", is = "" } of rows) {
    const adds = ADDS[what];
    if (adds && !(await thingsOnPage(page)).some((one) => one.name === adds)) await page.set("Add something", adds);
    if (is === "on" || is === "off") await page.turn(what, is === "on");
    else await page.set(what, is);
  }
});
/** As the page adds one: it doesn't hold up what comes after it. */
aPartDoes("Play an animation", async (world, name) =>
  actionStep("overlay.animation", {
    ...{ animation: await animationCalled(world, name), lane: "alerts" },
    ...{ sound: { source: "animation", volume: 1 }, wait: false },
  }),
);
const every = new WeakMap<World, string[]>();
Seen.When("I choose each of the first eight for {string} in turn", async (world: World, list: string) => {
  const page = here(world);
  if ((await page.menu().catch(() => new Map())).size === 0) await page.press(list);
  const first = (await page.choices(list)).slice(0, 8);
  every.set(world, first);
  await page.key("Escape");
  for (const choice of first) await page.set(list, choice);
});
Seen.Then("each has its settings under its own line", async (world: World) => {
  const now = await thingsOnPage(here(world));
  expect(now.map(({ settings }, i) => ({ thing: every.get(world)![i], settings: settings > 0 }))).toEqual(
    every.get(world)!.map((one) => ({ thing: one, settings: true })),
  );
});
/** Of the menu that is open: each has a list of its own in the menu's place, or opens one. */
Seen.Then("each of these opens a list of more:", async (world: World, { rows }: Under) => {
  const page = here(world);
  const all = [...(await page.menu()).keys()];
  for (const { choice = "" } of rows) {
    if ((await page.menu().catch(() => new Map())).size === 0) await page.press("Add something");
    await page.press(choice);
    const more = [...(await page.menu()).keys()];
    // Its own list, which can have what most parts do in it as well.
    expect({ choice, more: more.length > 1 && !more.includes(choice) && more.join() !== all.join() }).toEqual({ choice, more: true });
    await page.key("Escape");
  }
});
Seen.When("I drag {string} above {string}", async (world: World, name: string, other: string) => {
  await here(world).hold(name, true);
  await here(world).letGoAbove(other);
});
Seen.Then("I can't choose {string} in the menu of {string}, as {string}", async (world: World, choice: string, name: string, why: string) => {
  const page = here(world);
  await page.openMenuOf(name);
  expect(await page.canPress(choice)).toBe(false);
  expect(await page.whyNot(choice)).toContain(why);
  await page.key("Escape");
});

// ------------------------------------------------------------ what is saved

/** Both ends: the page has nothing to say of it, and what it shows is what ShowSteward has. */
Seen.Then("nothing is waiting to be saved", async (world: World) => {
  const page = here(world);
  // Longer than somebody typing is waited for.
  await world.time.advance(2_000);
  expect(await notSaved(page)).toBe("");
  const shown = await partsOnPage(page);
  expect(shown.length).toBeGreaterThan(0);
  expect((await myShow(world)).show.parts.map(({ name }) => name)).toEqual(shown);
});
Seen.When("the show {string} is changed in another window to have:", (world: World, name: string, { rows }: Under) =>
  changeShow(
    world,
    (show) =>
      rows.reduce((now, { what = "", is = "" }) => {
        const [, part] = /^Planned length of (.+)$/.exec(what) ?? [];
        if (part === undefined) throw new Error(`Say how "${what}" of a show is changed`);
        return withPart(now, part, (one) => ({ ...one, minutes: msOf(is) / MINUTE }));
      }, show),
    name,
  ),
);
const partCalled = async (world: World, name: string): Promise<ShowPart> => {
  await world.time.settle();
  const { show } = await myShow(world);
  const part = show.parts.find((one) => one.name === name);
  if (!part) throw new Error(`"${show.name}" has no part "${name}": ${show.parts.map((one) => one.name).join(" · ")}`);
  return part;
};
/** All of it, in this order. */
Then("the part {string} does:", async (world: World, name: string, { rows }: Under) => {
  const steps = (await partCalled(world, name)).things.map(({ action }) => action);
  const wanted = [];
  for (const { what = "", is = "" } of rows) wanted.push((await thing(world, what, is)).action);
  if (steps.length !== wanted.length || !sameSteps(wanted, steps)) throw new Error(`"${name}" does:\n  ${stepWords(steps).join("\n  ") || "nothing"}`);
});
Then("the part {string} is planned for {string}", async (world: World, name: string, length: string) => {
  const { minutes } = await partCalled(world, name);
  expect(minutes === null ? "no length" : longLength(minutes)).toBe(length);
});
/** On its page, which is open. */
Seen.Then("the part {string} has:", async (world: World, name: string, { rows }: Under) => {
  await here(world).has(name, NAME);
  for (const { what = "", is = "" } of rows) await here(world).is(what, is);
});

// ------------------------------------------------------------ many of them

const emptyParts = (count: number): ShowPart[] =>
  Array.from({ length: count }, (_, i) => ({ id: newPartId(), name: `Part ${i + 1}`, minutes: null, movesOn: false, things: [] }));
Given("I have {int} shows", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await haveShow(world, `Show ${i}`);
});
/** With as many shows as there can be, it is the first of those. */
Given("my show {string} has {int} parts", async (world: World, name: string, count: number) => {
  const { shows } = await (await world.client()).request("shows.get", {});
  const instead = shows.length < SHOW_LIMITS.shows ? undefined : shows[0]?.show.name;
  if (instead === undefined) await haveShow(world, name);
  await changeShow(world, (show: Show) => ({ ...show, name, parts: emptyParts(count) }), instead ?? name);
  expect(world.answered).toEqual([]);
  await pickShow(world, name);
});

// ------------------------------------------------------------ how it is laid out

Seen.When("I scroll to the last part", async (world: World) => {
  await lastPart(here(world)).scrollIntoViewIfNeeded();
  await world.moment();
});
Seen.Then("these are in view beside the parts:", async (world: World, { rows }: Under) => {
  const page = here(world);
  const parts = await partList(page);
  const { height } = page.page.viewportSize()!;
  for (const { card: name = "" } of rows) {
    const box = await page.box(card(page, name));
    expect({ name, beside: box.x >= parts.x + parts.width, inView: box.y >= 0 && box.y + box.height <= height }).toEqual({ name, beside: true, inView: true });
  }
});
Seen.Then("these are under the parts:", async (world: World, { rows }: Under) => {
  const page = here(world);
  const parts = await partList(page);
  for (const { card: name = "" } of rows) {
    const box = await page.box(card(page, name));
    expect({ name, under: box.y >= parts.y + parts.height && box.x < parts.x + parts.width }).toEqual({ name, under: true });
  }
});

/** Its page is a part of Automation's. */
at("screen").Given("I am making a rule on the Automation page", async (world: World) => {
  await world.windows.show("studio", "#automation/rule/new");
  await world.moment();
});
/** What my last stream was called, and I haven't changed since. */
at("screen").Given('the pre-show check says "The title is the same as last time"', async (world: World) => {
  await wasLiveWith(world, world.stats.state.title);
  await world.overlay.ready();
  await world.does((client) => client.request("preshow.check", {}));
  await world.time.sees(
    async () => {
      const { check } = await (await world.client()).request("preshow.get", {});
      expect(check?.phase).toBe("done");
      expect(check!.lines.map(({ title }) => title)).toContain("The title is the same as last time");
    },
    100,
    40_000,
  );
});
/** OBS is closed, and not a thing on stream can work without it. */
at("screen").Given('the pre-show check says "Not ready yet"', async (world: World) => {
  await haveShow(world, "Friday");
  await world.does((client) => client.request("preshow.check", {}));
  await world.time.sees(
    async () => {
      const { check, settings } = await (await world.client()).request("preshow.get", {});
      expect(check?.phase).toBe("done");
      expect(checkLook(check, settings, world.time.now()).title).toBe("Not ready yet");
    },
    100,
    40_000,
  );
});
