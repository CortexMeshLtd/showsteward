/** My chat: who says what in it, who is there, what I and ShowSteward say, and the modes it is in on Twitch (run/twitch-world.ts). */
import { expect } from "vitest";
import { WATCH_EVERY_MINUTES } from "../../../../packages/protocol/src/index.js";
import { aSwitch } from "../../run/by-name.js";
import { lineOf } from "../../run/chat-line.js";
import { personCalled, type Person } from "../../run/people.js";
import { aColumn } from "../../run/seeing.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

aSwitch(
  "Family friendly",
  async (client) => (await client.request("chatFilters.get", {})).family.on,
  (client, on) => client.request("chatFilters.setFamily", { on }),
);

/** Who a table names: "Kettle_Kat", "my own account", "my bot account", "a viewer in OtherStreamer's chat". */
async function speaker(world: World, name: string): Promise<{ who: Person; from?: Person }> {
  if (name === "my own account") return { who: world.onTwitch.me };
  if (name === "my bot account") return { who: await world.onTwitch.hasBot() };
  // What it says there comes back to it as a line of the account it says it with.
  if (name === "ShowSteward") return { who: world.onTwitch.bot ?? world.onTwitch.me };
  const [, from] = /^a viewer in (\w+)'s chat$/.exec(name) ?? [];
  return from ? { who: personCalled("their_viewer"), from: personCalled(from) } : { who: personCalled(name) };
}
/** The colours a scenario says somebody has for their name. */
const NAME_COLOURS: Record<string, string> = { "pale yellow": "#FFF59D", "pale pink": "#FFC1E3", "pale green": "#B9F6CA", "pale blue": "#B3E5FC" };
function colourCalled(words: string): string {
  const colour = NAME_COLOURS[words];
  if (!colour) throw new Error(`Say what "${words}" is, in steps/shared/chat.ts`);
  return colour;
}
/** What Twitch, or ShowSteward, does with a line at once. */
const BUT: Record<string, (world: World, who: Person, text: string) => Promise<void>> = {
  "AutoMod holds it": (world, who, text) => world.onTwitch.holds(who, text),
  "Held for me to check": (world, who, text) => world.onTwitch.holds(who, text),
  "Deleted by a moderator": async (world, who, text) => {
    await world.says(who, text);
    await world.onTwitch.isDeleted(world.onTwitch.lastLineOf(who));
  },
  "it is in shared chat, which I have hidden": async (world, who, text) => {
    await (await world.client()).request("chat.setShowOthers", { show: false });
    await world.onTwitch.shares([who], null);
    await world.onTwitch.says(who, text, who);
  },
  // The filter for links, as a line with one is easily told from the rest.
  "Caught by a chat filter": async (world, who, text) => {
    await (await world.client()).request("chatFilters.save", { links: { on: true }, sayWhy: "never" });
    await world.says(who, text);
  },
};
/** What somebody is by their badges already. */
const MARKS = ["vip", "mod", "you", ""];
const chat = async (world: World, { rows }: Under): Promise<void> => {
  for (const { who: name = "", says = "", but, "what became of it": became, marked = "", "name on Twitch": colour } of rows) {
    const { who, from } = await speaker(world, name);
    if (colour) world.onTwitch.of(who).colour = colourCalled(colour);
    const what = but || became || (marked === "removed" ? "Deleted by a moderator" : "");
    if (!what && !MARKS.includes(marked)) throw new Error(`Say how somebody's line comes to be marked "${marked}", in steps/shared/chat.ts`);
    if (!what) await world.onTwitch.says(who, says, from);
    else if (BUT[what]) await BUT[what](world, who, says);
    else throw new Error(`Say what "${what}" is of a line in chat, in steps/shared/chat.ts. There are: ${Object.keys(BUT).join(" · ")}`);
  }
};
When("these people chat:", chat);
When("these people chatted:", chat);
When("{who} says/said {string} in chat {int} times", async (world: World, who: Person, text: string, count: number) => {
  for (let i = 0; i < count; i++) await world.says(who, text);
});
When("{who} says/said {string} in {who}'s chat", (world: World, who: Person, text: string, whose: Person) => world.onTwitch.says(who, text, whose));
When("{int} people say/said {string} in chat", async (world: World, count: number, text: string) => {
  for (let i = 1; i <= count; i++) await world.says(personCalled(`viewer_${i}`), text);
});

