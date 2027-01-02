/**
 * What is in a rule or a command, by the words scenarios have for it: what starts it, what it looks at first, and the steps every
 * part has a use for. A step that is one part's own (OBS, lights, the music) is said there: aStep in run/rules-world.ts.
 */
import { eventWords, PAID_AGAIN_WORDS, SERVICE_CHOICES, WEEK_DAYS } from "../../../../apps/desktop/src/renderer/rules/rule-words.js";
import {
  AD_BREAK_SOON_EVENT,
  AD_WARNING_SECONDS,
  BUILTIN_REWARD_EVENT,
  DISCORD_PING_WORDS,
  DISCORD_PINGS,
  DONATION_EVENTS,
  EVERY_DAY,
  POINTS_TAKE_ACTION,
  TWITCH_BUILTIN_REWARD_WORDS,
  TWITCH_BUILTIN_REWARDS,
  type AmountField,
  type Condition,
  type Trigger,
} from "../../../../packages/protocol/src/index.js";
import {
  aCheck,
  actionStep,
  anyTrigger,
  aStep,
  aTrigger,
  checkOf,
  inARule,
  stepOf,
  triggerOf,
  whole,
  type RulePart,
  type Running,
  type Whole,
} from "../../run/rules-world.js";
import type { World } from "../../run/world.js";
import { soundCalled } from "./alerts.js";
import { msOf } from "./words.js";

// ------------------------------------------------------------ what starts it

for (const heading of ["Trigger", "When", "When it runs", "Starts when", "Starts from", "Starts on", "Runs when"]) {
  inARule(heading, triggerOf);
  // "when" by itself is when a song plays (music/rules.ts).
  if (heading !== "When") inARule(heading.toLowerCase(), triggerOf);
}
const starts = (trigger: Trigger, ...checks: Condition[]): RulePart => ({ triggers: [trigger], ...(checks.length > 0 ? { checks } : {}) });
const typed = (name: string): RulePart => starts({ event: "chat.command", command: { name, aliases: [] } });
aTrigger(/^(?:Someone|Somebody|I) types? "?!(\w+)"?$/i, (_world, name) => typed(name));
aTrigger(/^(?:Someone|Somebody|I) says? "!(\w+)"$/i, (_world, name) => typed(name));
aTrigger(/^(?:my hotkey|I run it)$/, () => starts({ event: "manual.fired" }));
aTrigger(/^A new follower$/, () => starts({ event: "twitch.follow" }));
aTrigger(/^A viewer buys a wishlist gift$/, () => starts({ event: DONATION_EVENTS["wishlist-gift"] }));
aTrigger(/^A viewer chips in for a gift$/, () => starts({ event: DONATION_EVENTS["wishlist-chip-in"] }));
aTrigger(/^A wishlist gift is fully funded$/, () => starts({ event: DONATION_EVENTS["wishlist-funded"] }));
aTrigger(/^A donation$/, () => starts({ event: DONATION_EVENTS.donation }));
aTrigger(/^A member pays again$/, () => starts({ event: DONATION_EVENTS.membership, paid: "again" }));

const daily = (time: string, days: number[]): RulePart =>
  starts({ event: "timer.fired", timer: { intervalSeconds: 600, atStreamStart: false, startDelaySeconds: 0, mode: "daily", time, days } });
const WEEKDAYS = [1, 2, 3, 4, 5];
aTrigger(/^Every day at (\d\d:\d\d)$/, (_world, time) => daily(time, [...EVERY_DAY]));
aTrigger(/^On weekdays at (\d\d:\d\d)$/, (_world, time) => daily(time, WEEKDAYS));
aTrigger(/^At (\d\d:\d\d), with no days chosen$/, (_world, time) => daily(time, []));
aTrigger(/^On (\w+day) at (\d\d:\d\d)$/, (_world, day, time) => daily(time, [WEEK_DAYS.find(({ long }) => long === day)!.day]));
aTrigger(/^Every (\d+ (?:second|minute|hour)s?)$/, (_world, time) =>
  starts({ event: "timer.fired", timer: { intervalSeconds: msOf(time) / 1_000, atStreamStart: false, startDelaySeconds: 0 } }),
);
aTrigger(/^Once, today at (\d\d:\d\d)$/, (world, time) => {
  const today = new Date(world.time.now());
  const two = (n: number): string => String(n).padStart(2, "0");
  const date = `${today.getFullYear()}-${two(today.getMonth() + 1)}-${two(today.getDate())}`;
  return starts({ event: "timer.fired", timer: { intervalSeconds: 600, atStreamStart: false, startDelaySeconds: 0, mode: "once", time: time, date } });
});

