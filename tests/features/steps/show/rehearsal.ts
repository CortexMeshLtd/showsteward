/** Rehearsing: its bar on the dashboard, and what it says when it is over. Starting and ending one, its buttons and its audience are in steps/shared/rehearsal.ts. */
import { expect } from "vitest";
import { PUT_BACK_WORDS, summaryHead, summaryTitle } from "../../../../apps/desktop/src/renderer/rehearsal/rehearsal-format.js";
import { aSwitch } from "../../run/by-name.js";
import { at, Given, shape, When, type Under } from "../../run/steps.js";
import { alsoSays, alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { PRETEND_PEOPLE } from "../../../../packages/core/src/rehearsal/audience.js";
import { alertsIn, allPlayed, lane, said, type Alert } from "../shared/alerts.js";
import { changeShow, next, runs } from "../shared/my-show.js";
import { lastPressed, startRehearsal, theirLines } from "../shared/rehearsal.js";
import { activity } from "../shared/told.js";
import { goalBar } from "./goals.js";

const { Then } = at("core");

const summary = async (world: World) => (await (await world.client()).request("rehearsal.get", {})).summary;
/** What its window says, from the top. */
const summed = async (world: World): Promise<{ line: string; more: string }[]> => {
  await world.time.settle();
  const it = await summary(world);
  if (!it) return [];
  return [
    { line: summaryTitle(it), more: "" },
    { line: summaryHead(it), more: "" },
    ...it.lines.map(({ title, detail }) => ({ line: title, more: detail ?? "" })),
    { line: it.putBack ?? PUT_BACK_WORDS, more: "" },
  ];
};
alsoTold(async (world) => (await summed(world)).map(({ line }) => line));
Then("the rehearsal's summary says:", async (world: World, { rows }: Under) => {
  const all = await summed(world);
  for (const row of rows) {
    const line = all.find((one) => one.line === row.line);
    if (!line || (row.more !== undefined && line.more !== row.more))
      throw new Error(`It says:\n  ${all.map(({ line, more }) => `${line} | ${more}`).join("\n  ") || "nothing"}`);
  }
});
Then("the rehearsal's summary doesn't say {string}", async (world: World, words: string) => {
  const all = await summed(world);
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter(({ line, more }) => `${line} ${more}`.includes(words))).toEqual([]);
});

Given("I took all the parts out of the show {string}", (world: World, name: string) => changeShow(world, (show) => ({ ...show, parts: [] }), name));
aSwitch(
  "Test mode",
  async (client) => (await client.request("testMode.get", {})).on,
  (client, on) => client.request("testMode.set", { on }),
);

// ------------------------------------------------------------ its audience, by what comes of it

const isPretend = (name: string | undefined): boolean => PRETEND_PEOPLE.some((one) => one.name === name);
/** Everything they have done since the last button I pressed, the alerts still waiting among it. */
const didThese = async (world: World): Promise<Record<string, number>> => {
  const since = lastPressed.get(world) ?? 0;
  const { entries } = await (await world.client()).request("activity.get", {});
  const said = entries.map(({ at, words }) => ({ at, line: words.map(({ text }) => text).join("") }));
  const lines = said.filter(({ at, line }) => at >= since && PRETEND_PEOPLE.some(({ name }) => line.includes(name))).map(({ line }) => line);
  const count = (words: RegExp): number => lines.filter((line) => words.test(line)).length;
  return {
    chat: (await theirLines(world)).filter(({ at }) => at >= since).length,
    follows: count(/ followed/),
    subs: count(/ subscribed/),
    gifts: count(/ gifted /),
    donations: count(/ donated /),
    raids: count(/ raided /),
  };
};
Then("the pretend audience has done these:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const did = await didThese(world);
  for (const [what, said] of Object.entries(rows[0]!)) {
    const times = did[what];
    if (times === undefined) throw new Error(`Say what "${what}" of theirs are, in steps/show/rehearsal.ts`);
    const isSo = said === "any" || (said === "yes" ? times > 0 : times === (said === "none" ? 0 : Number(said)));
    if (!isSo) throw new Error(`"${what}" should be "${said}". They have done: ${JSON.stringify(did)}`);
  }
});
Then("a line of chat came every {int} seconds on average, give or take a fifth", async (world: World, seconds: number) => {
  const since = lastPressed.get(world)!;
  // The chat panel keeps the newest of them: as far apart as those came.
  const lines = (await theirLines(world)).filter(({ at }) => at >= since);
  expect(lines.length).toBeGreaterThan(10);
  const every = (lines.at(-1)!.at - lines[0]!.at) / (lines.length - 1) / 1_000;
  if (Math.abs(every - seconds) > seconds / 5) throw new Error(`One came every ${every.toFixed(1)} seconds: ${lines.length} in all`);
});
Then("a pretend viewer's {alert} alert plays", (world: World, alert: Alert) =>
  world.time.sees(
    () => {
      const plays = alertsIn(world);
      if (!plays.some(({ card, variables }) => card?.alert === alert && isPretend(card.values.user ?? variables.user)))
        throw new Error(`What has played: ${said(plays)}`);
    },
    100,
    5_000,
  ),
);
Then("no pretend alert plays", async (world: World) => {
  await world.time.advance(10_000);
  expect(said(alertsIn(world).filter(({ card, variables }) => isPretend(card?.values.user ?? variables.user)))).toBe("none");
});
/** What a line of Activity says of each: whoever it was, and what they did. */
const LINES: Record<string, RegExp> = {
  follow: /^\S+ followed$/,
  sub: /^\S+ subscribed$/,
  "gift of 5 subs": /^\S+ gifted 5 Tier 1 subs$/,
  donation: /^\S+ donated £(?:3|5|10)\.00 on Ko-fi · "Good luck tonight!"$/,
  raid: /^\S+ raided with \d+ viewers$/,
};
shape("pretended", new RegExp(Object.keys(LINES).join("|")), (said) => said);
Then("the newest line in Activity is a pretend {pretended}", async (world: World, what: string) => {
  const [newest = "nothing"] = await activity(world);
  if (!LINES[what]!.test(newest) || !isPretend(newest.split(" ")[0])) throw new Error(`It is: ${newest}`);
});
Then("{int} lines arrive in chat, one after another", async (world: World, count: number) => {
  const since = lastPressed.get(world)!;
  const lines = async () => (await theirLines(world)).filter(({ at }) => at >= since);
  await world.time.sees(async () => expect((await lines()).length).toBeGreaterThanOrEqual(count), 100, 30_000);
  // And no more of them.
  await world.time.advance(5_000);
  const times = (await lines()).map(({ at }) => at);
  expect(times).toHaveLength(count);
  expect(new Set(times).size).toBe(count);
});

