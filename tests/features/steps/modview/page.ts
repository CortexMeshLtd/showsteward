/** A moderator's page: who gets in, what they are told, see and press there (run/mod-browser.ts has their browser). */
import { expect } from "vitest";
import type { ModView } from "../../../../packages/protocol/src/modview.js";
import type { Kind, Page } from "../../run/mod-browser.js";
import type { PageElement } from "../../run/mod-dom.js";
import { PACE_MS } from "../../run/mods-world.js";
import { ME, personCalled, type Person } from "../../run/people.js";
import { Given, Then, When, word, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

word<Kind>("kind of device", { "a phone": "phone", "a computer": "computer" });

// ------------------------------------------------------------ coming and going

const opens = (world: World, who: Person, kind?: Kind): Promise<unknown> => world.mods.opens(who, { ...(kind ? { kind } : {}) });
Given("{who} opened my mod view", async (world: World, who: Person) => {
  await opens(world, who);
  await world.mods.isIn(who);
});
Given("{who} opened my mod view on {kind of device}", async (world: World, who: Person, kind: Kind) => {
  await opens(world, who, kind);
  await world.mods.isIn(who);
});
When("{who} opens my mod view", opens);
When("{who} opens my mod view on {kind of device}", opens);
When("{who} opens my mod view on {kind of device} for the first time", async (world: World, who: Person, kind: Kind) => {
  const browser = await world.mods.browser(who, kind);
  expect(browser.keys.size).toBe(0);
  await opens(world, who, kind);
});
When("{who} opens my mods' link on {kind of device}", (world: World, who: Person, kind: Kind) => world.mods.opensLink(who, kind));
When("{who} opens my mod view in a second tab", (world: World, who: Person) => world.mods.opens(who, { newTab: true }));
When("{who} closes my mod view", (world: World, who: Person) => world.mods.closes(who));
When("{who} closes my mod view on her computer", (world: World, who: Person) => world.mods.closes(who, "computer"));
/** Goes to its address and signs in with Twitch there, whatever the page was at. */
const signsIn = async (world: World, who: Person): Promise<void> => {
  await world.mods.opens(who);
  if (world.mods.page(who).app.m.stage.kind !== "channel") await world.mods.signsIn(who);
};
When("{who} signs in to my mod view", signsIn);
When("{who} signs in with Twitch at {string}", (world: World, who: Person, address: string) =>
  world.mods.opens(who, { at: address.replace(/^showsteward\.com/, "") }),
);

/** Whether they are at my channel's pages, or at a page that says why not. */
export const whereIs = (page: Page): string => {
  const { stage, link } = page.app.m;
  if (stage.kind === "channel") return link.status === "in" ? "let in" : link.status;
  return stage.kind === "refused" ? `turned away: ${stage.refused}${stage.whileOpen ? ", while it was open" : ""}` : stage.kind;
};
const isAt = async (world: World, who: Person, where: RegExp): Promise<void> => {
  await world.time.settle();
  const page = world.mods.page(who);
  if (!where.test(whereIs(page))) throw new Error(`${who.name} is "${whereIs(page)}". The page says: ${page.words}`);
};
Then("{who} is let in", (world: World, who: Person) => isAt(world, who, /^let in$/));
Then("{who} is turned away", (world: World, who: Person) => isAt(world, who, /^turned away: (not-given|not-a-mod|taken-away|no-longer)$/));
Then("{who} is cut off", (world: World, who: Person) => isAt(world, who, /^turned away: taken-away, while it was open$/));
Then("{who} is cut off at once, as no longer a mod", (world: World, who: Person) => isAt(world, who, /^turned away: no-longer, while it was open$/));
Then("{who} has to sign in with Twitch first", (world: World, who: Person) => isAt(world, who, /^sign-in$/));

// ------------------------------------------------------------ what they are told, and see

/** The page has a channel's login where it has no name for it. For Twitch the two are one. */
const says = (page: Page, words: string): boolean =>
  page.says(words) || page.says([ME, personCalled("OtherStreamer")].reduce((said, { name, login }) => said.replaceAll(name, login), words));
/** What has changed is on a page a second later at most (PACE_MS). */
const isTold = (world: World, who: Person, words: string): Promise<void> =>
  world.time.sees(
    () => {
      const pages = world.mods.pages(who);
      if (!pages.some((page) => says(page, words)))
        throw new Error(`${who.name}'s page says: ${pages.map((page) => page.words).join("\n--- ") || "nothing: it isn't open"}`);
    },
    250,
    PACE_MS,
  );
Then("{who} is told {string}", isTold);
Then("in my mod view, {string} says {string}", async (world: World, name: string, words: string) => {
  await world.time.advance(PACE_MS);
  const rows = world.mods.page(personCalled("ModMina")).items();
  expect(rows.find((row) => row.startsWith(name)) ?? `isn't there: ${rows.join(" | ")}`).toContain(words);
});
Then("{who} is told:", async (world: World, who: Person, { rows }: Under) => {
  for (const { words = "" } of rows) await isTold(world, who, words);
});
Then("{who} is told {string} in the first tab", async (world: World, who: Person, words: string) => {
  const [first] = world.mods.pages(who);
  // The relay goes round the channels the old one was open in.
  await world.time.sees(
    () => {
      if (!first || !says(first, words)) throw new Error(`Her first tab says: ${first?.words}`);
    },
    250,
    2_000,
  );
});

/** What the page calls some of what a scenario speaks of. */
const CALLED: Record<string, string> = { "Polls and predictions": "Prediction", Live: "Live controls" };
/** The names in the menu, some of which are words of other things there too. */
const PAGES: Record<string, ModView> = {
  ...{ Activity: "activity", Chat: "chat", Viewers: "viewers", Quotes: "quotes", "Blocked words": "filters", Wheels: "wheels", Games: "games" },
  ...{ Points: "points", Giveaways: "giveaways", "Channel rewards": "rewards", Live: "live", "Deck buttons": "deck" },
};
/** Everything there is to see for them: page by page, or what stands there instead of the pages. */
export async function allThatIsThere(world: World, who: Person): Promise<string[]> {
  await world.time.settle();
  const all: string[] = [];
  for (const page of world.mods.pages(who)) {
    const { app } = page;
    const looks = (): void => void all.push(page.words, ...page.names());
    if (app.m.stage.kind !== "channel" || app.m.link.status !== "in") {
      looks();
      continue;
    }
    const { area } = app.m;
    for (const one of areasOf(page)) {
      app.go(one);
      await world.time.settle();
      looks();
    }
    app.go(area);
    await world.time.settle();
  }
  return all;
}
/** The pages in the menu now. */
export const areasOf = (page: Page): ModView[] => (Object.keys(AREAS) as ModView[]).filter((area) => page.hasArea(area));
const AREAS: Record<ModView, true> = {
  ...{ home: true, activity: true, chat: true, viewers: true, quotes: true, filters: true, wheels: true, games: true, points: true },
  ...{ giveaways: true, rewards: true, stream: true, live: true, deck: true },
};
const canSee =
  (can: boolean) =>
  async (world: World, who: Person, what: string): Promise<void> => {
    const all = await allThatIsThere(world, who);
    if (all.length === 0) throw new Error(`${who.name} hasn't my mod view open`);
    const words = CALLED[what] ?? what;
    // What a button of my deck does is longer than what stands on it. Those few words may be in a message as well: "!x".
    const onDeck = world.isRunning ? await world.decks.phone.wordsOn(what) : words;
    const area = PAGES[what];
    const isThere = area
      ? world.mods.pages(who).some((page) => page.hasArea(area) && page.canPress(words))
      : all.some((one) => one.includes(words) || one.startsWith(onDeck));
    if (isThere !== can) throw new Error(`${who.name} can${can ? "'t" : ""} see "${words}". What is there:\\n${all.join("\\n")}`);
  };
Then("{who} can see {string} in my mod view", canSee(true));
Then("{who} can't see {string} in my mod view", canSee(false));
Then("{who} can't see anything of my channel", async (world: World, who: Person) => {
  await world.time.settle();
  for (const page of world.mods.pages(who)) {
    const { m } = page.app;
    expect({ at: m.stage.kind, link: m.link.status, buttons: page.buttons("Chat").length }).toEqual({ at: "refused", link: "idle", buttons: 0 });
  }
});

// ------------------------------------------------------------ what they press

/** Those of the Live controls, by which part of them they are in: several have a "Pause". */
const LIVE: Record<string, [part: string, button: string]> = {
  ...{ Skip: ["Alerts", "Skip"], Pause: ["Alerts", "Pause"], Resume: ["Alerts", "Resume"], Replay: ["Alerts", "Replay"] },
  "Pause music": ["Music", "Pause"],
};
/** Where a button is, for one that isn't on the page they have open. */
export async function buttonOf(world: World, who: Person, said: string): Promise<[Page, PageElement]> {
  const name = said.replace(/^(.+) \+$/, "$1: add one");
  const page = world.mods.page(who);
  const live = LIVE[name];
  if (live) {
    page.app.go("live");
    await world.time.settle();
    return [page, page.button(live[1], page.part(live[0]))];
  }
  if (page.canPress(name)) return [page, page.button(name)];
  if (page.app.m.link.status === "in")
    for (const area of areasOf(page)) {
      page.app.go(area);
      await world.time.settle();
      if (page.canPress(name)) return [page, page.button(name)];
      // A sound of the mixer's: what is pressed there is its mute.
      if (page.canPress(`Mute ${name}`)) return [page, page.button(`Mute ${name}`)];
    }
  // A deck's button has shorter words on it than what it does.
  const words = world.isRunning ? await world.decks.phone.wordsOn(name) : name;
  if (words !== name) return buttonOf(world, who, words);
  return [page, page.button(name)];
}
async function presses(world: World, who: Person, name: string): Promise<void> {
  // ShowSteward tells a page of what has changed once a second at most.
  await world.time.advance(PACE_MS);
  const [page, button] = await buttonOf(world, who, name);
  page.click(button);
  await world.time.settle();
}
When("{who} presses {string} in my mod view", presses);
When("{who} answers {string}", presses);
When("{who} mutes {string} in my mod view", async (world: World, who: Person, name: string) => {
  await presses(world, who, name);
  // The program that mixes is told a moment after it is changed.
  await world.time.advance(100);
});
/** The second before the page has heard anything of the first. */
When("{who} presses {string} in my mod view twice at once", async (world: World, who: Person, name: string) => {
  await world.time.advance(PACE_MS);
  const [page, button] = await buttonOf(world, who, name);
  page.click(button);
  page.click(button);
  await world.time.settle();
});
Given("{who} pressed {string} in my mod view", (world: World, who: Person, name: string) => presses(world, who, name));
When("{who} presses {string} in my mod view just as ShowSteward closes", async (world: World, who: Person, name: string) => {
  await world.time.advance(PACE_MS);
  const [page, button] = await buttonOf(world, who, name);
  // It hears the press, and is gone before its answer gets anywhere.
  (await world.mods.relay()).hearsNoMore();
  page.click(button);
  await world.closeShowSteward();
});
When("{who} presses {string} {int} times in my mod view", async (world: World, who: Person, name: string, times: number) => {
  for (let i = 0; i < times; i++) await presses(world, who, name);
});
Then("{who} can press {string}", async (world: World, who: Person, name: string) => {
  await world.time.settle();
  if (!world.mods.pages(who).some((page) => page.canPress(name))) throw new Error(`She can't press "${name}". Her page says: ${world.mods.page(who).words}`);
});
Then("{who} can press:", async (world: World, who: Person, { rows }: Under) => {
  await world.time.settle();
  for (const { button = "" } of rows) world.mods.page(who).button(button);
});
Then("{who} is asked {string}", isTold);
