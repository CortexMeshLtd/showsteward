/** What a moderator's page looks like as they use it, on a phone or a computer (page.ts has who gets in, and what they see). */
import { expect } from "vitest";
import { MOD_LEVEL_LABELS, MOD_TICKS, ticksOf, type ModTick } from "../../../../packages/protocol/src/modview.js";
import { canBeAsked } from "../../run/asked.js";
import type { Page } from "../../run/mod-browser.js";
import type { PageElement } from "../../run/mod-dom.js";
import { PACE_MS } from "../../run/mods-world.js";
import { personCalled, type Person } from "../../run/people.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { moderates } from "./channels.js";
import { deckButtons } from "./deck-keys.js";
import { areasOf, buttonOf } from "./page.js";

const Screen = at("screen");
const plain = (element: PageElement | undefined): string => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const within = (page: Page, selector: string): PageElement[] => page.document.getElementById("app")!.querySelectorAll(selector);
const nowOn = async (world: World, who: Person): Promise<Page> => {
  await world.time.settle();
  return world.mods.page(who);
};

// ------------------------------------------------------------ what it asks ShowSteward for

canBeAsked<{ by: number }>("Add 1 to Deaths", "mod: counters.change", { is: ({ by }) => by === 1 });
canBeAsked<{ title: string }>("Change the title", "mod: stream.info", { with: ({ title }) => ({ Title: title }) });
canBeAsked<{ soundId: string }>("Ask to unmute", "mod: mixer.askUnmute", {
  with: async ({ soundId }, world) => {
    const { channels } = await (await world.client()).request("mixer.get", {});
    return { Sound: channels.find(({ id }) => id === soundId)?.name };
  },
});
canBeAsked<{ key: string }>("Press a deck button", "mod: deck.press", {
  with: async ({ key }, world) => ({ Button: (await deckButtons(world)).find((button) => button.key === key)?.label }),
});

// ------------------------------------------------------------ the menu, the tabs and who else is there

const HELPER = new Set<ModTick>(MOD_TICKS.filter((tick) => ticksOf({ level: "helper", ticks: [] } as never).has(tick)));
Then("{who} can see only the areas a Helper has", async (world: World, who: Person) => {
  const page = await nowOn(world, who);
  const { navFor } = await import("../../../../apps/relay/src/modview-page/client/areas.js");
  const { AREA_INFO } = await import("../../../../apps/relay/src/modview-page/client/areas.js");
  const menu = within(page, ".mnav")[0]!.querySelectorAll("a").map(plain);
  expect(menu).toEqual(navFor(HELPER).flatMap(({ areas }) => areas.map((area) => AREA_INFO[area].label)));
  expect(menu).toEqual([
    "Home",
    "Activity",
    "Chat",
    "Viewers",
    "Quotes",
    "Blocked words",
    "Wheels",
    "Giveaways",
    "Channel rewards",
    "Title, polls and raids",
    "Live controls",
  ]);
  expect(areasOf(page)).toHaveLength(menu.length);
});
Then('{who}\'s own line in "Mods here now" says {string}', async (world: World, who: Person, words: string) => {
  const page = await nowOn(world, who);
  page.app.go("home");
  const again = await nowOn(world, who);
  const lines = within(again, ".item").filter((line) => plain(line.querySelectorAll(".t")[0]) === who.name);
  expect(lines.map((line) => plain(line.querySelectorAll(".s")[0]))).toEqual([expect.stringContaining(words)]);
});
for (const [words, there] of [
  ['{who} sees {who} in "Mods here now"', true],
  ['{who} doesn\'t see {who} in "Mods here now"', false],
] as const)
  Then(words, async (world: World, who: Person, other: Person) => {
    (await nowOn(world, who)).app.go("home");
    const names = within(await nowOn(world, who), ".item").map((line) => plain(line.querySelectorAll(".t")[0]));
    expect(names).toContain(who.name);
    expect(names.includes(other.name), names.join(", ")).toBe(there);
  });
When("{who} opens my mod view on a phone, with every tick", async (world: World, who: Person) => {
  await setTicks(world, who, [...MOD_TICKS]);
  await world.mods.opens(who, { kind: "phone" });
});
When("{who} has only the ticks for chat", (world: World, who: Person) => setTicks(world, who, ["chat.watch", "chat.moderate"]));
const setTicks = async (world: World, who: Person, ticks: ModTick[]): Promise<void> => {
  await world.puts((client) => client.request("modView.setMod", { userId: who.id, level: "custom", ticks, panicAllowed: ticks.includes("live.panic") }));
  await world.time.settle();
};
Then("the tabs are {string}", async (world: World, tabs: string) => {
  const page = await nowOn(world, personCalled("ModMina"));
  expect(within(page, ".mtabs")[0]?.querySelectorAll("button").map(plain).join(", ")).toBe(tabs);
});

// ------------------------------------------------------------ two channels

