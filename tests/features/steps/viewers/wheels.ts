/** A wheel spinning, and what I do with mine. What is on one is in steps/shared/wheels.ts. */
import { expect } from "vitest";
import { WHEEL_TIMES } from "../../../../packages/protocol/src/index.js";
import { button, press } from "../../run/by-name.js";
import type { OnShow } from "../../run/overlay-page.js";
import { personCalled, type Person } from "../../run/people.js";
import { aPart } from "../../run/seeing.js";
import { changed, reads } from "../../run/fields.js";
import { at, beforeWhen, Given, Then, When, word, type Under } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";
import { haveReward, rewardCalled } from "../shared/rewards.js";
import { redeems } from "../shared/stream.js";
import { WHEEL, haveWheel, wheelCalled } from "../shared/wheels.js";

// ------------------------------------------------------------ how often it has spun

interface Landing {
  at: number;
  wheel: string;
  result: string;
}
/** How many of them the scenario has told of already. */
const spokenOf = new WeakMap<World, number>();
/** What came up in more spins than Activity has room for. */
const many = new WeakMap<World, Map<string, number>>();
const countsLandings = (client: Client, results: Map<string, number>): (() => void) => {
  const seen = new Set<string>();
  return client.subscribe("activity.log", (change) => {
    for (const { id, words } of change.entries) {
      const [, result] = /^.+? spun .+?: (.+?)( · .*)?$/.exec(words.map(({ text }) => text).join("")) ?? [];
      if (!result || seen.has(id)) continue;
      seen.add(id);
      results.set(result, (results.get(result) ?? 0) + 1);
    }
  });
};
const renames = new WeakMap<World, { at: number; from: string; to: string }[]>();
/** Every spin that has landed, the oldest first, by what its wheel is called now: Activity has a line for each. */
async function landings(world: World): Promise<Landing[]> {
  await world.time.settle();
  const { entries } = await (await world.client()).request("activity.get", {});
  // The newest is first there, and two can have the same time.
  return [...entries]
    .reverse()
    .flatMap(({ at, words }) => {
      const [, wheel, result] = /^.+? spun (.+?): (.+?)( · .*)?$/.exec(words.map(({ text }) => text).join("")) ?? [];
      return wheel && result ? [{ at, wheel, result }] : [];
    })
    .map((one) => ({ ...one, wheel: (renames.get(world) ?? []).reduce((name, { at, from, to }) => (one.at <= at && name === from ? to : name), one.wheel) }))
    .sort((a, b) => a.at - b.at);
}
const spinsOf = async (world: World, name: string): Promise<Landing[]> => (await landings(world)).filter(({ wheel }) => wheel === name);
/** Coming in, spinning, showing where it stopped, and going out: the next one waits for all of it. */
const A_SPIN = Object.values(WHEEL_TIMES).reduce((sum, ms) => sum + ms, 0);
Then("the wheel {string} spins {int} time(s)", async (world: World, name: string, times: number) => {
  // All that are on their way, and as long again as one takes, for one too many.
  const spinning = async (): Promise<boolean> => {
    const { spinning: now, waiting } = await (await world.client()).request("wheels.get", {});
    return now !== null || waiting.length > 0;
  };
  for (let i = 0; i <= times && (await spinning()); i++) await world.time.advance(A_SPIN);
  await world.time.advance(A_SPIN);
  expect(await spinsOf(world, name)).toHaveLength(times);
  spokenOf.set(world, times);
});
When("the wheel {string} spins {int} times", async (world: World, name: string, times: number) => {
  const { wheel } = await wheelCalled(world, name);
  const client = await world.client();
  const results = new Map<string, number>();
  const stop = countsLandings(client, results);
  for (let i = 0; i < times; i++) {
    await client.request("wheels.spin", { id: wheel.id, from: "dashboard" });
    await world.time.settle();
  }
  stop();
  many.set(world, results);
});
/** How much more often is counted over thousands, in giveaways/draw.unit.test.ts. */
Then("{string} comes up more often than {string}", (world: World, one: string, other: string) => {
  const results = many.get(world)!;
  expect(results.get(other)).toBeGreaterThan(0);
  expect(results.get(one)).toBeGreaterThan(results.get(other)!);
});
Then("the wheel {string} doesn't spin", async (world: World, name: string) => {
  await world.time.advance(A_SPIN);
  expect(await spinsOf(world, name)).toEqual([]);
});
/** What the one I tried on its page stops at. */
const tried = new WeakMap<World, string>();
/** The next one to land after those spoken of: with no wheel on stream that is at once. */
for (const Does of [When, Then])
  Does("the wheel {string} lands on {string}", async (world: World, name: string, choice: string) => {
    const only = tried.get(world);
    if (only !== undefined) {
      // On its page, where it is only drawn.
      await world.time.advance(A_SPIN);
      world.answered = [only];
      return expect(only).toBe(choice);
    }
    const before = spokenOf.get(world) ?? 0;
    await world.time.sees(async () => expect((await spinsOf(world, name)).length, `how often ${name} has landed`).toBeGreaterThan(before), 250, 60_000);
    expect((await spinsOf(world, name))[before]!.result).toBe(choice);
    spokenOf.set(world, before + 1);
  });

