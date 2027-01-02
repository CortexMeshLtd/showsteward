/** The recap of each stream: chat going wild and the other moments, what it counts, whom to thank, and keeping it. */
import { expect } from "vitest";
import { canWatch, momentWords, recapTiles } from "../../../../apps/desktop/src/renderer/recaps/recaps-format.js";
import { KNOWN_CHAT_BOTS, RECAP_KEEP_WORDS, recapLength, type Recap, type RecapKeep, type RecapMoment } from "../../../../packages/protocol/src/index.js";
import { aSwitch, setting } from "../../run/by-name.js";
import { ME, personCalled, type Person } from "../../run/people.js";
import { at, Given, shape, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");
const MINUTE = 60_000;

// ------------------------------------------------------------ settings

setting("Keep recaps for", {
  get: async (world) => RECAP_KEEP_WORDS[(await (await world.client()).request("recaps.get", {})).settings.keep],
  set: async (world, to) => {
    const keep = (Object.keys(RECAP_KEEP_WORDS) as RecapKeep[]).find((one) => RECAP_KEEP_WORDS[one] === to);
    if (!keep) throw new Error(`Recaps can be kept for: ${Object.values(RECAP_KEEP_WORDS).join(" · ")}`);
    return (await world.client()).request("recaps.saveSettings", { keep });
  },
});
aSwitch(
  "Put a marker when chat goes wild",
  async (client) => (await client.request("recaps.get", {})).settings.wildMarker,
  (client, wildMarker) => client.request("recaps.saveSettings", { wildMarker }),
);

// ------------------------------------------------------------ who chats

/** Long enough into it that ShowSteward knows what is usual. */
const KNOWN_AFTER = 6 * MINUTE;
Given("I have been live for {duration}, with {int} person/people chatting each minute", async (world: World, ms: number, people: number) => {
  const heard = Math.min(ms, KNOWN_AFTER);
  await world.goLive(ms - heard);
  world.recaps.chatsEachMinute(people);
  await world.time.advance(heard);
});
When("{int} people chat each minute", (world: World, people: number) => world.recaps.chatsEachMinute(people));
const allSay = async (world: World, people: number, text: string): Promise<void> => {
  for (let i = 1; i <= people; i++) await world.says(personCalled(`viewer_${i}`), text);
};
When("{int} people say {string} in chat within a minute", allSay);
When(
  "{int} people say {string} in chat within a minute, and {int} of them {string} too",
  async (world: World, all: number, text: string, some: number, too: string) => {
    await allSay(world, all, text);
    await allSay(world, some, too);
  },
);
When("{who} says {string} in chat {int} times within a minute", async (world: World, who: Person, text: string, times: number) => {
  for (let i = 0; i < times; i++) await world.says(who, text);
});
When("{int} chat bots post within a minute", async (world: World, count: number) => {
  const bots = [...KNOWN_CHAT_BOTS].slice(0, count);
  expect(bots).toHaveLength(count);
  for (const bot of bots) await world.says(personCalled(bot), "Follow the channel, it helps");
});

// ------------------------------------------------------------ markers and past streams

Then("Twitch has {int} marker(s) from me", async (world: World, count: number) => {
  await world.time.settle();
  expect(world.recaps.markers.map(({ note }) => note)).toHaveLength(count);
});
const iMark = (world: World, note: string): Promise<void> => world.says(ME, `!marker ${note}`);
When("I put a marker with the note {string}, {clock} into my stream", async (world: World, note: string, into: number) => {
  await world.rules.whileTimePasses(Date.parse(world.stats.state.stream!.startedAt) + into - world.time.now());
  await iMark(world, note);
});
Given("past streams are switched off on Twitch", (world: World) => void (world.recaps.keepsPastStreams = false));
When("Twitch deletes my past stream", (world: World) => world.recaps.deletes(...world.recaps.pastStreams));
Given("Twitch has deleted the first of the two past streams", (world: World) => {
  expect(world.recaps.pastStreams).toHaveLength(2);
  world.recaps.deletes(world.recaps.pastStreams[0]!);
});

// ------------------------------------------------------------ the recaps I have

const all = async (world: World) => {
  await world.time.settle();
  return (await world.client()).request("recaps.get", {});
};
/** The newest. */
const recap = async (world: World): Promise<Recap> => {
  const { recaps } = await all(world);
  if (recaps.length === 0) throw new Error("I have no recap");
  return (await (await world.client()).request("recaps.read", { id: recaps[0]!.id })).recap!;
};
Then("I have {int} recap(s)", async (world: World, count: number) => expect((await all(world)).recaps).toHaveLength(count));

Given("I have a recap with a moment at {clock}", async (world: World, into: number) => {
  await world.goLive(into);
  await iMark(world, "the chicken");
  await world.goOffline();
});
Given("my stream dropped and came back, with a moment before the drop and one after it", async (world: World) => {
  await world.goLive(20 * MINUTE);
  await iMark(world, "before");
  await world.dropsOut();
  await world.time.advance(MINUTE);
  await world.goLive();
  await world.time.advance(MINUTE);
  await iMark(world, "after");
  await world.goOffline();
});
/** One of a stream long ago, as it is kept. */
const DAY = 24 * 60 * MINUTE;
Given("I have a recap that is {age} old", async (world: World, age: number) => {
  await world.goLive(20 * MINUTE);
  await world.goOffline();
  await world.keepInstead("recaps", (kept) => {
    const [one] = kept.recaps as Recap[];
    const back = (ms: number): number => ms - age;
    const segments = one!.segments.map((part) => ({ ...part, startedAt: back(part.startedAt), endedAt: back(part.endedAt!) }));
    return { ...kept, recaps: [{ ...one!, startedAt: back(one!.startedAt), endedAt: back(one!.endedAt), segments }], ready: null };
  });
});
shape("age", /\d+ (?:days?|years?)/, (said) => parseInt(said) * (said.includes("year") ? 365.25 : 1) * DAY);

// ------------------------------------------------------------ what a recap says

const MORE: Record<string, (it: Recap) => string> = {
  Length: ({ minutes }) => recapLength(minutes),
  Viewers: ({ viewers }) => `${viewers.most ?? "nobody knows"} at most, ${viewers.average ?? "nobody knows"} on average`,
  Subs: ({ subs, gifted }) => `${subs}${gifted > 0 ? `, ${gifted} of them gifts` : ""}`,
  Donations: (it) => (it.money.length > 0 ? recapTiles(it).find(({ label }) => label === "Donations")!.value : "0"),
  Bits: ({ bits }) => String(bits),
  "Donations and bits": (it) => {
    const { value, small } = recapTiles(it).find(({ label }) => label === "Donations")!;
    return [value, small].filter(Boolean).join(" ");
  },
};
Core.Then("the recap says:", async (world: World, { rows }: Under) => {
  const it = await recap(world);
  const is = rows.map(({ what = "" }) => {
    const value = MORE[what]?.(it) ?? recapTiles(it).find(({ label }) => label === what)?.value;
    if (value === undefined) throw new Error(`Say what "${what}" is in a recap, in steps/show/recaps.ts`);
    return { what, is: value };
  });
  expect(is).toEqual(rows);
});
Core.Then("the recap doesn't say {string}", async (world: World, words: string) => expect(JSON.stringify(await recap(world))).not.toContain(words));

/** What was said, or done about it: how much busier than usual it was isn't in a story. */
const wordsOf = (moment: RecapMoment, startedAt: number): string =>
  moment.kind === "wild" ? moment.quotes.join(" · ") : moment.kind === "marker" ? moment.note : momentWords(moment, startedAt).text;
Core.Then("the recap has the moments:", async (world: World, { rows }: Under) => {
  const { moments, startedAt } = await recap(world);
  const is = moments.map((one, i) => {
    const { clock, title } = momentWords(one, startedAt);
    const it: Record<string, string> = {
      time: clock,
      moment: rows[i]?.moment?.includes(", at ") ? `${title}, at ${clock}` : title,
      words: wordsOf(one, startedAt),
    };
    return Object.fromEntries(Object.keys(rows[0]!).map((column) => [column, it[column] ?? `no "${column}"`]));
  });
  expect(is).toEqual(rows);
});
Core.Then("the recap has no moments", async (world: World) => expect((await recap(world)).moments).toEqual([]));
Core.Then("the recap's list to thank is:", async (world: World, { rows }: Under) => {
  const { thank } = await recap(world);
  // Somebody who gave in two ways has a line for each.
  expect([...new Set(thank.map(({ name }) => name))].map((who) => ({ who }))).toEqual(rows);
});
Core.Then("the recap's list to thank is empty", async (world: World) => expect((await recap(world)).thank).toEqual([]));
Core.Then("the recap has the parts:", async (world: World, { rows }: Under) => {
  const { parts } = await recap(world);
  expect(parts.map(({ name, plannedMinutes, doneMinutes }) => ({ part: name, planned: String(plannedMinutes ?? ""), done: String(doneMinutes) }))).toEqual(
    rows,
  );
});

// ------------------------------------------------------------ watching a moment again

type Which = "first" | "last";
shape<Which>("moment", /the moment(?: before the drop| after the drop)?/, (said) => (said.includes("after") ? "last" : "first"));
const opened = new WeakMap<World, string>();
Core.When('I press "Watch on Twitch" on {moment}', async (world: World, which: Which) => {
  const { id, moments } = await recap(world);
  const { at: its } = moments.at(which === "first" ? 0 : -1)!;
  opened.delete(world);
  await world.does(async (client) => {
    const answer = await client.request("recaps.watch", { id, at: its });
    if (answer.ok) opened.set(world, answer.url);
    return answer;
  });
});
/** The past stream it opened, and how far in. */
const openedAt = (world: World): { id: string; into: string } => {
  const [, id = "", h, m, s] = /^https:\/\/www\.twitch\.tv\/videos\/(\d+)\?t=(\d+)h(\d+)m(\d+)s$/.exec(opened.get(world) ?? "") ?? [];
  if (!id) throw new Error(`What opened is: ${opened.get(world) ?? "nothing"}`);
  return { id, into: `${h}:${m!.padStart(2, "0")}:${s!.padStart(2, "0")}` };
};
Core.Then("my browser opens my past stream at {clock}", (world: World, into: number) => {
  const { id, into: is } = openedAt(world);
  const two = (n: number): string => String(n).padStart(2, "0");
  const seconds = into / 1_000;
  expect({ id, into: is }).toEqual({
    id: world.recaps.pastStreams.at(-1)!.id,
    into: `${Math.floor(seconds / 3_600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`,
  });
});
Core.Then("my browser opens the second past stream", (world: World) => expect(openedAt(world).id).toBe(world.recaps.pastStreams[1]!.id));
Core.Then("the moment can't be watched any more", async (world: World) => {
  const it = await recap(world);
  expect(canWatch(it, it.moments[0]!)).toBe(false);
});
Core.Then("the moment before the drop can't be watched any more", async (world: World) => {
  const it = await recap(world);
  expect(it.moments.map((moment) => canWatch(it, moment))).toEqual([false, true]);
});
Core.Then("the moment can't be watched, as Twitch has no past stream", async (world: World) => {
  const it = await recap(world);
  expect({ none: it.noPastStreams, canWatch: canWatch(it, it.moments[0]!) }).toEqual({ none: true, canWatch: false });
});

// ------------------------------------------------------------ "Your recap is ready"

/** I end it myself: Twitch says so once OBS has stopped. */
const iStop = async (world: World): Promise<void> => {
  if (!world.obs.it.running) await world.obs.opens();
  await world.goOffline();
};
When('I press "Stop Streaming" in OBS', iStop);
/** OBS says so at once. Twitch does in its own time, which a story says by itself. */
When('I press "Start Streaming" in OBS', async (world: World) => {
  if (!world.obs.it.running) await world.obs.opens();
  await world.obs.does((obs) => obs.setStreaming(true));
  await world.moment();
});
When("my recap is ready", async (world: World) => {
  await world.goLive(20 * MINUTE);
  await iStop(world);
  expect((await all(world)).ready).not.toBeNull();
});
/** Not the same one again: that one can't come back any more. */
When("my next stream starts", async (world: World) => {
  await world.time.leap(11 * MINUTE);
  await world.goLive();
});
for (const [words, says] of [
  ["Studio Home says {string}", true],
  ["Studio Home doesn't say {string}", false],
] as const)
  Core.Then(words, async (world: World, line: string) => {
    if (line !== "Your recap is ready") throw new Error(`Say when Studio Home says "${line}", in steps/show/recaps.ts`);
    expect((await all(world)).ready !== null).toBe(says);
  });
/** The page opens at the newest one, and to look at it is to have seen it. */
const looksAt = (world: World): Promise<void> => world.does(async (client) => client.request("recaps.seen", { id: (await recap(world)).id }));
Core.When("I open the Recaps page", looksAt);
Core.When('I press "Dismiss" on the recap\'s message', looksAt);

// ------------------------------------------------------------ to Discord, and away

Given("Discord gets each recap by itself, 10 minutes after the stream", async (world: World) => {
  await world.discord.isConnected();
  await (await world.client()).request("discord.save", { post: { post: "recap", on: true } });
});
When("I post the recap to Discord", (world: World) => world.does(async (client) => client.request("recaps.postToDiscord", { id: (await recap(world)).id })));
When("I delete the newest recap", (world: World) => world.does(async (client) => client.request("recaps.remove", { id: (await recap(world)).id })));