// ------------------------------------------------------------ what I and ShowSteward say

/** Said to nobody else, in a rehearsal; on Twitch as well, on a stream. */
at("core").Then("the Chat panel says {string} {int} time(s)", async (world: World, words: string, times: number) => {
  const client = await world.client();
  await world.time.settle();
  const said = (await client.request("chat.getLog", {})).entries.map(({ text }) => text);
  if (said.filter((one) => one === words).length !== times) throw new Error(`The Chat panel says:\n  ${said.join("\n  ") || "nothing"}`);
});

at("core").Then("the Chat panel says {string}", async (world: World, words: string) => {
  await world.time.settle();
  const { entries } = await (await world.client()).request("chat.getLog", {});
  const lines = entries.map(lineOf).map(({ who, says }) => `${who} ${says}`);
  if (!lines.some((line) => line.includes(words))) throw new Error(`The Chat panel says:\n  ${lines.join("\n  ") || "nothing"}`);
});

/** Typed in ShowSteward's own chat box. */
When("I say {string} in chat", async (world: World, text: string) => {
  let refused: string | null = null;
  await world.does(async (client) => {
    const answer = await client.request("chat.send", { text });
    for (const id of answer.messageIds) world.onTwitch.typed.add(id);
    if (!answer.ok) refused = answer.reason;
  });
  if (refused !== null) world.answered = [refused];
});
Then("ShowSteward has said {string} in chat {int} time(s)", async (world: World, text: string, count: number) => {
  await world.core();
  // Longer than an answer takes, and what is said as the stream starts: one too many would show as well.
  await world.time.advance(1_000);
  const said = world.onTwitch.said("the beginning");
  if (said.filter((one) => one === text).length !== count) throw new Error(`What was said in chat is: ${said.join(" · ") || "nothing"}`);
});
/** All of it since I last looked, in its order: one of them can have quotation marks. */
Then("ShowSteward says in chat:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  expect(world.saidInChat().map((words) => ({ words }))).toEqual(rows);
});
/** The rest of it changes with the day, or isn't what the scenario is about. Twitch may take a few seconds over what it answers with. */
Then("ShowSteward's answer in chat begins {string}", async (world: World, words: string) => {
  const before = world.saidInChat();
  if (before.length === 0) await world.time.sees(() => expect(world.saidLately()).not.toHaveLength(0), 250, 10_000);
  const said = before.length > 0 ? before : world.saidInChat();
  if (said.length !== 1 || !said[0]!.startsWith(words)) throw new Error(`It says: ${said.join(" · ") || "nothing"}`);
});
Then("ShowSteward doesn't say {string} in chat", async (world: World, text: string) => {
  await world.core();
  // Longer than an answer takes.
  await world.time.advance(1_000);
  const said = world.onTwitch.said("then").filter((one) => one.includes(text));
  if (said.length > 0) throw new Error(`ShowSteward says "${text}" in chat: ${said.join(" · ")}`);
  // Looked at now: what is said next is said after it.
  world.saidInChat();
});

// ------------------------------------------------------------ who is there