Given("OtherStreamer and I both gave {who} the mod view", async (world: World, who: Person) => {
  const other = personCalled("OtherStreamer");
  moderates(world, who, other);
  await world.puts((client) => client.request("modView.setOn", { on: true }));
  await world.puts((client) => client.request("modView.setMod", { userId: who.id, on: true }));
  await world.mods.gives(other, who, MOD_LEVEL_LABELS.trusted);
  // The relay tells each of them afterwards who has given them theirs.
  await world.time.advance(2_000);
});
/** Nothing of theirs has a line to the relay: they gave it, and closed ShowSteward. */
Given("OtherStreamer's ShowSteward is closed", async (world: World) => {
  world.mods.closesAt(personCalled("OtherStreamer"));
  await world.time.settle();
  expect(await world.mods.isOpenAt(personCalled("OtherStreamer"))).toBe(false);
});
When('{who} chooses {who} for "Switch channel"', async (world: World, who: Person, owner: Person) => {
  const page = await nowOn(world, who);
  const chan = page.canPress("Switch channel") ? page.button("Switch channel") : within(page, ".chan")[0]!;
  page.click(chan);
  const open = await nowOn(world, who);
  const row = within(open, ".chanrow").find((one) => plain(one).includes(owner.login) || plain(one).includes(owner.name));
  if (!row) throw new Error(`There is no ${owner.name} to switch to. The page says: ${open.words}`);
  open.click(row);
  await world.time.settle();
});

// ------------------------------------------------------------ chat, on her page

When("{who} presses {who}'s message", (world: World, who: Person, author: Person) => world.mods.pressesMessageOf(who, author));
Then("{who} can choose these for {string}:", async (world: World, who: Person, name: string, { rows }: Under) => {
  const page = await nowOn(world, who);
  expect(
    chooser(page, name)
      .querySelectorAll("button")
      .map((button) => ({ choice: plain(button) })),
  ).toEqual(rows);
});
Then("{string} is chosen for {who}", async (world: World, choice: string, who: Person) => {
  const page = await nowOn(world, who);
  const chosen = within(page, ".seg").flatMap((seg) => seg.querySelectorAll("button").filter((one) => one.getAttribute("aria-selected") === "true"));
  expect(chosen.map(plain)).toContain(choice);
});
/** The row of choices under its name. */
const chooser = (page: Page, name: string): PageElement => {
  const groups = within(page, ".col").filter((one) => one.querySelectorAll(".seg").length === 1 && plain(one.querySelectorAll(".label")[0]) === name);
  const [seg] = groups.at(-1)?.querySelectorAll(".seg") ?? [];
  if (!seg) throw new Error(`There is nothing to choose for "${name}". The page says: ${page.words}`);
  return seg;
};
Then("{who} can't send it until she has typed a reason", async (world: World, who: Person) => {
  const page = await nowOn(world, who);
  const sends = (): boolean => page.buttons("Warn", page.sheet!).some((button) => !button.disabled);
  expect(sends()).toBe(false);
  await page.types("Reason", "   ");
  expect(sends()).toBe(false);
  await page.types("Reason", "No spoilers");
  expect(sends()).toBe(true);
});
Screen.Then("{who}'s card has her first and last time here, her watch time and her messages", async (world: World, who: Person) => {
  const page = await nowOn(world, personCalled("ModMina"));
  expect(page.words).toContain(who.name);
  expect(page.tiles()).toMatchObject({ "First seen": "Today", "Last here": "Today", "Watch time": "0 min", Messages: "1" });
});
When("{who}'s sign-in with Twitch ends", async (world: World, who: Person) => {
  world.mods.signInEnds(who);
  // She finds out by the next thing that Twitch refuses.
  const page = await nowOn(world, who);
  await world.time.during(page.app.twitch({ call: "shield", on: true }, null, ""));
});

// ------------------------------------------------------------ typing, holding and a page that keeps changing

When("{who} types {string} in {string}", async (world: World, who: Person, text: string, box: string) => {
  const page = await nowOn(world, who);
  if (box !== "Title") throw new Error(`Say where "${box}" is on her page, in steps/modview/on-her-page.ts`);
  page.app.go("stream");
  await (await nowOn(world, who)).types(box, text);
});
Then("on {who}'s page, {string} says {string}", async (world: World, who: Person, box: string, words: string) =>
  expect((await nowOn(world, who)).field(box).value).toBe(words),
);
/** Presses, each while the page is drawn anew between the finger's going down and coming up. */
When("{who} presses {string} {int} times while her page keeps changing", async (world: World, who: Person, name: string, times: number) => {
  await buttonOf(world, who, name);
  for (let i = 0; i < times; i++) {
    const page = await nowOn(world, who);
    const button = page.button(name);
    page.down(button);
    await world.says(personCalled("Kettle_Kat"), `hello ${i}`);
    // She is told of it a second later at most.
    await world.time.advance(PACE_MS);
    page.up(button);
    page.lands(button);
    await world.time.settle();
  }
});
const HELD: Record<string, number> = { "half a second": 500, "a second": 1_050 };
When('{who} holds "Hold for panic" in my mod view for {string}', async (world: World, who: Person, long: string) => {
  const ms = HELD[long];
  if (ms === undefined) throw new Error(`Say how long "${long}" is, in steps/modview/on-her-page.ts`);
  const [page, key] = await buttonOf(world, who, "Panic button");
  page.down(key);
  await world.time.advance(ms);
  page.up(key);
  // It draws nothing while a button is held, and looks every tenth of a second whether it still is.
  await world.time.advance(200);
});
Then("nothing is asked of Twitch as me", async (world: World) => {
  await world.time.settle();
  // Here are only ShowSteward's own: what her page asks is in world.mods.
  expect(world.onTwitch.sent).toEqual([]);
});
