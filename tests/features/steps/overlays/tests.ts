/** Tests I send from the dashboard's Test menu. */
import "../show/rehearsal.js";
import { expect } from "vitest";
import { builtInAnimation, TEST_ALERT_KINDS } from "../../../../packages/protocol/src/index.js";
import { canBeAsked } from "../../run/asked.js";
import { personCalled } from "../../run/people.js";
import { aPart } from "../../run/seeing.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { alertsIn, allPlayed } from "../shared/alerts.js";
import { alertOnStream } from "../shared/on-stream.js";

When("I send these tests at once:", (world: World, { rows }: Under) => {
  keepsLooking(world);
  return world.does((client) =>
    Promise.all(
      rows.map(({ test = "" }) => {
        const kind = TEST_ALERT_KINDS.find((one) => one === test);
        if (!kind) throw new Error(`The Test menu has no "${test}". It has: ${TEST_ALERT_KINDS.join(" · ")}`);
        return client.request("alerts.test", { kind });
      }),
    ),
  );
});
/** None beside another; and with no gap after it, which is for real ones. */
Then("each starts as the one before it finishes", (world: World) => {
  const all = alertsIn(world);
  expect(all.length).toBeGreaterThan(1);
  const gaps = all.slice(1).map((play, i) => {
    const before = all[i]!;
    return play.from - before.from - (before.durationMs ?? (before.document ?? builtInAnimation(before.animation))!.durationMs);
  });
  for (const gap of gaps) {
    expect(gap, `ms between them: ${gaps.join(", ")}`).toBeGreaterThanOrEqual(0);
    expect(gap, `ms between them: ${gaps.join(", ")}`).toBeLessThan(1_500);
  }
});
When("I send the test {string}", async (world: World, name: string) => {
  if (name !== "Chat lines") throw new Error(`Say what the test "${name}" sends, in steps/overlays/tests.ts`);
  await world.does((client) => client.request("chat.testLines", {}));
});
const panel = async (world: World) => {
  await world.time.settle();
  return (await (await world.client()).request("chat.getLog", {})).entries;
};
Then("the Chat panel has {int} test lines", async (world: World, count: number) => {
  const all = await panel(world);
  expect(all.filter(({ test }) => test)).toHaveLength(count);
});

/** What viewers saw of each alert while these played: by its id. */
interface Card {
  test: string;
  animation: string;
  line: string;
}
const cards = new WeakMap<World, Map<string, Card>>();
const cardsSeen = (world: World): Card[] => [...(cards.get(world)?.values() ?? [])];
const keepsLooking = (world: World): void => {
  const seen = new Map<string, Card>();
  cards.set(world, seen);
  const look = setInterval(() => {
    for (const { play, now } of world.overlay.shows())
      if (play?.lane === "alerts" && now) seen.set(play.id, { test: play.card?.alert ?? "", animation: play.animation, line: now.texts.main ?? "" });
  }, 500);
  world.after(() => clearInterval(look));
};
Then("viewers saw {int} different cards", (world: World, count: number) => {
  const all = cardsSeen(world);
  expect(new Set(all.map(({ animation }) => animation)).size, JSON.stringify(all)).toBe(count);
  expect(new Set(all.map(({ line }) => line)).size, JSON.stringify(all)).toBe(count);
});
Then("the card of the {word} test says {string} and how many subs", (world: World, test: string, words: string) => {
  const it = cardsSeen(world).find((one) => one.test === test);
  expect(it?.line).toMatch(new RegExp(`^${words} [1-9]\\d* subs$`));
});

// ------------------------------------------------------------ the cards of a theme (@real-overlay)