aTrigger(/^A channel point reward is redeemed: (.+)$/, async (world, title) => {
  await world.core();
  const reward = [...world.rewards.rewards.values()].find((one) => one.title === title) ?? world.rewards.addOther({ title: title, cost: 100 });
  return starts({ event: "twitch.reward.redeemed", reward: { id: reward.id } });
});
aTrigger(/^Someone uses one of Twitch's own rewards: "(.+)"$/, (_world, which) => {
  if (which === "Any of them") return starts({ event: BUILTIN_REWARD_EVENT });
  const builtin = TWITCH_BUILTIN_REWARDS.find((one) => TWITCH_BUILTIN_REWARD_WORDS[one] === which);
  if (!builtin) throw new Error(`Twitch has no reward "${which}" of its own`);
  return starts({ event: BUILTIN_REWARD_EVENT, builtin });
});
const onScene = (scene: string): RulePart => starts({ event: "obs.scene.changed" }, { kind: "obsScene", scenes: [scene], is: true });
aTrigger(/^(?:My|The)(?: OBS)? scene changes to "(.+)"$/, (_world, scene) => onScene(scene));
aTrigger(/^(?:The|My) OBS scene changes$/, () => starts({ event: "obs.scene.changed" }));
aTrigger(/^OBS switches to (?:the )?scene "?(.+?)"?$/, (_world, scene) => onScene(scene));
aTrigger(/^OBS starts streaming$/, () => starts({ event: "obs.stream.started" }));
aTrigger(/^OBS stops streaming$/, () => starts({ event: "obs.stream.stopped" }));
aTrigger(/^The title or category changes: (Title|Category)$/, (_world, watch) =>
  starts({ event: "twitch.channel.updated", watch: watch.toLowerCase() as "title" | "category" }),
);
aTrigger(/^An ad break is (\d+ \w+) away$/, (_world, time) => starts({ event: AD_BREAK_SOON_EVENT, before: msOf(time) / 1_000 }));
aTrigger(/^An ad break is about to start$/, () => starts({ event: AD_BREAK_SOON_EVENT, before: AD_WARNING_SECONDS.start }));

/** The rule page's own words for it, as I would say them: "Somebody raids me" is its "Someone raids you". */
const plain = (words: string): string =>
  words
    .toLowerCase()
    .replace(/^somebody\b/, "someone")
    .replace(/\bme$/, "you")
    .replace(/^my obs scene\b/, "the obs scene")
    .replace(/^my stream starts$/, "the stream goes live")
    .replace(/^my stream ends$/, "the stream ends");
anyTrigger(async (world, said) => {
  const { events } = await (await world.client()).request("rules.catalogue", {});
  const labels = { events: new Map(events.map(({ type, label }) => [type, label])) };
  if (plain(said) === plain(PAID_AGAIN_WORDS)) return starts({ event: DONATION_EVENTS.membership, paid: "again" });
  const found = events.find(({ type }) => plain(eventWords(type, labels)) === plain(said));
  if (found) return starts({ event: found.type });
  throw new Error(`Nothing starts a rule by the words "${said}". There are:\n  ${events.map(({ type }) => eventWords(type, labels)).join("\n  ")}`);
});