// ------------------------------------------------------------ on stream

const WHEEL_KIND = "wheel";
/** Who spun it, or the wheel's own name when that is me. */
aPart("Who", ({ now }) => now?.texts.label?.replace(/ spun$/, ""), WHEEL_KIND);
for (const what of ["Result", "Landed on"]) aPart(what, ({ now }) => now?.texts.result, WHEEL_KIND);
aPart("Marked", ({ now }) => now?.texts.test, WHEEL_KIND);
aPart(
  "Slices",
  ({ now }) => {
    const names = (now?.lists?.slice ?? []).map(({ texts }) => texts.choice);
    return `${names.length}${new Set(names).size === names.length ? ", one for each name" : ""}`;
  },
  WHEEL_KIND,
);

/** One wheel on show, from when to when, on one of the pages that have it. */
interface Shown {
  run: number;
  who: string;
  result: string;
  mark: string;
  from: number;
  to: number;
}
const LOOK_MS = 250;
/** Every wheel each of these pages shows from now on. */
function watches(world: World, pages: () => { shows(): OnShow[] }[]): Shown[][] {
  const seen: Shown[][] = [];
  const look = (): void =>
    pages().forEach((page, i) => {
      const { now } = page.shows().find(({ type }) => type === WHEEL_KIND) ?? {};
      if (!now?.texts.label) return;
      const all = (seen[i] ??= []);
      const { label: who = "", result = "", test: mark = "" } = now.texts;
      const at = world.time.now();
      const run = now.start?.run ?? 0;
      if (all.at(-1)?.run !== run) all.push({ run, who, result, mark, from: at, to: at });
      Object.assign(all.at(-1)!, { result, to: at });
    });
  const looking = setInterval(look, LOOK_MS);
  world.after(() => clearInterval(looking));
  return seen;
}
const watched = new WeakMap<World, Shown[][]>();
const redeemed = new WeakMap<World, Person[]>();
const manyRedeem = async (world: World, count: number, title: string): Promise<void> => {
  const people = Array.from({ length: count }, (_, i) => personCalled(`viewer_${i + 1}`));
  redeemed.set(world, people);
  for (const who of people) await redeems(world, who, title);
};
When("{int} people redeem {string}", async (world: World, count: number, title: string) => {
  watched.set(
    world,
    watches(world, () => world.overlay.onAir()),
  );
  await manyRedeem(world, count, title);
});
Then("each of them is named on stream once", (world: World) => {
  const [seen = []] = watched.get(world)!;
  const names = redeemed.get(world)!.map(({ name }) => `${name} spun`);
  // Whoever was before them may be there still.
  expect(seen.map(({ who }) => who).filter((who, i) => i > 0 || names.includes(who))).toEqual(names);
});
/** By the time I am told how a test went, its wheel has gone. */
beforeWhen(/^a wheel marked "(.*)" has shown on stream$/, (world) => {
  if (!watched.has(world))
    watched.set(
      world,
      watches(world, () => world.overlay.onAir()),
    );
  return Promise.resolve();
});
Then("a wheel marked {string} has shown on stream", (world: World, mark: string) => {
  expect((watched.get(world)![0] ?? []).map((one) => one.mark)).toEqual([mark]);
});
Given("my overlay is open in two places", async (world: World) => {
  const other = await world.overlay.copy();
  watched.set(
    world,
    watches(world, () => [...world.overlay.onAir(), other]),
  );
});
Then("both copies land on the same choice", (world: World) => {
  const [one = [], other = []] = watched.get(world)!.map((seen) => seen.map(({ result }) => result));
  expect(one.at(-1)).toMatch(/\S/);
  expect(other).toEqual(one);
});
/** A new one takes the place of what is on show at once, so each has to have had all of its time. */
Then("two wheels are never on stream at once", (world: World) => {
  for (const seen of watched.get(world)!) for (const { from, to } of seen) expect(to - from).toBeGreaterThan(A_SPIN - WHEEL_TIMES.outMs - 4 * LOOK_MS);
});

