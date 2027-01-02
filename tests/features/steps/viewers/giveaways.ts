/** A giveaway as it runs: who is in it, its draw, its winners and its history. How one is set up is in steps/shared/giveaways.ts. */
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { expect } from "vitest";
import { wonTile } from "../../../../apps/desktop/src/renderer/giveaways-panel/giveaway-panel-format.js";
import { winnersCell } from "../../../../apps/desktop/src/renderer/giveaways/giveaways-format.js";
import {
  GIVEAWAY_CARD_WIDGET,
  GIVEAWAY_DRAW_MS,
  giveawayCardSettings,
  WHEEL_SHOWN_MS,
  WHEEL_TIMES,
  type GiveawayHistoryRow,
  type GiveawayNow,
  type GiveawayWinner,
  type PlayerWidget,
} from "../../../../packages/protocol/src/index.js";
import { looksLikeZip, openZipFile } from "../../../../packages/core/src/zip/index.js";
import { canBeAsked } from "../../run/asked.js";
import { aSwitch, button, press, setting } from "../../run/by-name.js";
import { changed, listed } from "../../run/fields.js";
import { personCalled, type Person } from "../../run/people.js";
import { aPart } from "../../run/seeing.js";
import { at, beforeWhen, Given, Then, When, word, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { inAFile } from "../shared/a-file.js";
import { currency, gives } from "../shared/coins.js";
import { becomes, redeems } from "../shared/stream.js";
import { giveawayCalled, giveawayParts, haveGiveaway, named } from "../shared/giveaways.js";
import { msOf } from "../shared/words.js";

// ------------------------------------------------------------ how it is now

const stateOf = async (world: World) => {
  await world.time.settle();
  return (await world.client()).request("giveaways.get", {});
};
/** The one on the Giveaway panel, over or not. */
async function onPanel(world: World, name?: string): Promise<GiveawayNow> {
  const { now } = await stateOf(world);
  if (!now || (name !== undefined && now.name !== name))
    throw new Error(`The Giveaway panel has ${now ? `"${now.name}"` : "no giveaway"}, not "${name ?? "one"}"`);
  return now;
}
const HOW = { open: "open", closed: "closed", over: "over", cancelled: "cancelled" } as const;
type How = (typeof HOW)[keyof typeof HOW];
word<How>("how it is", HOW);
/** Its entries stay closed through the draw, until the last winner is accepted. */
const howIs = ({ phase, cancelled }: GiveawayNow): How => (cancelled ? "cancelled" : phase === "done" ? "over" : phase === "open" ? "open" : "closed");

/** "3 minutes", "90 seconds". */
export const lasts = (ms: number): string => {
  const [count, unit] = ms % 60_000 === 0 && ms > 0 ? [ms / 60_000, "minute"] : [Math.round(ms / 1_000), "second"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
};
const stands = ({ state }: GiveawayWinner): boolean => state !== "redrawn";
/** What the panel says of one that runs, beside what its page has. */
const PANEL: Record<string, (now: GiveawayNow, world: World) => string> = {
  Entries: (now) => (howIs(now) === "over" ? "closed" : howIs(now)),
  Entered: ({ count }) => String(count),
  // As the panel counts it: whole seconds, rounded up.
  "Time left": ({ endsAt }, world) => (endsAt === null ? "off" : lasts(Math.ceil((endsAt - world.time.now()) / 1_000) * 1_000)),
  Winner: ({ winners }) => winners.findLast(stands)?.user.name ?? "nobody",
  "In the draw": ({ winners }) => String(winners.findLast(stands)?.inDraw ?? "nobody is drawn"),
  "Still in chat": ({ stillInChat }) => String(stillInChat ?? "unknown"),
  Answered: ({ winners }) => {
    const last = winners.findLast(stands);
    return last?.answeredAt == null ? "no" : `after ${lasts(last.answeredAt - last.drawnAt)}`;
  },
  "Their chat": ({ winners }) => (winners.findLast(stands)?.chatSince ?? []).map(({ text }) => text).join("\n"),
};
Then("the giveaway {string} has:", async (world: World, name: string, { rows }: Under) => {
  const running = rows.some(({ what = "" }) => what in PANEL);
  const now = running ? await onPanel(world, name) : null;
  await world.time.settle();
  const parts = rows.every(({ what = "" }) => what in PANEL) ? null : { of: await giveawayCalled(world, name), fields: giveawayParts(await named(world)) };
  const says = rows.map(({ what = "" }) => {
    const field = parts?.fields[what];
    if (!(what in PANEL) && !field) throw new Error(`Say what "${what}" of a giveaway is, in steps/viewers/giveaways.ts`);
    return { what, is: what in PANEL ? PANEL[what]!(now!, world) : field!.get(parts!.of) };
  });
  expect(says).toEqual(rows);
});
Then("the giveaway {string} is {how it is}", async (world: World, name: string, how: How) => expect(howIs(await onPanel(world, name))).toBe(how));
for (const Is of [Given, Then])
  Is("the giveaway {string} isn't running", async (world: World, name: string) => {
    const { now } = await stateOf(world);
    expect(now?.name === name && now.phase !== "done").toBe(false);
  });
Then("there is a giveaway {string}", (world: World, name: string) => giveawayCalled(world, name));

/** One I have, as it was when I began to do what the scenario is about. */
const before = new WeakMap<World, Map<string, unknown>>();
beforeWhen(/^the giveaway "(.*)" is as I left it$/, async (world, name) => {
  before.set(world, (before.get(world) ?? new Map<string, unknown>()).set(name, await giveawayCalled(world, name)));
});
Then("the giveaway {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  expect(await giveawayCalled(world, name)).toEqual(before.get(world)!.get(name));
});

// ------------------------------------------------------------ setting one up, and running it

Given("I have these giveaways:", async (world: World, { rows }: Under) => {
  for (const { name = "" } of rows) await haveGiveaway(world, name);
});
When("I change the giveaway {string} to have:", async (world: World, name: string, { rows }: Under) => {
  const it = await giveawayCalled(world, name);
  const giveaway = changed(giveawayParts(await named(world)), it, rows);
  await world.does((client) => client.request("giveaways.save", { giveaway, base: it.version }));
});
When("I delete the giveaway {string}", async (world: World, name: string) => {
  const { id } = await giveawayCalled(world, name);
  await world.does((client) => client.request("giveaways.remove", { id }));
});

When("I run/ran the giveaway {string}", async (world: World, name: string) => {
  const { id } = await giveawayCalled(world, name);
  await world.does((client) => client.request("giveaways.run", { id }));
});
/** Before the story: a "no" is a fault. The one of this name, or a new one. */
async function runs(world: World, name: string): Promise<GiveawayNow> {
  const { saved, now } = await stateOf(world);
  if (now && now.phase !== "done" && now.name === name) return now;
  const { id } = saved.find((one) => one.name === name) ?? (await haveGiveaway(world, name));
  await world.puts((client) => client.request("giveaways.run", { id }));
  return onPanel(world, name);
}
/** The one a sentence means that names none: the one that runs, or the only one I have. */
async function theOne(world: World): Promise<GiveawayNow> {
  const { saved, now } = await stateOf(world);
  return now && now.phase !== "done" ? now : runs(world, saved.at(-1)?.name ?? "Giveaway");
}
/** Somebody comes in, the way there is. */
async function enters(world: World, who: Person, how?: string): Promise<void> {
  const { ways, run } = await theOne(world);
  const way = how ?? ways.command ?? (ways.reward ? "reward" : ways.word!);
  if (way === "reward") {
    const title = ways.reward?.title ?? "Enter the giveaway";
    await redeems(world, who, title);
  } else await world.says(who, way);
  const { entrants } = await (await world.client()).request("giveaways.entrants", { run });
  if (!entrants?.some(({ user }) => user.id === who.id)) {
    const row = (await theOne(world)).recent.find(({ user }) => user.id === who.id);
    throw new Error(`${who.name} didn't get into the giveaway: ${row?.refused?.why ?? "nothing is said of it"}`);
  }
}
const crowd = (count: number): Person[] => Array.from({ length: count }, (_, i) => personCalled(`viewer_${i + 1}`));

/** What is set beside it, for every giveaway of mine. */
const FOR_ALL: Record<string, (world: World, to: string) => Promise<unknown>> = {
  "Who never enters": (world, to) => sharedIs(world, { neverEnter: listed(to).map((one) => one.toLowerCase()) }),
};
/** What happened in one that runs, beside what is on the panel. */
const HAPPENED = ["Entered", "Time left", "Winner", "Entries", "Still in chat", "Account age", "Coins paid", "Redemptions", "First in", "Given back"];
/** "200, by 2 people", "5 Gems, to 1 person", "nothing". */
function paidBy(said: string): { each: number; coins: string; people: number } {
  if (said === "nothing") return { each: 0, coins: "Coins", people: 0 };
  const [, all, coins = "Coins", people] = /^(\d+)(?: (\w+))?, (?:by|to) (\d+) (?:people|person)$/.exec(said) ?? [];
  if (!all) throw new Error(`Nobody pays "${said}" to enter a giveaway`);
  return { each: Number(all) / Number(people), coins, people: Number(people) };
}
const isRunningWith = async (world: World, name: string, { rows: all }: Under): Promise<void> => {
  for (const { what = "", is = "" } of all) await FOR_ALL[what]?.(world, is);
  const rows = all.filter(({ what = "" }) => !(what in FOR_ALL));
  const of = (what: string): string | undefined => rows.find((row) => row.what === what)?.is;
  const more = rows.find(({ what = "" }) => what in PANEL && !HAPPENED.includes(what));
  if (more) throw new Error(`Say how a running giveaway comes to have "${more.what}", in steps/viewers/giveaways.ts`);
  const setUp = rows.filter(({ what = "" }) => !(what in PANEL) && !HAPPENED.includes(what));
  const paid = paidBy(of("Given back") ?? of("Coins paid") ?? "nothing");
  if (paid.people > 0 && of("Given back")) {
    await currency(world, paid.coins);
    setUp.push({ what: `Entering costs ${paid.coins}`, is: String(paid.each) });
  }
  if (of("Redemptions")) setUp.push({ what: "A channel point reward", is: "on" });
  if (paid.people > 0) await world.puts((client) => client.request("points.save", { on: true }));

  const { saved, now } = await stateOf(world);
  const it = saved.find((one) => one.name === name);
  // What this says can't come of the one that runs: it is another run of it.
  const over =
    now !== null &&
    now.phase !== "done" &&
    now.name === name &&
    (setUp.length > 0 ||
      ["drawing", "winner"].includes(now.phase) ||
      Number(of("Entered") ?? now.count) < now.count ||
      (of("Time left") !== undefined && now.endsAt === null));
  if (over) await world.puts((client) => client.request("giveaways.cancel", {}));
  if (it && setUp.length > 0) {
    const giveaway = changed(giveawayParts(await named(world)), it, setUp);
    await world.puts((client) => client.request("giveaways.save", { giveaway, base: it.version }));
  } else if (!it) await haveGiveaway(world, name, setUp);
  const { endsAt, count } = await runs(world, name);

  const winner = of("Winner");
  // Whoever chance picks is in it as well.
  const [picked = winner ?? of("First in")] = world.chance.left.map((one) => one.replace(/ for the draw$/, ""));
  const first = picked === undefined || count > 0 || of("Entered") === "0" ? [] : [personCalled(picked)];
  const inIt = Math.max(Number(of("Entered") ?? 0), first.length, paid.people);
  const byReward = Number(of("Redemptions") ?? 0);
  for (const [i, who] of [...first, ...crowd(inIt - first.length)].slice(count).entries()) {
    if (paid.people > 0) await gives(world, who, paid.each, paid.coins);
    await enters(world, who, i < byReward ? "reward" : undefined);
  }
  const left = of("Time left");
  if (left !== undefined) await world.time.advance(endsAt! - world.time.now() - msOf(left));
  if (winner !== undefined) {
    const { onTwitch } = world;
    const age = of("Account age");
    if (age) onTwitch.of(personCalled(winner)).joinedAt = world.time.now() - msOf(age) - 24 * 3_600_000;
    const there = of("Still in chat");
    onTwitch.chattersUnsaid = there === "unknown";
    onTwitch.of(personCalled(winner)).here = there !== "no";
    await draws(world, winner);
  }
  const entries = of("Entries");
  if (entries === "closed") await world.puts((client) => client.request("giveaways.close", {}));
  if (entries === "cancelled") await world.puts((client) => client.request("giveaways.cancel", {}));
  await world.time.settle();
};
When("the giveaway {string} is running, with:", isRunningWith);
Given("the giveaway {string} is {how it is}", async (world: World, name: string, how: How) => {
  await runs(world, name);
  if (how === "closed") await world.puts((client) => client.request("giveaways.close", {}));
  if (how === "cancelled") await world.puts((client) => client.request("giveaways.cancel", {}));
  if (how === "over") throw new Error("Somebody has won one that is over: say who");
});

const PRESSES = {
  "Close entries": "close",
  "Open again": "reopen",
  "Send a reminder now": "remind",
  "Add 5 minutes": "addTime",
  "Cancel the giveaway": "cancel",
} as const;
for (const [words, what] of Object.entries(PRESSES)) button(words, async (world) => (await world.client()).request(`giveaways.${what}`, {}));
for (const words of ["Draw a winner", "Draw another"]) button(words, async (world) => (await world.client()).request("giveaways.draw", { look: null }));
button("Draw again", async (world) => (await world.client()).request("giveaways.redraw", { place: null }));
button("Accept the winner", async (world) => (await world.client()).request("giveaways.accept", { place: null }));
for (const count of [2, 3, 4, 5]) {
  button(`Accept all ${count}`, async (world) => (await world.client()).request("giveaways.accept", { place: null }));
  button(`End with ${count}`, async (world) => (await world.client()).request("giveaways.end", {}));
}
for (const name of ["Kettle_Kat", "Rookwood", "SubSam"])
  button(`Draw again for ${name}`, async (world) => {
    const winner = (await onPanel(world)).winners.find((one) => stands(one) && one.user.name === name);
    if (!winner) throw new Error(`${name} isn't drawn`);
    return (await world.client()).request("giveaways.redraw", { place: winner.place });
  });
button("Export entrants and winners", async (world) =>
  // The page's own dialog offers this name.
  (await world.client()).request("giveaways.saveCsv", { path: `${await (await world.disk()).folder("Downloads")}/giveaways.csv` }),
);
button("Try it with pretend entrants", async (world) => {
  const { saved } = await stateOf(world);
  return (await world.client()).request("giveaways.try", { id: saved.at(-1)!.id });
});

/** What every giveaway of mine shares. */
const sharedIs = async (world: World, change: Partial<Awaited<ReturnType<typeof stateOf>>["settings"]>): Promise<unknown> => {
  const client = await world.client();
  return client.request("giveaways.saveSettings", { settings: { ...(await stateOf(world)).settings, ...change } });
};
const SHARED = { "Mods can run giveaways from chat": "modCommands", "Let viewers from the other channels enter": "sharedChat" } as const;
for (const [words, part] of Object.entries(SHARED))
  aSwitch(
    words,
    async (client) => (await client.request("giveaways.get", {})).settings[part],
    async (client, on) => client.request("giveaways.saveSettings", { settings: { ...(await client.request("giveaways.get", {})).settings, [part]: on } }),
  );
Then("chat is reminded {int} times", (world: World, times: number) => {
  // Its other lines are for its opening and its end.
  expect(world.saidInChat().filter((line) => / to join (them|in)\b|entered for/.test(line))).toHaveLength(times);
});

// ------------------------------------------------------------ who is in it

const viaOf = ({ ways }: GiveawayNow, via: string): string => (via === "command" ? ways.command! : via === "word" ? ways.word! : via);
async function isIn(world: World): Promise<{ who: string; how: string }[]> {
  const now = await theOne(world);
  const rows = await (await world.client()).request("giveaways.find", { find: "" });
  return rows.map(({ user, via }) => ({ who: user.name, how: viaOf(now, via) }));
}
Given("{who} is in the giveaway", (world: World, who: Person) => enters(world, who));
Given("{who} and {who} are in the giveaway", async (world: World, one: Person, other: Person) => {
  // As a list has them: the newest first.
  for (const who of [other, one]) await enters(world, who);
});
Given("these people are in the giveaway:", async (world: World, { rows }: Under) => {
  for (const { who = "", how } of rows) await enters(world, personCalled(who), how);
});
/** Twitch is asked about them again a moment later, when it has no answer. */
Then("{who} is in the giveaway", (world: World, who: Person) =>
  world.time.sees(async () => expect((await isIn(world)).map((one) => one.who)).toContain(who.name), 500, 5_000),
);
/** By who they are: among the pretend ones somebody may have the same name. */
Then("{who} isn't in the giveaway", async (world: World, who: Person) => {
  await theOne(world);
  const rows = await (await world.client()).request("giveaways.find", { find: "" });
  expect(rows.filter(({ user }) => user.id === who.id)).toEqual([]);
});
Then("these people are in the giveaway:", async (world: World, { rows }: Under) => {
  const all = await isIn(world);
  expect(rows[0] && "how" in rows[0] ? all : all.map(({ who }) => ({ who }))).toEqual(rows);
});
Then("pretend people are in the giveaway", async (world: World) => {
  const people = await isIn(world);
  expect(people.length).toBeGreaterThan(1);
  // None of those the story has named has chatted, so none of them can be in it.
  expect((await onPanel(world)).recent.filter(({ user }) => !user.id.startsWith("rehearsal-"))).toEqual([]);
});
Then("{int} people/person are/is in the giveaway", async (world: World, count: number) => expect(await isIn(world)).toHaveLength(count));
/** The newest line about somebody. */
export async function listedAs(world: World, id: string): Promise<string> {
  const now = await onPanel(world);
  const row = now.recent.find(({ user }) => user.id === id);
  return row ? (row.refused ? `not let in: ${row.refused.why}` : viaOf(now, row.via)) : "nothing";
}
const isListed = async (world: World, who: Person, as: string): Promise<void> => {
  // Longer than Twitch takes to answer.
  await world.time.advance(1_000);
  expect(await listedAs(world, who.id)).toBe(as);
};
Then("the giveaway lists {who} as {string}", isListed);

// ------------------------------------------------------------ its card on stream

const CARD = GIVEAWAY_CARD_WIDGET;
/** What its card is told, by what a person calls it there. */
for (const [what, key] of [
  ["Prize", "prize"],
  ["Entered", "count"],
  ["Last in", "last"],
  ["Time left", "time"],
] as const)
  aPart(what, ({ now }) => (key === "last" ? now?.lists?.entry?.[0]?.texts.name : now?.texts[key]), CARD);
/** "Type !join", without the word that comes before what to type. */
aPart("How to enter", ({ now }) => now?.texts.how?.replace(/^Type /, ""), CARD);
/** The name in the middle of the draw isn't the winner yet. */
aPart("Winner", ({ now }) => (now?.classes.includes("won") ? now.texts.name : "nobody"), CARD);
Then("on stream, {string} is shuffling the names", (world: World, name: string) =>
  world.time.sees(() => {
    const [card] = world.overlay.called(name);
    expect(card?.now?.classes, `what "${name}" is doing`).toContain("drawing");
  }),
);
setting("How long the winner stays", {
  get: async (world) => `${giveawayCardSettings((await cardOf(world)).widget.props)!.winnerSeconds} seconds`,
  set: async (world, to) => {
    const { layout, widget } = await cardOf(world);
    const props = { winnerSeconds: msOf(to) / 1_000 };
    return world.puts((client) => client.request("overlayWidgets.setProps", { layout, id: widget.id, props, merge: true }));
  },
});
async function cardOf(world: World): Promise<{ layout: string; widget: PlayerWidget }> {
  const client = await world.client();
  const { defaultLayout: layout } = await client.request("overlayLayouts.get", {});
  const { widgets } = await client.request("overlayWidgets.list", { layout });
  return { layout, widget: widgets.find(({ type }) => type === CARD)! };
}

// ------------------------------------------------------------ the draw

/** Its shuffle is over, or the wheel with the names on it has stopped. */
async function lands(world: World): Promise<void> {
  const now = await onPanel(world);
  if (now.phase !== "drawing") throw new Error(`Nothing is being drawn: ${world.answered.join(" ") || howIs(now)}`);
  // The wheel has shown who it is, and is gone, before the winner is named.
  const isNamed = async (): Promise<void> => expect((await onPanel(world)).phase).toBe("winner");
  if (now.drawingUntil === null) return world.time.sees(isNamed, 250, WHEEL_SHOWN_MS + WHEEL_TIMES.outMs + 1_000);
  await world.time.advance(now.drawingUntil - world.time.now());
  await isNamed();
}
const drawn = async (world: World): Promise<{ place: string; who: string }[]> =>
  (await onPanel(world)).winners
    .filter(stands)
    .sort((a, b) => a.place - b.place)
    .map(({ place, user }) => ({ place: String(place), who: user.name }));
When("the draw lands", lands);
When("the draw lands on {who}", async (world: World, who: Person) => {
  await lands(world);
  expect((await drawn(world)).at(-1)?.who).toBe(who.name);
});
When("the draw lands on {who}, {who} and {who}", async (world: World, one: Person, two: Person, three: Person) => {
  await lands(world);
  expect((await drawn(world)).map(({ who }) => who)).toEqual([one, two, three].map(({ name }) => name));
});
Then("{who} is drawn", async (world: World, who: Person) => expect((await drawn(world)).map((one) => one.who)).toContain(who.name));
/** No id on Twitch looks like theirs. */
Then("a pretend viewer is drawn", async (world: World) => {
  const winners = (await onPanel(world)).winners.filter(stands);
  expect(winners.map(({ user }) => user.id)).toEqual([expect.stringMatching(/^rehearsal-/)]);
});
Then("these people are drawn:", async (world: World, { rows }: Under) => expect(await drawn(world)).toEqual(rows));
/** Not on my dashboard, and nobody is named in chat. */
Then("nobody is drawn", async (world: World) => {
  if (world.isRunning) {
    const { now } = await stateOf(world);
    expect((now?.winners ?? []).filter(stands).map(({ user }) => user.name)).toEqual([]);
  }
  expect(world.saidInChat().filter((line) => / wins? /.test(line))).toEqual([]);
});

/** Before the story: this one is drawn, whoever else is in it. */
/** The names aren't being shuffled. */
Then("nobody is being drawn", async (world: World) => {
  const { now } = await stateOf(world);
  if (now?.phase === "drawing") throw new Error(`A winner of "${now.name}" is being drawn`);
});
async function draws(world: World, name: string): Promise<void> {
  world.chance.picks("the draw", [name]);
  await world.puts((client) => client.request("giveaways.draw", { look: null }));
  await lands(world);
  expect((await drawn(world)).at(-1)?.who).toBe(name);
}
async function wins(world: World, who: Person, name: string, others: Person[] = []): Promise<void> {
  await runs(world, name);
  for (const one of [who, ...others]) await enters(world, one);
  await draws(world, who.name);
  await world.puts((client) => client.request("giveaways.accept", { place: null }));
}
Given("{who} won the giveaway {string}", async (world: World, who: Person, name: string) => {
  const { now } = await stateOf(world);
  const running = now?.name === name && now.phase !== "done";
  // Won before the one that runs: this one waits until then.
  if (running) await world.puts((client) => client.request("giveaways.cancel", {}));
  await wins(world, who, name, world.story.includes("Rookwood entered it too") ? [personCalled("Rookwood")] : []);
  if (running) await runs(world, name);
});
When("{who} won the giveaway {string}", (world: World, who: Person, name: string) => wins(world, who, name));
Given("{who} entered it too", async (world: World, who: Person) => expect((await isInHistory(world)).join(", ")).toContain(who.name));
Then("{who} won the giveaway {string}", async (world: World, who: Person, name: string) => {
  const [last] = await history(world);
  expect({ prize: last?.prize, winners: last?.winners.map((one) => one.name) }).toEqual({
    prize: (await giveawayCalled(world, name)).prize,
    winners: [who.name],
  });
});

// ------------------------------------------------------------ history

const history = async (world: World): Promise<GiveawayHistoryRow[]> => {
  await world.time.settle();
  return (await world.client()).request("giveaways.history", {});
};
const entrantsOf = async (world: World, run: string): Promise<string[] | null> => {
  const { entrants } = await (await world.client()).request("giveaways.entrants", { run });
  return entrants?.map(({ user }) => user.name) ?? null;
};
/** Everybody its history has the name of, whether they won or only entered. */
async function isInHistory(world: World): Promise<string[]> {
  const rows = await history(world);
  const entered = await Promise.all(rows.map(({ run }) => entrantsOf(world, run)));
  return [...rows.flatMap(({ winners, redrawn }) => [...winners, ...redrawn].map(({ name }) => name)), ...entered.flatMap((names) => names ?? [])];
}
const HISTORY: Record<string, (row: GiveawayHistoryRow, world: World) => string | Promise<string>> = {
  Date: ({ at }) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
  Prize: ({ prize }) => prize,
  Entered: ({ entered }) => String(entered),
  "What became of it": (row) => winnersCell(row).note ?? "",
  Winners: ({ outcome, winners }) => (outcome === "cancelled" ? "Cancelled" : winners.map(({ name }) => name).join(", ")),
  "Run by": ({ by }) => by,
  Run: ({ pretend }) => (pretend ? "pretend" : "real"),
  "Who entered": async ({ run }, world) => (await entrantsOf(world, run))?.join(", ") ?? "not kept",
};
/** One after another, the oldest first, as History has them the other way round. */
Given("the giveaway history has:", async (world: World, { rows }: Under) => {
  for (const { Date: date, Prize: prize = "", Winners: winner = "", "Who entered": entered, "Drawn before": before } of rows.toReversed()) {
    if (date) await becomes(world, `${date} 20:00`);
    const [, passed, why] = /^(\w+), who (didn't answer|was passed over)$/.exec(before ?? "") ?? [];
    if (before && !passed) throw new Error(`"${before}" isn't somebody who didn't answer or was passed over`);
    if (!passed) {
      const others = (entered ?? "").split(", ").filter((name) => name && name !== winner);
      await wins(world, personCalled(winner), prize, others.map(personCalled));
      continue;
    }
    await haveGiveaway(world, prize, [{ what: "Claim timer", is: why === "didn't answer" ? "30 seconds" : "off" }]);
    await runs(world, prize);
    for (const name of [passed, winner]) await enters(world, personCalled(name));
    await draws(world, passed);
    if (why === "didn't answer") await world.time.advance(30_000);
    world.chance.picks("the draw", [winner]);
    await world.puts((client) => client.request("giveaways.redraw", { place: null }));
    await lands(world);
    await world.puts((client) => client.request("giveaways.accept", { place: null }));
  }
});
Then("the giveaway history has:", async (world: World, { rows }: Under) => {
  const headings = Object.keys(rows[0] ?? {});
  const strange = headings.filter((heading) => !(heading in HISTORY));
  if (strange.length > 0) throw new Error(`Say what "${strange.join('", "')}" is in the giveaway history, in steps/viewers/giveaways.ts`);
  const now = [];
  for (const row of await history(world)) {
    const cells: Record<string, string> = {};
    for (const heading of headings) cells[heading] = await HISTORY[heading]!(row, world);
    now.push(cells);
  }
  expect(now).toEqual(rows);
});
/** What a viewer's card asks for. */
Then("nobody's card says they won", async (world: World) => {
  const client = await world.client();
  const [last] = await history(world);
  if (!last || last.winners.length === 0) throw new Error("Nobody has won a giveaway: there is no card to look at");
  for (const { id, name } of last.winners)
    expect({ name, card: wonTile(await client.request("giveaways.viewer", { userId: id }), world.time.now()) }).toEqual({ name, card: null });
});
Then("the giveaway history is empty", async (world: World) => expect(await history(world)).toEqual([]));
When("I clear the giveaway history", (world: World) => world.does((client) => client.request("giveaways.clearHistory", {})));
Then("{who} is in the giveaway history", async (world: World, who: Person) => expect(await isInHistory(world)).toContain(who.name));
Then("{who} isn't in the giveaway history", async (world: World, who: Person) => expect(await isInHistory(world)).not.toContain(who.name));

Given("I have run {int} giveaways, each with 2 people in and {who} as the winner", async (world: World, count: number, who: Person) => {
  for (let i = 1; i <= count; i++) await wins(world, who, `Giveaway ${i}`, [personCalled("Rookwood")]);
});
Then("the giveaway history has {int} giveaways, each with its prize, date, number and winner", async (world: World, count: number) => {
  const rows = await history(world);
  const today = HISTORY.Date!({ at: world.time.now() } as GiveawayHistoryRow, world);
  expect(rows).toHaveLength(count);
  for (const row of rows) {
    expect(row.prize).toMatch(/^(Giveaway \d+|Elden Ring key)$/);
    expect(await HISTORY.Date!(row, world)).toBe(today);
    expect(row.entered).toBeGreaterThan(0);
    expect(row.winners.map(({ name }) => name)).toEqual(["Kettle_Kat"]);
  }
  expect(new Set(rows.map(({ prize }) => prize)).size).toBe(count);
});
Then("who entered is kept for the newest {int} of them", async (world: World, count: number) => {
  const kept = [];
  for (const { run } of await history(world)) kept.push((await entrantsOf(world, run)) !== null);
  expect(kept).toEqual(kept.map((_, i) => i < count));
});

/** Drawn, and called off before the next: how often each of them comes out. */
const outcomes = new WeakMap<World, Map<string, number>>();
When("someone in chat is picked {int} times", async (world: World, count: number) => {
  const all = new Map<string, number>();
  const client = await world.client();
  for (let i = 0; i < count; i++) {
    await world.time.during(press(world, "Pick someone in chat now"), 0);
    await world.time.advance(GIVEAWAY_DRAW_MS);
    const { now } = await client.request("giveaways.get", {});
    if (now?.winners.length !== 1) throw new Error(`Nobody came of pick ${i + 1}: ${world.answered.join(" ")}`);
    const winner = now.winners[0]!.user.name;
    all.set(winner, (all.get(winner) ?? 0) + 1);
    await client.request("giveaways.cancel", {});
  }
  outcomes.set(world, all);
});
Then("only these people are ever drawn: {string}", (world: World, names: string) =>
  expect([...outcomes.get(world)!.keys()].sort()).toEqual(listed(names).sort()),
);
When("the giveaway is drawn {int} times", async (world: World, count: number) => {
  const { name } = await theOne(world);
  const people = (await isIn(world)).map(({ who }) => personCalled(who));
  const all = new Map(people.map((one) => [one.name, 0]));
  const { id } = await giveawayCalled(world, name);
  const client = await world.client();
  for (let i = 0; i < count; i++) {
    // Everybody joins in the same order each time, the first one too: only chance may say who it is.
    await client.request("giveaways.cancel", {});
    await client.request("giveaways.run", { id });
    for (const who of people) await world.says(who, "!join");
    await world.time.during(client.request("giveaways.draw", { look: null }), 0);
    await world.time.advance(GIVEAWAY_DRAW_MS);
    const { now } = await client.request("giveaways.get", {});
    if (now?.count !== people.length || now.winners.length !== 1) throw new Error(`Draw ${i + 1} has ${now?.count} people in it`);
    const winner = now.winners[0]!.user.name;
    all.set(winner, (all.get(winner) ?? 0) + 1);
  }
  outcomes.set(world, all);
});
/** That it is as likely for each is counted over thousands, in giveaways/draw.unit.test.ts. */
Then("each of them has won", (world: World) => {
  const all = [...outcomes.get(world)!];
  expect(all.length).toBeGreaterThan(1);
  expect(all.filter(([, won]) => won === 0)).toEqual([]);
});

// ------------------------------------------------------------ files that leave my computer

/** Every file in one of ShowSteward's, by its name. It is a zip only when it has pictures or sounds to carry. */
async function inside(world: World, file: string): Promise<Map<string, string>> {
  const place = await (await world.disk()).find(file);
  const whole = await readFile(place);
  if (!looksLikeZip(whole)) return new Map([[file, whole.toString("utf8")]]);
  const zip = await openZipFile(place, { maxFileBytes: 1e9, maxEntryBytes: () => 1e9 });
  try {
    const all = new Map<string, string>();
    for (const name of zip.entries.keys()) all.set(name, (await zip.read(name)).toString("utf8"));
    return all;
  } finally {
    await zip.close();
  }
}
const carries = async (world: World, file: string, rows: Under["rows"]): Promise<Under["rows"]> => {
  const files = await inside(world, file);
  const { saved } = await stateOf(world);
  const [last] = await history(world);
  const people = (await entrantsOf(world, last!.run)) ?? [];
  if (people.length === 0) throw new Error("Nobody entered a giveaway: there are no names to look for");
  const speaking = (words: string[]): string[] =>
    [...files].flatMap(([name, text]) => (words.some((one) => text.toLowerCase().includes(one.toLowerCase())) ? [name] : []));
  const parts = [...files.values()].filter((text) => text.trim().startsWith("{")).map((text) => JSON.parse(text) as unknown);
  const mine = parts.flatMap(setUpIn);
  const has: Record<string, () => string> = {
    // The whole of it as it is set up here, or only its name.
    Giveaways: () =>
      saved
        .filter(({ name }) => speaking([name]).length > 0)
        .map((one) => (mine.some((other) => isDeepStrictEqual(other, one)) ? `${one.name}, as I set it up` : one.name))
        .join(" · ") || "none",
    "Who entered and who won": () => [...speaking([...people, ...people.map((name) => personCalled(name).id)]), ...parts.flatMap(listsIn)].join(", ") || "none",
  };
  return rows.map(({ what = "" }) => ({ what, is: has[what]?.() ?? "no such part" }));
};
/** Where it keeps who entered, by name: a support bundle has the names in anything that deep cut away, and the list is still there. A bare word beside its name only says how that file is. */
function listsIn(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, one]) => (["giveaway-history", "giveaway-now"].includes(key) && typeof one === "object" ? [key] : listsIn(one)));
}
/** The giveaways that are set up anywhere in it. */
function setUpIn(value: unknown): unknown[] {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, one]) => (key === "saved" && Array.isArray(one) ? (one as unknown[]) : setUpIn(one)));
}
for (const file of ["set-up file", "support bundle"]) inAFile(file, carries, "is");

