/** The mod view in my own windows: its page in the Studio, and what of it is on the dashboard. */
import { expect } from "vitest";
import { newPartId } from "../../../../apps/desktop/src/renderer/shows/show-things.js";
import { MOD_TICK_INFO, MOD_TICKS, type ModLevel } from "../../../../packages/protocol/src/modview.js";
import { canBeAsked } from "../../run/asked.js";
import { ME, personCalled, type Person } from "../../run/people.js";
import { at, Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { changeShow, haveShow, pickShow } from "../shared/my-show.js";
import { wheelCalled } from "../shared/wheels.js";
import { moderates, untilAskedAgain } from "./channels.js";
import { tickCalled } from "./mods.js";

const Screen = at("screen");
Screen.Then("{string} can't be switched on: {string}", async (world: World, name: string, why: string) => {
  const it = (await here(world).front()).getByRole("switch", { name });
  expect(await it.isDisabled()).toBe(true);
  expect(
    await it.evaluate((el) =>
      (el as unknown as { closest: (of: string) => { getAttribute: (name: string) => string } }).closest("[title]")?.getAttribute("title"),
    ),
  ).toBe(why);
});
const here = (world: World) => world.windows.front();

// ------------------------------------------------------------ what they ask ShowSteward for

canBeAsked<{ answer: string }>("Tell ModMina not now", "modView.answerUnmute", { is: ({ answer }) => answer === "not-now" });
canBeAsked<{ answer: string }>("Unmute Microphone", "modView.answerUnmute", { is: ({ answer }) => answer === "unmute" });
canBeAsked<{ channel: string }>("Raid OtherStreamer", "raids.start", { is: ({ channel }) => channel === "otherstreamer" });

// ------------------------------------------------------------ the Mod view page

const onThePage = (world: World): boolean => world.windows.at("studio") !== null;
/** As "Adjust" has it, opened first; or as ShowSteward is asked, where no window of mine is open. */
Screen.When("I turn {switch} {string} for {who}", async (world: World, on: boolean, name: string, who: Person) => {
  const tick = tickCalled(name);
  if (!onThePage(world)) throw new Error("The Mod view page isn't open");
  const page = here(world);
  await page.press("Adjust", who.name);
  await page.turn(MOD_TICK_INFO[tick].short, on);
  await page.press("Done");
  await world.time.settle();
});
Screen.When("I take the mod view away from {who}", async (world: World, who: Person) => {
  await here(world).press("Take away", who.name);
  await world.time.settle();
});
/** Before she did something with it, or after. */
Given("I changed the wheel {string} since then", async (world: World, name: string) => {
  const { wheel, rev } = await wheelCalled(world, name);
  const mine = { id: "wc-choicemine", label: "Mine", shares: 1, off: false };
  await world.puts((client) => client.request("wheels.save", { rev, wheel: { ...wheel, choices: [...wheel.choices, mine] } }));
});
Screen.When("I make {who} {string} in my mod view", async (world: World, who: Person, level: string) => {
  const it = level.toLowerCase() as ModLevel;
  await world.puts((client) => client.request("modView.setMod", { userId: who.id, level: it, ...(it === "trusted" ? { panicAllowed: true } : {}) }));
});
Given("{who} has never been allowed to press the panic button", async (world: World, who: Person) => {
  const { mods } = await (await world.client()).request("modView.get", {});
  expect(mods.find(({ userId }) => userId === who.id)?.panicAllowed).toBe(false);
});
const NEVER = [/run(s|ning)? (a )?programs?/i, /web requests?/i, /Home Assistant/i, /sign-ins?/i, /OBS/, /\bads?\b/i];
Screen.Then(
  '"Never for mods" lists running a program, web requests, Home Assistant actions, my sign-ins, OBS and ads, none of which has a tick',
  async (world: World) => {
    const words = await here(world).words();
    const [, list = ""] = /Never for mods(.+)/.exec(words.replace(/\s+/g, " ")) ?? [];
    for (const one of NEVER) expect(list).toMatch(one);
    const ticks = MOD_TICKS.flatMap((tick) => [MOD_TICK_INFO[tick].label, MOD_TICK_INFO[tick].short]);
    // The one tick that says "ad" anywhere would be a tick for ads.
    expect(ticks.filter((label) => [/program/i, /web request/i, /Home Assistant/i, /sign-in/i, /\bOBS\b/, /\bads?\b/i].some((one) => one.test(label)))).toEqual(
      [],
    );
  },
);
Given("ShowSteward's relay isn't online yet", (world: World) => {
  if (world.isRunning) throw new Error("ShowSteward runs already, and reads whether the relay is online when it starts");
  Object.assign(world.options, { relay: "off" });
});
/** With the ShowSteward that comes with it, which finds it there as it starts. */
Screen.When("ShowSteward's relay is online", async (world: World) => {
  delete (world.options as { relay?: unknown }).relay;
  await world.closeShowSteward();
  await world.startShowSteward();
  await world.windows.goTo("Mod view");
});
Screen.Then("{who}'s line has the short code of her computer, and her page says the same", async (world: World, who: Person) => {
  const code = world.mods.page(who).app.m.deviceCheck;
  expect(code).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){2}$/);
  await here(world).saysOf(who.name, `Device: ${code} (computer)`);
  expect(world.mods.page(who).words).toContain(`This device: ${code}`);
});
Screen.Then("{string} is grey, and says {string}", async (world: World, name: string, words: string) => {
  const page = here(world);
  await page.saysOf(name, words);
  expect(await page.thing(name).then((row) => page.names(["button"], row))).toEqual([]);
  expect(await page.isDimmed(name)).toBe(true);
});

