/** A giveaway's draw and a spin of the wheel, as HTML of the streamer's own is told of them. */
import { expect } from "vitest";
import { GIVEAWAY_DRAW_MS, WHEEL_TIMES, type GiveawayNow, type LookState } from "../../../../packages/protocol/src/index.js";
import { button } from "../../run/by-name.js";
import { personCalled, type Person } from "../../run/people.js";
import { beforeWhen, Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { haveGiveaway } from "../shared/giveaways.js";
import { wheelCalled } from "../shared/wheels.js";

const onPanel = async (world: World): Promise<GiveawayNow> => {
  const { now } = await (await world.client()).request("giveaways.get", {});
  if (!now) throw new Error("No giveaway runs");
  return now;
};

/** Who came in, by the story. Rookwood and Kettle_Kat are among them. */
const inIt = new WeakMap<World, string[]>();
Given("{int} people are in the giveaway {string}", async (world: World, count: number, name: string) => {
  const { id } = await haveGiveaway(world, name);
  await world.overlay.isThereForIt();
  await world.overlay.hasWidget("giveaway-card");
  await world.overlay.hasWidget("wheel");
  await world.puts((client) => client.request("giveaways.run", { id }));
  const people = ["Kettle_Kat", "Rookwood", ...Array.from({ length: count - 2 }, (_, i) => `viewer_${i + 1}`)];
  for (const who of people) await world.says(personCalled(who), "!join");
  expect((await onPanel(world)).count).toBe(count);
  inIt.set(world, people);
});
Given("the next draw is won by {who}", (world: World, who: Person) => world.chance.picks("the draw", [who.name]));

/** The look of the draw is picked as it is drawn, beside "Draw a winner". */
const looks = new WeakMap<World, "card" | "wheel">();
button("Names on the wheel", async (world) => {
  const { wheelNo } = await onPanel(world);
  expect(wheelNo, "why the names can't be on the wheel").toBeNull();
  looks.set(world, "wheel");
});
/** The draw as it began: another one would have another start. */
const begun = new WeakMap<World, { run: string; until: number | null; at: number }>();
When("the draw starts", async (world: World) => {
  await world.does((client) => client.request("giveaways.draw", { look: looks.get(world) ?? null }));
  const { run, phase, drawingUntil } = await onPanel(world);
  expect(phase, world.answered.join(" ")).toBe("drawing");
  begun.set(world, { run, until: drawingUntil, at: world.time.now() });
});
When("the draw stops", async (world: World) => {
  const { until, at } = begun.get(world)!;
  await world.time.advance((until ?? at + WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs) - world.time.now());
  expect((await onPanel(world)).phase).toBe("winner");
});

// ------------------------------------------------------------ a spin

/** When the last spin began. */
const spun = new WeakMap<World, number>();
When("the wheel {string} is spun, to land on {string}", async (world: World, name: string, choice: string) => {
  const { wheel } = await wheelCalled(world, name);
  world.chance.picks(name, [choice]);
  await world.does((client) => client.request("wheels.spin", { id: wheel.id, from: "dashboard" }));
  spun.set(world, world.time.now());
});
When("the wheel stops", (world: World) => world.time.advance(spun.get(world)! + WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs + 200 - world.time.now()));

// ------------------------------------------------------------ what my HTML isn't told

const inWords = (states: readonly LookState[]): string => JSON.stringify(states);
/** What would give it away, in what HTML of that kind was told while it was still a secret. */
const SECRETS: Readonly<Record<string, (world: World, told: readonly LookState[]) => unknown[]>> = {
  "who won": (world, told) => {
    const winner = "Rookwood";
    expect(inIt.get(world)).toContain(winner);
    return told.flatMap(({ classes, texts, lists, vars }) => {
      // The names go by one after another, the winner's as any other: only where it says more than that is it given away.
      const { name: _name, before: _before, after: _after, ...others } = texts;
      const says = JSON.stringify([others, lists, vars]).includes(winner);
      return says || classes.some((one) => /^(?:won|landed|winner|accepted)$/.test(one)) ? [{ classes, texts }] : [];
    });
  },
  "the names still to go by": (world, told) =>
    told.flatMap((state) => {
      const names = inIt.get(world)!.filter((name) => inWords([state]).includes(`"${name}"`));
      // The one there now, the one before it and the one coming in.
      return names.length > 3 ? [names] : [];
    }),
  "any name": (world, told) => inIt.get(world)!.filter((name) => inWords(told).includes(name)),
  "what it lands on": (_world, told) =>
    told.flatMap(({ classes, texts, lists }) =>
      texts.result || classes.includes("landed") || Object.values(lists).some((items) => items.some((item) => item.classes.includes("won")))
        ? [{ classes, texts }]
        : [],
    ),
};
const KINDS: Readonly<Record<string, string>> = { "Giveaway card": "giveaway-card", Wheel: "wheel" };
Then("my HTML for {string} isn't told {string}", async (world: World, name: string, what: string) => {
  const secret = SECRETS[what];
  const kind = KINDS[name];
  if (!secret || !kind) throw new Error(`Say how "${name}" could be told "${what}", in steps/looks/draws.ts`);
  // Until just before it is over: a second look at the same draw goes no further.
  const until = world.overlay.acted + GIVEAWAY_DRAW_MS - 300;
  if (world.time.now() < until) await world.time.advance(until - world.time.now());
  // What it says of entries still open is no part of the draw.
  const told = world.overlay
    .onAir()
    .flatMap((page) => page.toldSince(kind, world.overlay.acted))
    .filter(({ classes }) => !classes.includes("open") && !classes.includes("closed"));
  expect(told.length, `how often my HTML for "${name}" was told something`).toBeGreaterThan(0);
  expect(secret(world, told)).toEqual([]);
});

// ------------------------------------------------------------ the built-in one takes over

/** How many cards viewers saw, twenty times a second. */
const cards = new WeakMap<World, number[]>();
beforeWhen(/^viewers never see two giveaway cards, or none$/, async (world) => {
  await world.time.settle();
  const seen: number[] = [];
  const look = setInterval(() => seen.push(world.overlay.called("Giveaway card").filter(({ words }) => words !== "").length), 50);
  world.after(() => clearInterval(look));
  cards.set(world, seen);
});
Then("viewers never see two giveaway cards, or none", async (world: World) => {
  await world.time.advance(1_000);
  const seen = cards.get(world)!;
  expect(seen.length).toBeGreaterThan(10);
  expect([...new Set(seen)]).toEqual([1]);
});
Then("the same draw carries on from where it was", async (world: World) => {
  const { run, until } = begun.get(world)!;
  const now = await onPanel(world);
  expect({ run: now.run, phase: now.phase, until: now.drawingUntil }).toEqual({ run, phase: "drawing", until });
  const name = (): string | undefined => world.overlay.called("Giveaway card")[0]?.now?.texts.name;
  expect(inIt.get(world)).toContain(name());
  await world.time.advance(until! - world.time.now());
  const { winners } = await onPanel(world);
  expect(winners.map(({ user }) => user.name)).toHaveLength(1);
  await world.time.sees(() => expect(name()).toBe(winners[0]!.user.name));
});
