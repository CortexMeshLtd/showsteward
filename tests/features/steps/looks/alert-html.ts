/** What each alert was drawn with, from its first moment to its last. */
import { expect } from "vitest";
import { builtInAnimation, lookPlaceKey, OVERLAY_THEMES, type LookPlace } from "../../../../packages/protocol/src/index.js";
import { button } from "../../run/by-name.js";
import type { OnShow } from "../../run/overlay-page.js";
import { placeCalled } from "../../run/own-html.js";
import { Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertCalled, alertNow, alertsIn, inWords } from "../shared/alerts.js";
import { alertOnStream } from "../shared/on-stream.js";
import { playAnimations } from "./alerts-played.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";

const MOMENT_MS = 100;
/** One look at an alert while it was on stream: whose HTML drew it, and what it said. */
export interface Sight {
  at: number;
  look: string | null;
  words: string;
  /** How many effects it had round it, and what was heard. */
  effects: number;
  sounds: readonly string[];
  time: OnShow["time"];
}
/** By its id. Each look at the stream adds to it, so one that is over is still known. */
const sights = new WeakMap<World, Map<string, Sight[]>>();
function looks(world: World): Map<string, Sight[]> {
  const all = sights.get(world) ?? new Map<string, Sight[]>();
  sights.set(world, all);
  for (const { play, drawnWith, words, effects = 0, time } of world.overlay.shows()) {
    if (play?.lane !== "alerts") continue;
    const its = all.get(play.id) ?? [];
    all.set(play.id, its);
    const at = world.time.now();
    if (its.at(-1)?.at !== at) its.push({ at, look: drawnWith?.look ?? null, words, effects, time, sounds: world.overlay.sounds().map(({ asset }) => asset) });
  }
  return all;
}
/** "mine for Cheer", by whose place it is; "Neon's" or "the built-in". */
async function cardsBy(world: World): Promise<(look: string | null, animation: string) => string> {
  const { looks: all } = await (await world.client()).request("widgetLooks.list", {});
  return (look, animation) => {
    if (look === null) return `${OVERLAY_THEMES.find(({ id }) => id === builtInAnimation(animation)?.set)?.name ?? animation}'s`;
    const it = all.find(({ id }) => id === look);
    return `mine for ${it?.name ?? look}`;
  };
}
/** What it is called where the sentence says "mine for …": by its place, as that is how it is told from the others. */
async function named(world: World, html: string): Promise<LookPlace | null> {
  const [, name] = /^mine for (.*)$/.exec(html) ?? [];
  return name === undefined ? null : placeCalled(world, name);
}
/** Other columns of the table below, for the files about them: `looks` at each moment, and what it `is` once the alert is over. */
interface More {
  heads: readonly string[];
  looks(world: World): Promise<void>;
  is(world: World, head: string, play: { id: string; alert: string; animation: string; seen: readonly Sight[]; wanted: string }): Promise<string>;
}
const more: More[] = [];
export const alsoOfPlays = (it: More): void => void more.push(it);
Then("the alerts play with:", async (world: World, { rows }: Under) => {
  if (rows.every((row) => "animation" in row)) return playAnimations(world, rows);
  // To the end of the last: an alert may change what draws it on its way.
  const asked = more.filter(({ heads }) => rows.some((row) => heads.some((head) => head in row)));
  await world.time.sees(
    async () => {
      const seen = looks(world);
      for (const one of asked) await one.looks(world);
      const since = alertsIn(world);
      expect(since.length).toBeGreaterThanOrEqual(rows.length);
      const last = since[rows.length - 1]!;
      expect(seen.has(last.id), "the last of them has been on stream").toBe(true);
      expect(
        world.overlay.shows().some(({ play }) => play?.id === last.id),
        "the last of them is still playing",
      ).toBe(false);
    },
    MOMENT_MS,
    rows.length * 30_000,
  );
  const client = await world.client();
  const { looks: all } = await client.request("widgetLooks.list", {});
  const by = await cardsBy(world);
  const plays = alertsIn(world).slice(0, rows.length);
  const is: Record<string, string>[] = [];
  for (const [i, row] of rows.entries()) {
    const play = plays[i]!;
    // Its first moment is the built-in one's: the card changes over as it begins.
    const seen = looks(world).get(play.id) ?? [];
    const cards = [...new Set(seen.map(({ look }) => look))];
    const place = await named(world, row.HTML ?? "");
    const own = place && all.find(({ home, id }) => cards.includes(id) && lookPlaceKey(home.place) === lookPlaceKey(place));
    const what: Record<string, string> = {
      who: play.card?.values.user ?? play.variables.user ?? "",
      alert: inWords(play.card?.alert),
      HTML:
        own && cards.length === 1
          ? row.HTML!
          : row.HTML === "the built-in" && cards.length === 1 && cards[0] === null
            ? row.HTML
            : cards.map((look) => by(look, play.animation)).join(", then "),
      words: seen.some(({ words }) => words.includes(row.words ?? "")) ? (row.words ?? "") : (seen.at(-1)?.words ?? ""),
    };
    for (const one of asked)
      for (const head of one.heads)
        if (head in row)
          what[head] = await one.is(world, head, { id: play.id, alert: inWords(play.card?.alert), animation: play.animation, seen, wanted: row[head]! });
    for (const head of Object.keys(row)) if (!(head in what)) throw new Error(`Say what "${head}" of an alert is, in steps/looks/alert-html.ts`);
    is.push(Object.fromEntries(Object.keys(row).map((head) => [head, head === "alert" ? inWords(alertCalled(row.alert!)) && what.alert! : what[head]!])));
  }
  expect(is).toEqual(rows.map((row) => ({ ...row, ...(row.alert ? { alert: inWords(alertCalled(row.alert)) } : {}) })));
});