// ------------------------------------------------------------ the channels I mod for, on the dashboard

Given("{who} gave me the mod view, as {string}", async (world: World, owner: Person, level: string) => {
  moderates(world, ME, owner);
  await world.mods.gives(owner, ME, level);
  // Said once the story has begun, and still from before it.
  if (world.isRunning) await untilAskedAgain(world);
});
Screen.When("{who} gives me the mod view, as {string}", async (world: World, owner: Person, level: string) => {
  moderates(world, ME, owner);
  await world.mods.gives(owner, ME, level);
  await untilAskedAgain(world);
});
Screen.When("{who} goes live", async (world: World, owner: Person) => {
  world.mods.goesLiveAt(owner);
  await untilAskedAgain(world);
});
Screen.When("{who} closes their ShowSteward", async (world: World, owner: Person) => {
  world.mods.closesAt(owner);
  await untilAskedAgain(world);
});
const dotOf = async (world: World, name: string): Promise<number> => {
  await world.time.settle();
  const shield = await here(world).button(name);
  return shield.locator(".pip").count();
};
Screen.Then("the shield {string} has a dot", async (world: World, name: string) => expect(await dotOf(world, name)).toBe(1));
Screen.Then("the shield {string} has no dot", async (world: World, name: string) => expect(await dotOf(world, name)).toBe(0));

// ------------------------------------------------------------ raids on the dashboard

Given("my moderators suggested these raids, one after another:", async (world: World, { rows }: Under) => {
  for (const { channel = "", from = "" } of rows) {
    const to = world.raids.channel(channel);
    to.stream = { viewers: 50, title: "Live now", startedAt: new Date(world.time.now() - 3_600_000).toISOString() };
    const mod = personCalled(from);
    const { mods } = await (await world.client()).request("modView.get", {});
    if (!mods.some(({ userId, on }) => userId === mod.id && on)) await world.puts((client) => client.request("modView.setMod", { userId: mod.id, on: true }));
    await world.mods.opens(mod);
    await world.mods.does(mod, { type: "raids.suggest", channel: { id: to.who.id, login: to.who.login } });
    await world.time.advance(1_000);
  }
  expect((await (await world.client()).request("modView.get", {})).raidSuggestions).toHaveLength(rows.length);
});
const CARDS = "Raid suggestions from your mods";
const cardsOf = async (world: World): Promise<string[]> => {
  await world.time.settle();
  const list = (await here(world).front()).getByRole("list", { name: CARDS });
  return (await list.count()) === 0 ? [] : list.locator("li b").allInnerTexts();
};
Screen.Then("the page has cards for {string}", async (world: World, names: string) => expect((await cardsOf(world)).join(", ")).toBe(names));
Screen.Then("the page has no card for {string}", async (world: World, name: string) => expect(await cardsOf(world)).not.toContain(name));

Screen.When('I press "Raid" on {string} in "From your mods"', async (world: World, name: string) => {
  const cards = (await here(world).front()).locator("ul.raid-cards").first().getByRole("listitem").filter({ hasText: "suggests" });
  await cards
    .filter({ hasText: name })
    .getByRole("button", { name: `Raid ${name}` })
    .click();
  await world.moment();
});
Screen.Then("{string} lists {string}", async (world: World, heading: string, names: string) => {
  await world.time.settle();
  // The heading and what is under it, up to the next one: in the drawer they are all beside each other.
  const all = await (await here(world).front()).innerText();
  const from = all.toLowerCase().indexOf(heading.toLowerCase());
  expect(from, all).toBeGreaterThanOrEqual(0);
  const said = all.slice(from).split(/\n(?:Following|Favourites)\b/i)[0]!;
  const found = names.split(", ").map((name) => ({ name, at: said.indexOf(name) }));
  expect(
    found.filter(({ at: where }) => where < 0).map(({ name }) => name),
    said,
  ).toEqual([]);
  expect(
    found
      .toSorted((a, b) => a.at - b.at)
      .map(({ name }) => name)
      .join(", "),
  ).toBe(names);
});