/** How it is drawn, a quarter of a second apart. */
const TURNS_MS = 250;
async function turns(world: World, drawn: () => Promise<string>): Promise<boolean> {
  await world.time.settle();
  const before = await drawn();
  await world.time.advance(TURNS_MS);
  return (await drawn()) !== before;
}
/** Where the words on its slices are: they go round with it, whatever else moves on the overlay. */
const onStream = (world: World) => async (): Promise<string> =>
  JSON.stringify((await world.realOverlay.wordsNow("Wheel")).map(({ words, whole }) => [words, whole]));
/** Its choices are on its slices all the time: the result is what is said besides. */
const saysOnIt = async (world: World): Promise<string[]> => (await world.realOverlay.words("Wheel")).map(({ words }) => words);
const whileTurning = new WeakMap<World, string[]>();
Then("on stream, the wheel is turning, and doesn't say yet what it lands on", async (world: World) => {
  expect(await turns(world, onStream(world)), "whether it turns").toBe(true);
  const said = await saysOnIt(world);
  const choices = (await spinning(world)).map(({ label }) => label);
  expect(said.filter((words, i) => choices.includes(words) && said.indexOf(words) !== i)).toEqual([]);
  whileTurning.set(world, said);
});
const spinning = async (world: World) => (await (await world.client()).request("wheels.get", {})).wheels[0]!.wheel.choices;
Then("on stream, the wheel stands still and says {string}", async (world: World, result: string) => {
  const said = await saysOnIt(world);
  expect(await turns(world, onStream(world)), "whether it turns").toBe(false);
  for (const words of whileTurning.get(world) ?? []) if (said.includes(words)) said.splice(said.indexOf(words), 1);
  expect(said).toContain(result);
});
const Page = at("screen");
Page.Then("the wheel on its page {is} turning", async (world: World, is: boolean) => {
  const { page } = world.windows.front();
  expect(await turns(world, async () => (await page.locator(".whl-disc").getAttribute("style")) ?? "")).toBe(is);
});

// ------------------------------------------------------------ for channel points