const yes = (said: string | undefined): boolean => said === "yes";
/** "10 minutes" of my stream: whoever was there longest came first. ShowSteward counts them five at a time, by a clock of its own. */
async function watched(world: World, rows: Under["rows"]): Promise<void> {
  const all = rows.flatMap(({ who = "", "has watched for": said }) =>
    said ? [{ who: personCalled(who), minutes: Number(/^(\d+) minutes?$/.exec(said)![1]) }] : [],
  );
  if (all.length === 0) return;
  const odd = all.find(({ minutes }) => minutes % WATCH_EVERY_MINUTES !== 0);
  if (odd) throw new Error(`Watch time is counted in fives, and ${odd.minutes} minutes isn't`);
  for (const { who } of all) world.onTwitch.of(who).here = false;
  const longest = Math.max(...all.map(({ minutes }) => minutes));
  await world.time.advance(60_000);
  for (let left = longest; left > 0; left--) {
    for (const { who, minutes } of all) if (minutes >= left) world.onTwitch.of(who).here = true;
    await world.time.advance(60_000);
  }
  const client = await world.client();
  for (const { who, minutes } of all) {
    const { person } = await client.request("regulars.person", { id: who.id });
    // Nothing is kept of me, nor of a bot.
    if (person) expect({ who: who.name, minutes: person.streamMinutes }).toEqual({ who: who.name, minutes });
  }
}
Given("these people are in my chat:", async (world: World, { rows }: Under) => {
  for (const { who: name = "", "follows me": follows, subscribes, "messages this stream": lines, ...rest } of rows) {
    const more = Object.keys(rest).find((heading) => !["has chatted", "has watched for"].includes(heading));
    if (more !== undefined) throw new Error(`Say what "${more}" is of somebody in my chat, in steps/shared/chat.ts`);
    const { who } = await speaker(world, name);
    const standing = world.onTwitch.of(who);
    standing.here = true;
    if (follows !== undefined) standing.follows = yes(follows);
    if (subscribes !== undefined) standing.badges[yes(subscribes) ? "add" : "delete"]("subscriber");
    if (rest["has chatted"] !== undefined && yes(rest["has chatted"])) await world.says(who, "hello");
    for (let i = 0; i < Number(lines ?? 0); i++) await world.says(who, `line ${i + 1}`);
  }
  await watched(world, rows);
});
Given("{who} is in my chat", (world: World, who: Person) => void (world.onTwitch.of(who).here = true));
Given("{int} people are in my chat", (world: World, count: number) => void (world.onTwitch.crowd = count));
Given("{who} isn't banned", (world: World, who: Person) => expect(world.onTwitch.isBanned(who)).toBe(false));
Then("{who} {is} banned", async (world: World, who: Person, is: boolean) => {
  await world.time.settle();
  expect({ [who.name]: world.onTwitch.isBanned(who) }).toEqual({ [who.name]: is });
});

// ------------------------------------------------------------ its modes, as they are on Twitch

const mode = (world: World, name: string): { mode: string; is: string } => ({ mode: name, is: world.onTwitch.mode(name) });
Given("in my chat, {string} is {switch}", (world: World, name: string, on: boolean) => world.onTwitch.setMode(name, on ? "on" : "off"));
Given("in my chat, {string} is set to {string}", (world: World, name: string, to: string) => world.onTwitch.setMode(name, to));
Then("in my chat, {string} is {switch}", async (world: World, name: string, on: boolean) => {
  await world.time.settle();
  const now = mode(world, name);
  expect({ ...now, is: now.is === "off" ? "off" : "on" }).toEqual({ mode: name, is: on ? "on" : "off" });
});
Then("in my chat, {string} is set to {string}", async (world: World, name: string, to: string) => {
  // ShowSteward has to hear from Twitch first when it has only just started.
  await world.time.sees(() => expect(mode(world, name)).toEqual({ mode: name, is: to }), 1_000, 5_000);
});

// ------------------------------------------------------------ the Chat on my overlay

/** Its lines, without the badges beside a name. */
for (const heading of ["who", "name"]) aColumn(heading, ({ it }) => String(it.texts?.name ?? ""), "chat");
for (const heading of ["line", "message"]) aColumn(heading, ({ it }) => String(it.texts?.message ?? ""), "chat");