// ------------------------------------------------------------ when we both changed it

/** OBS is told to start the stream, and hasn't yet. */
Screen.When('ShowSteward finds that they clash while I am going through "Go live"', async (world: World) => {
  await world.startShowSteward();
  await haveShow(world, "Friday");
  await pickShow(world, "Friday");
  const parts = [{ id: newPartId(), name: "Welcome", minutes: null, movesOn: false, things: [] }];
  await changeShow(world, (show) => ({ ...show, goLive: true, parts }), "Friday");
  await world.obs.opens();
  world.obs.it.stream.onRequest = "nothing";
  const client = await world.client();
  expect(await client.request("shows.start", { from: "dashboard" })).toMatchObject({ ok: true });
  const now = () => client.request("shows.get", {});
  await world.time.sees(async () => expect((await now()).asking).not.toBeNull(), 100, 30_000);
  // Something else isn't ready, in this story: it goes on.
  const first = (await now()).asking!;
  if (first.kind === "not-ready") void client.request("shows.answer", { id: first.id, answer: "yes" });
  await world.time.sees(async () => expect((await now()).asking?.kind).toBe("go-live"), 100, 30_000);
  void client.request("shows.answer", { id: (await now()).asking!.id, answer: "yes" });
  await world.time.sees(async () => expect((await now()).goingLive).toBe(true), 100, 5_000);
  await world.time.sees(async () => expect((await client.request("modView.get", {})).clashes).toHaveLength(1), 100, 10_000);
  expect((await now()).goingLive).toBe(true);
  await world.windows.show("dashboard");
});
Screen.When("I finish going live", async (world: World) => {
  await world.obs.does((obs) => obs.setStreaming(true));
  await world.time.sees(async () => expect((await (await world.client()).request("shows.get", {})).running).not.toBeNull(), 100, 5_000);
});
Screen.Then("the question shows both changes", async (world: World) => {
  await world.time.settle();
  const [yours = "", theirs = "", ...more] = await (await here(world).front()).locator(".mvd-both > div").allInnerTexts();
  expect(more).toEqual([]);
  expect(yours).toMatch(/^Yours, now[\s\S]*Mine/);
  expect(yours).not.toContain("Dance");
  // Hers is told by what it does to mine.
  expect(theirs).toMatch(/^ModMina's[\s\S]*added "Dance", took out "Mine"/);
  // A question just opened takes no press for a moment: it is read first.
  await world.time.advance(1_000);
});

// ------------------------------------------------------------ what was made at the start

Screen.Then('both are listed, each with when she saved it and its own "Undo"', async (world: World) => {
  await world.time.settle();
  const rows = (await here(world).front()).locator(".mvd-held-items li.row");
  const said = (await rows.allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  expect(said).toEqual([expect.stringMatching(/ · held \d\d:\d\d Undo$/), expect.stringMatching(/ · held \d\d:\d\d Undo$/)]);
});

// ------------------------------------------------------------ a moderator's note

Given("{who}'s card has a note from {who}", async (world: World, who: Person, mod: Person) => {
  await world.says(who, "hello");
  await world.puts((client) => client.request("modView.setOn", { on: true }));
  await world.puts((client) => client.request("modView.setMod", { userId: mod.id, on: true, level: "trusted", panicAllowed: true }));
  await world.mods.opens(mod);
  await world.mods.does(mod, { type: "viewers.note", viewer: { id: who.id, login: who.login }, note: "Lovely, helps new people" });
  expect(await notesOf(world, who)).toEqual([mod.name]);
});
const notesOf = async (world: World, { id }: Person): Promise<string[]> => {
  await world.time.settle();
  const { person } = await (await world.client()).request("regulars.person", { id });
  return (person?.modNotes ?? []).map(({ byName }) => byName);
};
Then("{who}'s card has a note from {who}", async (world: World, who: Person, mod: Person) => expect(await notesOf(world, who)).toEqual([mod.name]));
Then("{who}'s card has no note from {who}", async (world: World, who: Person, mod: Person) => expect(await notesOf(world, who)).not.toContain(mod.name));