// ------------------------------------------------------------ the panel and the pages

canBeAsked("Cancel the giveaway", "giveaways.cancel");
canBeAsked<{ id: string }>("Try a giveaway", "giveaways.try", {
  with: async ({ id }, world) => ({ Giveaway: (await stateOf(world)).saved.find((one) => one.id === id)?.name }),
});
const Page = at("screen");
Page.When("the giveaway {string} is deleted in another window", async (world: World, name: string) => {
  const { id } = await giveawayCalled(world, name);
  await world.puts((client) => client.request("giveaways.remove", { id }));
});
/** Their pretend viewers join one by one. */
Given("a rehearsal's raffle for {int} Coins has {int} people in it and {int} seconds left", async (world: World, pot: number, people: number, left: number) => {
  const JOINS_EVERY = 1_500;
  const { settings } = await (await world.client()).request("games.get", {});
  await world.puts((client) => client.request("points.save", { on: true }));
  await world.puts((client) => client.request("games.save", { settings: { ...settings, raffle: { ...settings.raffle, on: true } } }));
  await world.puts((client) => client.request("rehearsal.start", { show: null, busy: "quiet" }));
  await world.puts((client) => client.request("games.raffle", { pot, seconds: left + (people * JOINS_EVERY) / 1_000 }));
  await world.time.advance(people * JOINS_EVERY);
  const { raffle } = await (await world.client()).request("games.get", {});
  expect(raffle).toMatchObject({ pot, joined: people, pretend: true });
});
