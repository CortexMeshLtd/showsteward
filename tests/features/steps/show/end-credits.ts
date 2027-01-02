/** Who the end credits have, as the overlay is given them. How they roll takes a browser. */
import { expect } from "vitest";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import {
  ALERT_TYPES,
  END_CREDITS_GROUP_WORDS,
  END_CREDITS_GROUPS,
  END_CREDITS_WIDGET,
  drawnProps,
  type EndCreditsOnStream,
} from "../../../../packages/protocol/src/index.js";
import { setting } from "../../run/by-name.js";
import { asSaid } from "../../run/not-written.js";
import { ME, personCalled, type Person } from "../../run/people.js";
import { at, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { tests } from "../shared/alerts.js";
import { cheers, gifts, raids, resubscribes } from "../shared/support.js";

const Core = at("core");

// ------------------------------------------------------------ everybody who takes part

const account = (who: Person): Record<string, string> => ({ user_id: who.id, user_login: who.login, user_name: who.name });
const follows = (world: World, who: Person): Promise<void> =>
  world.happens("channel.follow", { ...account(who), followed_at: new Date(world.time.now()).toISOString() });
const TAKES_PART: [RegExp, (world: World, who: Person, ...parts: string[]) => Promise<unknown>][] = [
  [/^follows?$/, follows],
  [/^cheers (\d+) bits$/, (world, who, bits) => cheers(world, who, Number(bits))],
  [/^raids with (\d+) viewers$/, (world, who, viewers) => raids(world, who, Number(viewers))],
  [/^subscribes$/, (world, who) => world.happens("channel.subscribe", { ...account(who), tier: "1000", is_gift: false, is_free_trial: false })],
  [/^subscribes for the (\d+)(?:st|nd|rd|th) month$/, (world, who, month) => resubscribes(world, who, Number(month))],
  [/^gives (\d+) subs$/, (world, who, count) => gifts(world, who, Number(count))],
  [/^chats?$/, (world, who) => world.says(who, "Hello everybody")],
  [
    /^gives ([£€])([\d.]+) on Ko-fi(, privately)?$/,
    (world, { name }, sign, value, privately) => {
      if (privately) world.donations.asksPrivacy("kofi", name);
      return world.donations.pays("kofi", { name, money: { value: Number(value), currency: sign === "£" ? "GBP" : "EUR" } });
    },
  ],
];
function thePeople(world: World, who: string): Person[] {
  if (who === "I") return [ME];
  if (who === "a chat bot that is a moderator") {
    const bot = personCalled("Nightbot");
    world.onTwitch.of(bot).badges.add("moderator");
    return [bot];
  }
  const [, many] = /^(\d+) viewers$/.exec(who) ?? [];
  return many ? Array.from({ length: Number(many) }, (_, i) => personCalled(`viewer_${i + 1}`)) : [personCalled(who)];
}
When("this happens on my stream:", async (world: World, { rows }: Under) => {
  for (const { who = "", what = "" } of rows) {
    const [, does] = TAKES_PART.find(([words]) => words.test(what)) ?? [];
    if (!does) throw new Error(`Say how somebody "${what}", in steps/show/end-credits.ts`);
    const parts = TAKES_PART.find(([words]) => words.test(what))![0]
      .exec(what)!
      .slice(1);
    for (const one of thePeople(world, who)) await does(world, one, ...parts);
  }
});
When("{int} people followed me", async (world: World, count: number) => {
  for (const one of thePeople(world, `${count} viewers`)) await follows(world, one);
});
When("somebody with a rude name follows me", (world: World) => follows(world, personCalled(asSaid("[a slur]"))));
When("I test every alert", async (world: World) => {
  for (const { key } of ALERT_TYPES) if (STARTER_ALERT_IDS[key]) await tests(world, key);
});
When("{int} people watch the first half of my stream, and {int} the second", async (world: World, first: number, second: number) => {
  // Long halves: what was so as it began, before Twitch was asked, is no part of either.
  for (const viewers of [first, second]) {
    world.watching = world.stats.state.stream!.viewers = viewers;
    await world.time.advance(2 * 60_000);
  }
});

// ------------------------------------------------------------ the credits

/** The widget as every page has it, on stream or not. */
const inThem = async (world: World): Promise<{ credits: EndCreditsOnStream; firstLine: string }> => {
  await world.overlay.ready();
  await world.overlay.hasWidget(END_CREDITS_WIDGET);
  // They are told of new people once a second at the most.
  await world.time.advance(1_500);
  const [it] = world.overlay.shows().filter(({ type }) => type === END_CREDITS_WIDGET);
  if (!it?.widget) throw new Error(`The end credits aren't on stream. On stream now:\n  ${world.overlay.inWords()}`);
  return drawnProps(it.widget) as unknown as { credits: EndCreditsOnStream; firstLine: string };
};
const linesOf = async (world: World): Promise<{ group: string; line: string }[]> => {
  const { credits, firstLine } = await inThem(world);
  return [
    { group: "", line: firstLine },
    ...END_CREDITS_GROUPS.flatMap((group) =>
      credits[group].map(({ name, detail }) => ({ group: END_CREDITS_GROUP_WORDS[group].title, line: [name, detail].filter(Boolean).join(" · ") })),
    ),
  ];
};
Core.Then("the end credits have:", async (world: World, { rows }: Under) => {
  const all = await linesOf(world);
  // All of each group that is spoken of.
  const groups = new Set(rows.map(({ group }) => group));
  expect(all.filter(({ group }) => groups.has(group))).toEqual(rows);
});
const people = async (world: World): Promise<string[]> => (await linesOf(world)).filter(({ group }) => group !== "").map(({ line }) => line);
Core.Then("the end credits have nobody in them", async (world: World) => expect(await people(world)).toEqual([]));
const dontSay = async (world: World, ...words: string[]): Promise<void> => {
  const all = await people(world);
  // Nobody is in them: they say nothing of anybody.
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((line) => words.some((word) => new RegExp(`(?<!\\w)${word}(?!\\w)`).test(line)))).toEqual([]);
};
Core.Then("the end credits don't say {string}", (world: World, words: string) => dontSay(world, words));
Core.Then("the end credits don't say {string} or {string}", dontSay);
Core.Then("the pretend people are in the end credits", async (world: World) => {
  const { credits } = await inThem(world);
  expect({ followers: credits.followers.length, subscribers: credits.subscribers.length }).toEqual({ followers: 1, subscribers: 1 });
});

setting("First line", {
  get: async (world) => (await inThem(world)).firstLine,
  set: async (world, words) => {
    await world.overlay.ready();
    await world.overlay.hasWidget(END_CREDITS_WIDGET);
    const client = await world.client();
    const { defaultLayout } = await client.request("overlayLayouts.get", {});
    const { layout } = await client.request("overlayLayout.get", { layout: defaultLayout });
    const { id } = layout.widgets.find(({ type }) => type === END_CREDITS_WIDGET)!;
    return client.request("overlayWidgets.setProps", { layout: defaultLayout, id, props: { firstLine: words }, merge: true });
  },
});