Given("{int} of the pretend audience's alerts is/are waiting", async (world: World, count: number) => {
  // Of its own accord it does more than the story says.
  await world.puts((client) => client.request("rehearsal.busy", { busy: "stop" }));
  for (let i = 0; i < count; i++) await world.puts((client) => client.request("rehearsal.make", { what: "follow" }));
  const { queued } = await lane(world);
  expect(queued.filter(({ label }) => PRETEND_PEOPLE.some(({ name }) => label.includes(name)))).toHaveLength(count);
  expect(queued).toHaveLength(count);
});

// ------------------------------------------------------------ what is left when it is over

Then("no pretend person is in the top lists", async (world: World) => {
  await world.time.settle();
  const state = JSON.stringify(await (await world.client()).request("streamWidgets.state", {}));
  expect(PRETEND_PEOPLE.filter(({ name }) => state.includes(name)).map(({ name }) => name)).toEqual([]);
});
Then("no pretend person is in my event list", async (world: World) => {
  let names: string[] = [];
  // Whoever really was there comes into it as the alert plays, after those of the audience are gone.
  await world.time.sees(async () => {
    const { events } = await (await world.client()).request("streamWidgets.state", {});
    names = events.map(({ name }) => name);
    expect(names.length).toBeGreaterThan(0);
  });
  expect(names.filter((one) => PRETEND_PEOPLE.some(({ name }) => name === one))).toEqual([]);
});
alsoSays(async (world, name) => {
  if (name === "My donation goal") return [((await goalBar(world)).widget.props as { current: number }).current].map((now) => `£${now}`);
  const command = /^(!\w+) has been used$/.exec(name)?.[1];
  if (command) return [`${(await world.commands.now(command)).uses} times`];
  const counter = await world.counters.named(name);
  if (counter) return [String(counter.value)];
  const onStream = world.overlay.called(name);
  return onStream.length > 0 ? onStream.map(({ words }) => words) : undefined;
});

/** All of it, with so long in one part: the rest of the time is spent in the others. */
When("I rehearse it, with {duration} of {string} and {time} in all", async (world: World, inIt: number, name: string, inAll: number) => {
  await startRehearsal(world);
  await world.puts((client) => client.request("rehearsal.busy", { busy: "stop" }));
  const { show, part, since } = await runs(world);
  const others = show.parts.filter((one) => one.name !== name).length;
  const each = (inAll - inIt) / others;
  let at = since;
  for (let here = part; ;) {
    at += here.name === name ? inIt : each;
    await world.time.advance(at - world.time.now());
    if (show.parts.at(-1)!.id === here.id) break;
    await next(world);
    await world.time.settle();
    here = (await runs(world)).part;
  }
});
/** The pretend audience's, each to its end. */
When("{int} alerts play", async (world: World, count: number) => {
  for (let i = 0; i < count; i++) await world.puts((client) => client.request("rehearsal.make", { what: "follow" }));
  await allPlayed(world);
  expect(alertsIn(world)).toHaveLength(count);
});