const oneOf = async (world: World, selector: string, style: readonly string[]) => {
  const [it] = await world.realOverlay.looksLike(selector, style);
  if (!it) throw new Error(`The card has no "${selector}" that can be seen`);
  return it;
};
aPart(
  "Card",
  async (_seen, world) => {
    const { style } = await oneOf(world, ".card .trim", ["border-top-style", "border-top-width", "animation-name"]);
    return style["border-top-style"] === "dotted" && parseFloat(style["border-top-width"]!) > 5 && style["animation-name"] === "bulbs"
      ? "bulbs round it"
      : `something else round it: ${JSON.stringify(style)}`;
  },
  "play",
);
/** The font its name is in, once that font is there. */
const fontOf = async (world: World) => {
  const { style, fonts } = await oneOf(world, ".card .name", ["font-family", "text-transform"]);
  const [first = ""] = style["font-family"]!.split(",").map((one) => one.trim().replaceAll('"', ""));
  // ShowSteward's own are "ss-builtin-bungee" on the page.
  const name = first.replace(/^ss-builtin-(.)/, (_all, letter: string) => letter.toUpperCase());
  return { font: fonts.includes(first) ? name : `${name}, which isn't there`, isCapitals: style["text-transform"] === "uppercase" };
};
aPart("Font", async (_seen, world) => (await fontOf(world)).font, "play");
aPart("Name", async (_seen, world) => ((await fontOf(world)).isCapitals ? "chunky capitals" : "as it is written"), "play");

// ------------------------------------------------------------ what Overlay layouts' Test sends

interface TestOf {
  id: string;
  sample?: { user?: string; months?: number; amount?: number; viewers?: number; currency?: string };
}
const TESTED = {
  follow: () => "",
  resub: ({ months }) => `${months} months`,
  gift: ({ amount }) => `${amount} subs`,
  cheer: ({ amount }) => `${amount} bits`,
  raid: ({ viewers }) => `${viewers} viewers`,
  donation: ({ amount, currency }) => `${currency === "GBP" ? "£" : currency}${amount}`,
} satisfies Record<string, (sample: NonNullable<TestOf["sample"]>) => string>;
for (const [kind, words] of Object.entries(TESTED))
  canBeAsked<TestOf>(`Test the ${kind} alert`, "alerts.test", {
    is: ({ id }) => id === STARTER_ALERT_IDS[kind as keyof typeof TESTED],
    with: ({ sample = {} }) => ({ From: sample.user, With: words(sample) }),
  });
canBeAsked<{ lines: { name: string }[] }>("Show chat lines quickly", "overlayPreview.sendChat", {
  with: ({ lines }) => ({ From: `${lines[0]?.name} first`, With: `${lines.length} lines` }),
});
canBeAsked<{ variables?: { user?: string }; tag?: { name: string; what: string } }>("Play an animation", "animations.test", {
  // The tag names who it is for as well.
  with: ({ variables, tag }) => ({ From: variables?.user === tag?.name ? tag?.name : undefined, With: `a name tag with ${tag?.what}` }),
});

// ------------------------------------------------------------ how wide a card is, on the real page (@real-overlay)

const widths = new WeakMap<World, Map<string, number>>();
/** One after another, each measured while it is there. */
When("follow alerts play for {string} and {string}", async (world: World, one: string, other: string) => {
  const its = new Map<string, number>();
  for (const name of [one, other]) {
    // The one before has been measured.
    if (its.size > 0) await (await world.client()).request("queues.skip", { lane: "alerts" });
    await allPlayed(world);
    const who = personCalled(name);
    await world.happens("channel.follow", {
      user_id: who.id,
      user_login: who.login,
      user_name: who.name,
      followed_at: new Date(world.time.now()).toISOString(),
    });
    await alertOnStream(world);
    const said = (await world.realOverlay.words("Alerts")).find(({ words }) => words.toLowerCase() === name.toLowerCase());
    if (!said?.card) throw new Error(`Viewers see no card with "${name}"`);
    its.set(name, said.card.right - said.card.left);
  }
  widths.set(world, its);
});
Then("the card for {string} is wider than the card for {string}", (world: World, one: string, other: string) => {
  const [wide = 0, narrow = 0] = [one, other].map((name) => widths.get(world)?.get(name));
  expect(wide, `${one}'s card, beside ${other}'s`).toBeGreaterThan(narrow);
});
Given("I have no gift alerts", (world: World) => world.puts((client) => client.request("alerts.remove", { id: STARTER_ALERT_IDS.gift })));