const isSpunBy = async (world: World, name: string, title: string): Promise<void> => {
  const { wheel, rev } = await wheelCalled(world, name);
  const { id, cost } = await rewardCalled(world, title);
  await world.puts((client) => client.request("wheels.save", { rev, wheel: { ...wheel, reward: { on: true, id, title, cost } } }));
};
/** The points can go back only while it isn't done. */
const MUST_APPROVE = { what: "When redeemed", is: "I'll approve each one" };
Given("the channel reward {string} spins the wheel {string} for {int} points", async (world: World, title: string, name: string, points: number) => {
  await haveWheel(world, name);
  await haveReward(world, title, [{ what: "Cost", is: String(points) }, MUST_APPROVE]);
  await isSpunBy(world, name, title);
});
/** Another of the same name and cost in its place, made this way. */
const MADE: Record<string, { what: string; is: string } | null> = {
  "in ShowSteward": null,
  "on Twitch's own page": { what: "Made on", is: "Twitch" },
  "to be done at once": { what: "When redeemed", is: "Mark as done automatically" },
};
Given("{string} was made {string}", async (world: World, title: string, how: string) => {
  const made = MADE[how];
  if (made === undefined) throw new Error(`No reward was made "${how}"`);
  if (made === null) return;
  const { id, cost } = await rewardCalled(world, title);
  const { wheels } = await (await world.client()).request("wheels.get", {});
  const { wheel } = wheels.find((one) => one.wheel.reward.id === id)!;
  await world.puts((client) => client.request("rewards.remove", { id }));
  await haveReward(world, title, [{ what: "Cost", is: String(cost) }, MUST_APPROVE, made]);
  await isSpunBy(world, wheel.name, title);
});
Given("every choice on {string} is off", async (world: World, name: string) => {
  const { wheel, rev } = await wheelCalled(world, name);
  await world.puts((client) => client.request("wheels.save", { rev, wheel: { ...wheel, choices: wheel.choices.map((one) => ({ ...one, off: true })) } }));
});
Given("{int} paid spins of {string} are waiting", async (world: World, count: number, name: string) => {
  const { wheel } = await wheelCalled(world, name);
  await world.puts((client) => client.request("queues.hold", { lane: "alerts" }));
  await manyRedeem(world, count, wheel.reward.title);
  const { waiting } = await (await world.client()).request("wheels.get", {});
  expect(waiting).toHaveLength(count);
});
/** The account it was signed in with when it crashed is gone from Twitch by then, and I sign in with this one. */
When("I start ShowSteward signed in to Twitch as {string}", async (world: World, name: string) => {
  world.twitch.revokeUser(world.onTwitch.me.id);
  await world.onTwitch.isSignedOut();
  await world.startShowSteward();
  await world.onTwitch.signIn(name);
});
Then("Activity has these, in any order:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { entries } = await (await world.client()).request("activity.get", {});
  expect(entries.map(({ words }) => words.map(({ text }) => text).join(""))).toEqual(expect.arrayContaining(rows.map(({ line }) => line)));
});

// ------------------------------------------------------------ what I do with it

When("I try a spin of {string}", async (world: World, name: string) => {
  const { wheel } = await wheelCalled(world, name);
  const on = wheel.choices.filter(({ off }) => !off);
  const { landed } = await (await world.client()).request("wheels.try", { shares: on.map(({ shares }) => shares) });
  tried.set(world, on[landed]!.label);
});

for (const name of ["Forfeits", "Dares", "Next game"])
  button(`Spin ${name}`, async (world) => {
    const { wheel } = await wheelCalled(world, name);
    return (await world.client()).request("wheels.spin", { id: wheel.id, from: "dashboard" });
  });