/** A row about the trigger above it. */
const aboutTrigger = (change: (trigger: Trigger) => Trigger): RulePart => ({
  about: (all: Whole) => {
    const last = all.triggers?.pop();
    if (!last) throw new Error("There is no trigger above it for this to be about");
    all.triggers!.push(change(last));
  },
});
inARule("From", (_world, is) => {
  const from = SERVICE_CHOICES.find(({ label }) => label === is);
  if (!from) throw new Error(`"${is}" is no donation service. There are: ${SERVICE_CHOICES.map(({ label }) => label).join(" · ")}`);
  return aboutTrigger((trigger) => ({ ...trigger, from: from.value || undefined }));
});
inARule("How many seconds before the ad", (_world, is) => aboutTrigger((trigger) => ({ ...trigger, before: Number(is) })));

// ------------------------------------------------------------ what it looks at first

for (const heading of ["Check", "check"]) inARule(heading, async (world, is) => ({ checks: [await checkOf(world, is)] }));
for (const [heading, mode] of [
  ["Check, all of these", "all"],
  ["Check, any of these", "any"],
  ["Check, none of these", "none"],
] as const)
  inARule(heading, async (world, is) => ({ group: { mode, checks: [await checkOf(world, is)] } }));
const MODES: Record<string, NonNullable<Running["checksMode"]>> = { "All of these": "all", "Any of these": "any", "None of these": "none" };
inARule("Checks", (_world, is) => ({ running: { checksMode: oneOf(MODES, is) } }));

function oneOf<T>(all: Record<string, T>, is: string): T {
  if (!Object.hasOwn(all, is)) throw new Error(`It is one of "${Object.keys(all).join('", "')}", and never "${is}"`);
  return all[is]!;
}