/** From its first moment to its last: whose card there was, and for how long. */
const spans = new WeakMap<World, { ms: number; own: number; sounds: number }>();
async function seenWith(world: World, times: number, rows: readonly Record<string, string>[]): Promise<void> {
  const heard = new Set<string>();
  const at: { card: string; at: number }[] = [];
  let over = false;
  const play = (): ReturnType<typeof alertsIn>[number] => {
    const [it] = alertsIn(world);
    if (!it) throw new Error("No alert has played");
    return it;
  };
  await world.time.sees(
    () => {
      looks(world);
      const { id, from } = play();
      const on = world.overlay.shows().filter((one) => one.play?.id === id);
      for (const { asset, at: where } of world.overlay.sounds()) heard.add(`${asset} ${Math.round((world.time.now() - where * 1_000) / 500)}`);
      if (on.length > 1) throw new Error("There are two of it at once");
      const [one] = on;
      if (one) at.push({ card: one.drawnWith?.look ? "mine" : one.covered ? "neither" : "built-in", at: world.time.now() - from });
      over ||= at.length > 0 && !one;
      expect(over, "the alert is over").toBe(true);
    },
    MOMENT_MS,
    60_000,
  );
  expect(alertsIn(world)).toHaveLength(times);
  const all = at.length;
  const say = (card: string): string => {
    const its = at.filter((one) => one.card === card);
    if (its.length === 0) return "none";
    if (its.length === all) return "all of them";
    const [first, last] = [its[0]!.at, its.at(-1)!.at];
    if (its.at(-1) === at.at(-1) && at.slice(-its.length).every((one) => one.card === card)) return "the rest";
    return first <= 1_000 && at.slice(0, its.length).every((one) => one.card === card)
      ? `the first ${Math.round(last / 1_000)}`
      : `${first} to ${last} ms, on and off`;
  };
  expect(rows.map(({ card = "" }) => ({ card, seconds: say(card) }))).toEqual(rows);
  spans.set(world, { ms: at.at(-1)!.at, own: play().durationMs ?? builtInAnimation(play().animation)!.durationMs, sounds: heard.size });
}
Then("viewers see the whole alert {int} time(s), with:", (world: World, times: number, { rows }: Under) => seenWith(world, times, rows));
for (const [words, whose] of [
  ["viewers see the built-in card for the whole alert", "built-in"],
  ["viewers see my card for the whole alert", "mine"],
] as const)
  Then(words, (world: World) =>
    seenWith(
      world,
      1,
      ["mine", "built-in"].map((card) => ({ card, seconds: card === whose ? "all of them" : "none" })),
    ),
  );

/** A test of each, as "Test" on its page does. */
When("one alert of every kind plays", async (world: World) => {
  for (const id of Object.values(STARTER_ALERT_IDS)) await world.does((client) => client.request("alerts.test", { id }));
});
Then("viewers see the built-in card for the whole of each one", async (world: World) => {
  const all = Object.keys(STARTER_ALERT_IDS).length;
  await world.time.sees(
    () => {
      const seen = looks(world);
      expect(seen.size, "how many have played").toBe(all);
      expect(
        world.overlay.shows().some(({ play }) => play?.lane === "alerts"),
        "one is still playing",
      ).toBe(false);
    },
    MOMENT_MS,
    all * 30_000,
  );
  const kinds = new Map(alertsIn(world).map(({ id, card }) => [id, inWords(card?.alert)]));
  const mine = [...looks(world)].flatMap(([id, seen]) => (seen.some(({ look }) => look !== null) ? [kinds.get(id) ?? id] : []));
  expect(mine, "those that had my card, with nothing on it").toEqual([]);
});
const span = (world: World): { ms: number; own: number; sounds: number } => {
  const it = spans.get(world);
  if (!it) throw new Error('Say "viewers see the whole alert 1 time, with:" before this');
  return it;
};
Then("the alert is as long as it always is", (world: World) => {
  const { ms, own } = span(world);
  expect(Math.abs(ms - own), `it was there for ${ms} ms, and is ${own} ms long`).toBeLessThanOrEqual(500);
});
Then("its sound plays {int} time(s)", (world: World, times: number) => expect(span(world).sounds).toBe(times));

/** The pieces of the alert's own effect: they are its animation's, on the stage behind the card, and no part of the card. */
Then("on stream, sparks fly round my card", async (world: World) => {
  const drawing = async (): Promise<(string | undefined)[]> => (await world.realOverlay.looksLike("canvas")).map((one) => one.drawing);
  await alertOnStream(world);
  await world.time.advance(1_000);
  expect((await alertOnStream(world)).drawnWith?.look, "whose card it is").toBeTruthy();
  const before = await drawing();
  await world.time.advance(200);
  expect(before.length, "where they are drawn").toBeGreaterThan(0);
  // With nothing on it, one looks like the next.
  expect(await drawing(), "they move").not.toEqual(before);
});

When("I move {string} below {string}", async (world: World, size: string, below: string) => {
  const { variations } = await alertNow(world, "cheer");
  const words = ({ min, max }: { min: number; max: number | null }): string =>
    max === null ? `${min.toLocaleString("en-GB")} or more` : `${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}`;
  const it = variations.find((one) => words(one) === size);
  if (!it || !variations.some((one) => words(one) === below)) throw new Error(`The sizes are: ${variations.map(words).join(" · ")}`);
  const order = variations.filter((one) => one !== it).flatMap((one) => (words(one) === below ? [one, it] : [one]));
  await world.does((client) => client.request("alerts.save", { alert: { id: STARTER_ALERT_IDS.cheer, variations: order } }));
});
button("Skip", async (world) => (await world.client()).request("queues.skip", { lane: "alerts" }));