When("I press {string} {int} times", async (world: World, name: string, times: number) => {
  for (let i = 0; i < times; i++) await press(world, name);
});
button("Reset", async (world) => {
  const { wheels } = await (await world.client()).request("wheels.get", {});
  if (wheels.length !== 1) throw new Error(`"Reset" is in a wheel's own menu: say which, of ${wheels.length}`);
  return (await world.client()).request("wheels.reset", { id: wheels[0]!.wheel.id });
});
/** What the panic button held waits, once I have undone it. */
Given("alerts are waiting for me to choose after panic", async (world: World) => {
  const client = await world.client();
  await client.request("panic.press", { from: "dashboard" });
  await world.time.advance(5_000);
  const { id: user_id, login: user_login, name: user_name } = personCalled("SubSam");
  await world.happens("channel.follow", { user_id, user_login, user_name, followed_at: new Date(world.time.now()).toISOString() });
  await world.puts(() => client.request("panic.undo", { from: "dashboard" }));
  await world.time.advance(5_000);
  const { lanes } = await client.request("queues.getState", {});
  expect(lanes.find(({ id }) => id === "alerts")).toMatchObject({ held: true, running: [] });
});
Given("I have these wheels:", async (world: World, { rows }: Under) => {
  for (const { name = "", choices = "", ...parts } of rows) {
    // "48": that many, whatever they are.
    const many = /^\d+$/.test(choices) ? Array.from({ length: Number(choices) }, (_, i) => `Choice ${i + 1}`).join(", ") : choices;
    const its = [...(many ? [{ what: "Choices", is: many }] : []), ...Object.entries(parts).map(([what, is]) => ({ what, is }))];
    const more = Number(/^(\d+) more$/.exec(name)?.[1] ?? 0);
    if (more === 0) await haveWheel(world, name, its);
    for (let i = 1; i <= more; i++) await haveWheel(world, `Wheel ${i}`, its);
  }
});
When("I make the wheel {string}", (world: World, name: string) => haveWheel(world, name));
When("I change the wheel {string} to have:", async (world: World, name: string, { rows }: Under) => {
  const { wheel, rev } = await wheelCalled(world, name);
  await world.does((client) => client.request("wheels.save", { rev, wheel: changed(WHEEL, wheel, rows) }));
});
When("I rename the wheel {string} to {string}", async (world: World, name: string, to: string) => {
  const { wheel, rev } = await wheelCalled(world, name);
  await world.puts((client) => client.request("wheels.save", { rev, wheel: { ...wheel, name: to } }));
  renames.set(world, [...(renames.get(world) ?? []), { at: world.time.now(), from: name, to }]);
});
const switches = (on: boolean) => async (world: World, name: string) => {
  const { wheel } = await wheelCalled(world, name);
  await world.does((client) => client.request("wheels.setOn", { id: wheel.id, on }));
};
When("I turn on the wheel {string}", switches(true));
When("I turn off the wheel {string}", switches(false));
Given("the wheel {string} is off", switches(false));

Then("the wheel {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  reads(WHEEL, (await wheelCalled(world, name)).wheel, rows);
});
Then("my wheels are:", async (world: World, { rows }: Under) => {
  const { wheels } = await (await world.client()).request("wheels.get", {});
  expect(wheels.map(({ wheel }) => ({ name: wheel.name }))).toEqual(rows);
});
const before = new WeakMap<World, unknown>();
/** What a story does to it later, and in a sentence of its own. */
export const leavesWheel = (world: World, wheel: unknown): void => void before.set(world, wheel);
beforeWhen(/^the wheel "(.*)" is as I left it$/, async (world, name) => {
  // As I left it, whatever is done to it after.
  if (before.has(world)) return;
  if (!world.wasClosed) return leavesWheel(world, (await wheelCalled(world, name)).wheel);
  const { wheels } = await world.keeps<{ wheels: { name: string }[] }>("wheels");
  leavesWheel(
    world,
    wheels.find((wheel) => wheel.name === name),
  );
});
Then("the wheel {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  expect((await wheelCalled(world, name)).wheel).toEqual(before.get(world));
});

// ------------------------------------------------------------ what spins it, or has its word

/** "!dare" is theirs already. */
const ANSWERS: Record<string, (world: World, name: string, to: string) => Promise<unknown>> = {
  wheel: (world, name, to) => haveWheel(world, name, [{ what: "A command", is: to }]),
  counter: async (world, name, to) => {
    await world.puts((client) => client.request("counters.create", { name, chat: { enabled: true, command: to.slice(1) } }));
  },
  command: (world, name) => world.commands.have(name),
  game: async (world, name) => {
    const { settings } = await (await world.client()).request("games.get", {});
    await world.puts((client) => client.request("points.save", { on: true }));
    if (name !== "Slots") throw new Error(`Say how the game "${name}" is switched on, in steps/viewers/wheels.ts`);
    await world.puts((client) => client.request("games.save", { settings: { ...settings, slots: { ...settings.slots, on: true } } }));
  },
};
word("thing with a word", ANSWERS);
Given("the {thing with a word} {string} answers to {string}", (world: World, has: (typeof ANSWERS)[string], name: string, to: string) => has(world, name, to));