aCheck(/^The stream is live$/, () => ({ kind: "live", when: "live" }));
aCheck(/^The stream is offline$/, () => ({ kind: "live", when: "offline" }));
aCheck(/^(?:It is their f|F)irst time in your chat$/, () => ({ kind: "firstTimeChatter" }));
aCheck(/^It is the viewer's first message this stream$/, () => ({ kind: "firstChat" }));
aCheck(/^At most once every (\d+ \w+?)( for each viewer)?$/, (_world, time, each) => ({
  kind: "cooldown",
  per: each ? "user" : "rule",
  seconds: msOf(time) / 1_000,
  key: null,
  bypass: [],
}));
aCheck(/^The time is between (\d\d:\d\d) and (\d\d:\d\d)$/, (_world, from, to) => ({ kind: "timeOfDay", from: from, to: to }));
aCheck(/^The OBS scene is (not )?"(.+)"$/, (_world, not, scene) => ({ kind: "obsScene", scenes: [scene], is: !not }));
const SAYS = {
  "is exactly": "exact",
  is: "exact",
  "starts with": "startsWith",
  contains: "contains",
  "has the word": "word",
  "matches the pattern": "pattern",
} as const;
aCheck(new RegExp(`^The message (${Object.keys(SAYS).join("|")}) "(.*)"$`), (_world, how, value) => ({
  kind: "text",
  field: "message",
  mode: SAYS[how as keyof typeof SAYS],
  value: value,
  caseSensitive: false,
}));

/** The viewer is a sub, VIP or mod: any one of those named, or one with a role of mine. */
const ROLES = { sub: "subscriber", VIP: "vip", mod: "moderator", follower: "follower" } as const;
aCheck(/^The viewer is an? ((?:sub|VIP|mod|follower)(?:(?:, | or )(?:sub|VIP|mod|follower))*)$/, (_world, who) => ({
  kind: "role",
  anyOf: who.split(/, | or /).map((one) => ROLES[one as keyof typeof ROLES]),
  minTier: null,
  ifFollowerUnknown: "deny",
}));
/** A role of my own by its name, or the error that there is none: whoever has it is somebody else's to say. */
export async function roleCalled(world: World, name: string): Promise<string> {
  const { roles } = await (await world.client()).request("regulars.get", {});
  const role = roles.find((one) => one.name === name);
  if (role) return role.id;
  throw new Error(`I have no role "${name}". There are: ${roles.map((one) => one.name).join(" · ") || "none"}`);
}
aCheck(/^The viewer has ([^"]+)$/, async (world, name) => ({
  kind: "role",
  anyOf: [],
  minTier: null,
  ifFollowerUnknown: "deny",
  ownRoles: [await roleCalled(world, name)],
}));

const AMOUNTS: Record<string, AmountField> = {
  "The donation is": "amount",
  "The viewers are": "viewers",
  "The bits are": "bits",
  "The months are": "months",
  "The number of subs is": "count",
};
const CURRENCIES: Record<string, string> = { "£": "GBP", US$: "USD", "€": "EUR" };
aCheck(new RegExp(`^(${Object.keys(AMOUNTS).join("|")}) (£|US\\$|€)?([\\d,.]+) or more$`), (_world, what, money, amount) => ({
  kind: "amount",
  field: AMOUNTS[what]!,
  min: Number(amount.replaceAll(",", "")),
  max: null,
  currency: money ? CURRENCIES[money]! : null,
}));

// ------------------------------------------------------------ how it runs

inARule("If it's triggered again while it is still running", (_world, is) => ({
  running: { whileRunning: oneOf({ "Wait its turn": "queue", "Run alongside": "parallel", "Ignore the new one": "ignore" } as const, is) },
}));
inARule("Who gets pinged", (_world, is) => ({
  about: ({ steps = [] }) => {
    const post = steps.at(-1);
    if (post?.type !== "action" || post.action !== "discord.post") throw new Error('Say "Post to Discord" on the row before "Who gets pinged"');
    const ping = DISCORD_PINGS.find((one) => DISCORD_PING_WORDS[one].replace(/ \(.*\)$/, "") === is);
    if (!ping) throw new Error(`Nobody called "${is}" can be pinged. There are: ${Object.values(DISCORD_PING_WORDS).join(" · ")}`);
    post.params = { ...post.params, ping };
  },
}));
aStep(/^Switch scene to "(.+)"$/, (_world, scene) => actionStep("obs.switch-scene", { scene }));
aStep(/^(Show|Hide) the source "(.+)" in "(.+)" for (\d+) minutes?$/, (_world, does, source, scene, minutes) =>
  actionStep("obs.set-source-visible", { scene, source, visible: does === "Show", forMs: Number(minutes) * 60_000 }),
);
aStep(/^Shout out a channel: "?\{user\}"?$/, () => actionStep("twitch.shoutout", { who: "viewer" }));
aStep(/^Shout out a channel: "(\w+)"$/, (_world, channel) => actionStep("twitch.shoutout", { who: "channel", channel }));
aStep(/^Start a poll: "(.+)"$/, (_world, question) => actionStep("twitch.poll.start", { question, choices: ["Yes", "No"], seconds: 60 }));
aStep(/^Set the stream title: "(.+)"$/, (_world, title) => actionStep("twitch.set-title", { title }));
aStep(/^Make a clip$/, () => actionStep("twitch.clip", {}));
aStep(/^Add a stream marker$/, () => actionStep("twitch.marker", {}));
inARule("If an action fails", (_world, is) => ({
  running: { stopOnError: oneOf({ "Stop the rule": true, "Carry on": false, "Carry on with the rest": false }, is) },
}));
const YES = { yes: true, on: true, no: false, off: false };
inARule("On", (_world, is) => ({ running: { enabled: oneOf(YES, is) } }));
inARule("switched", (_world, is) => ({ running: { enabled: oneOf(YES, is) } }));
for (const alert of ["Follow", "Subscription", "Resub", "Gift", "Cheer", "Raid", "Donation", "Membership"])
  inARule(`Also play the normal ${alert} alert`, (_world, is) => ({ running: { alsoPlayAlert: oneOf(YES, is) } }));

// ------------------------------------------------------------ steps

for (const heading of ["Step", "step", "Step 1", "step 1", "Step 2", "Step 3", "Does", "does", "Do", "Then", "What it does"])
  inARule(heading, async (world, is) => {
    const many = /^sends (\d+) chat messages$/.exec(is);
    if (many) return { steps: Array.from({ length: Number(many[1]) }, (_, i) => say(`Message ${i + 1}`)) };
    return { steps: [await stepOf(world, is)] };
  });

const say = (text: string) => actionStep("chat.send", { text });
aStep(/^replies "([^]*)"$/, (_world, text) => actionStep("chat.command-reply", { text: text }));
aStep(/^replies with (\d+) characters$/, (_world, many) => actionStep("chat.command-reply", { text: "a".repeat(Number(many)) }));
aStep(/^Switch OBS scene: ([^]*)$/, async (world, scene) => {
  await world.obs.hasScene(scene);
  return actionStep("obs.switch-scene", { scene });
});
aStep(/^Send a chat message: "([^]*)"$/, (_world, text) => say(text));
aStep(/^Send a chat message: ([^]*)$/, (_world, text) => say(text));
aStep(/^Welcome the last raid$/, () => actionStep("raid.welcome", {}));
aStep(/^Send a chat message$/, () => actionStep("chat.send", {}));
aStep(/^[Ss]ays? "([^]*)"(?: in chat)?$/, (_world, text) => say(text));
aStep(/^[Ss]ays? in chat: ([^]*)$/, (_world, text) => say(text));
aStep(/^Reply in chat: "([^]*)"$/, (_world, text) => actionStep("chat.command-reply", { text }));
aStep(/^Reply in chat: ([^]*)$/, (_world, text) => actionStep("chat.command-reply", { text }));
aStep(/^Take (\d+) (.+) from \{user\}$/, async (world, amount, name) => {
  const { currencies } = await (await world.client()).request("points.get", {});
  const currency = currencies.find((one) => one.name === name);
  if (!currency) throw new Error(`Viewers have no "${name}". They have: ${currencies.map((one) => one.name).join(" · ")}`);
  return actionStep(POINTS_TAKE_ACTION, { on: true, amount: Number(amount), currency: currency.id, short: "" });
});
aStep(/^Wait:? (\d+(?:\.\d+)? \w+)$/, (_world, time) => ({ type: "wait", ms: msOf(time) }));

/** What is read aloud, in my usual voice: what they wrote, or words of my own. */
export const reads = (said: string) => {
  const theirs = ["Their message", "What they typed", "the message"].includes(said);
  return { voice: null, speed: 1, volume: 1, read: theirs ? ("message" as const) : ("words" as const), text: theirs ? "" : said };
};
aStep(/^Read aloud: "([^]*)"$/, (_world, text) => actionStep("read-aloud", reads(text)));
aStep(/^Read aloud: ([^]*)$/, (_world, text) => actionStep("read-aloud", reads(text)));
aStep(/^Read "([^]*)" aloud$/, (_world, text) => actionStep("read-aloud", reads(text)));
aStep(/^Hide the whole overlay$/, () => actionStep("overlay.widget.show", { widget: "*", to: "off" }));
aStep(/^Read the message aloud$/, () => actionStep("read-aloud", reads("Their message")));

const counts = (op: "add" | "subtract", counter: string) => actionStep(`counter.${op}`, { counter });
aStep(/^Add to a counter: "(.+)"$/, async (world, name) => counts("add", (await world.counters.now(name)).id));
aStep(/^Take away from a counter: "(.+)"$/, async (world, name) => counts("subtract", (await world.counters.now(name)).id));

/** Another rule of mine by its name, or a command: "!back". */
const runs = async (world: World, name: string) =>
  actionStep("rule.run", { rule: (name.startsWith("!") ? await world.commands.now(name) : await world.rules.now(name)).id, wait: true });
aStep(/^Run (?:a )?rule: "?([^"]+)"?$/, (world, name) => runs(world, name));
aStep(/^Run "(.+)"$/, (world, name) => runs(world, name));

const plays = async (world: World, name: string, percent = "100") =>
  actionStep("sound.play", { sound: await soundCalled(world, name), volume: Number(percent) / 100 });
aStep(/^Play a sound(?: on its own)?: "?([^"]+?)"?(?:, at (\d+)% volume)?$/, (world, name, percent) => plays(world, name, percent));
aStep(/^Play the sound "(.+)"$/, (world, name) => plays(world, name));
aStep(/^Posts? to Discord: "?([^]*?)"?$/, (_world, words) => {
  const { params } = whole(actionStep("discord.post", {})) as { params: object };
  return actionStep("discord.post", { ...params, words });
});
