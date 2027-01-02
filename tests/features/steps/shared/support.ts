/** What people do for my channel on Twitch, besides following and subscribing (stream.ts): cheers, gifts, raids, hype trains. */
import { TWITCH_POWER_UP_WORDS, TWITCH_POWER_UPS } from "../../../../packages/protocol/src/index.js";
import { ME, PEOPLE, type Person } from "../../run/people.js";
import { When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const as = (who: Person, before = ""): Record<string, string> => ({
  [`${before}user_id`]: who.id,
  [`${before}user_login`]: who.login,
  [`${before}user_name`]: who.name,
});
/** Who gifts without their name. */
const nameless = new WeakMap<World, Set<Person>>();
export const withoutName = (world: World, who: Person): void => void nameless.set(world, (nameless.get(world) ?? new Set()).add(who));
/** Twitch's chat says these as well, some of them only there. */
let notices = 0;
export const chatNotice = (world: World, who: Person, notice: string, about: Record<string, unknown>, text = ""): Promise<void> =>
  world.happens("channel.chat.notification", {
    ...as(who, "chatter_"),
    chatter_is_anonymous: false,
    color: "",
    badges: [],
    system_message: "",
    message_id: `notice-${++notices}`,
    message: { text, fragments: text ? [{ type: "text", text, cheermote: null, emote: null, mention: null }] : [] },
    notice_type: notice,
    ...about,
  });

/** Whom Twitch sends in place of somebody who doesn't say who they are. */
export const nobody: Person = { id: "407665396", login: "ananonymouscheerer", name: "AnAnonymousCheerer", badges: [] };
/** Twitch puts the bits in front of the words: "Cheer100 nice build". */
export const cheers = (world: World, who: Person, bits: number, words = ""): Promise<void> => bitsUsed(world, who, bits, words);
/** For one of Twitch's Power-ups, or as a cheer. */
const bitsUsed = (world: World, who: Person, bits: number, words = "", powerUp: string | null = null): Promise<void> => {
  if (powerUp !== null)
    return world.happens("channel.bits.use", {
      ...{ ...as(who), bits, type: "power_up", message: { text: words, fragments: [] } },
      ...{ power_up: { type: powerUp, emote: null, message_effect_id: null }, custom_power_up: null },
    });
  const cheer = { type: "cheermote", text: `Cheer${bits}`, cheermote: { prefix: "cheer", bits, tier: 1 }, emote: null, mention: null };
  const text = { type: "text", text: ` ${words}`, cheermote: null, emote: null, mention: null };
  return world.happens("channel.bits.use", {
    ...as(who),
    bits,
    type: "cheer",
    message: { text: words ? `Cheer${bits} ${words}` : `Cheer${bits}`, fragments: words ? [cheer, text] : [cheer] },
    power_up: null,
    custom_power_up: null,
  });
};
When("{who} cheers/cheered {int} bit(s)", (world: World, who: Person, bits: number) => cheers(world, who, bits));
When("{who} cheers/cheered {int} bit(s) with {string}", cheers);
When("{who} spends/spent {int} bit(s) on a Power-up", (world: World, who: Person, bits: number) => bitsUsed(world, who, bits, "", "celebration"));
When("somebody cheers/cheered {int} bit(s)", (world: World, bits: number) => cheers(world, nobody, bits));
When("somebody gifts/gifted {int} sub(s)", async (world: World, total: number) => {
  await world.happens("channel.subscription.gift", {
    ...{ user_id: null, user_login: null, user_name: null, total, tier: "1000", cumulative_total: null, is_anonymous: true },
  });
  for (const one of LUCKY.slice(0, total)) await isGiven(world, one);
});

/** One of Twitch's own Power-ups, by the name Twitch gives it. */
export const usesPowerUp = (world: World, who: Person, name: string, bits: number): Promise<void> => {
  const type = TWITCH_POWER_UPS.find((one) => TWITCH_POWER_UP_WORDS[one] === name);
  if (!type) throw new Error(`Twitch has no Power-up "${name}". It has: ${Object.values(TWITCH_POWER_UP_WORDS).join(" · ")}`);
  return world.happens("channel.bits.use", {
    ...as(who),
    bits,
    type: "power_up",
    message: { text: "", fragments: [] },
    power_up: { type, emote: null, message_effect_id: null },
    custom_power_up: null,
  });
};
When("{who} uses/used the Power-up {string} for {int} bits", usesPowerUp);

export const raids = (world: World, who: Person, viewers: number): Promise<void> =>
  world.happens("channel.raid", { ...as(who, "from_broadcaster_"), ...as(ME, "to_broadcaster_"), viewers });
When("{who} raids/raided me with {int} viewer(s)", raids);

/** Nobody a scenario names gets them, unless it says who. */
const LUCKY = Array.from({ length: 100 }, (_, i): Person => ({ id: String(8_001 + i), login: `lucky_${i + 1}`, name: `Lucky_${i + 1}`, badges: [] }));
/** Who Twitch's chat says it is, when they don't want to be known. */
const ANONYMOUS: Person = { id: "274598607", login: "ananonymousgifter", name: "AnAnonymousGifter", badges: [] };
export const isGiven = (world: World, who: Person): Promise<void> => world.happens("channel.subscribe", { ...as(who), tier: "1000", is_gift: true });
const isHidden = (world: World, who: Person): boolean => nameless.get(world)?.has(who) ?? false;
/** Who gives and how many, and not yet who gets them. */
export const giftIsTold = (world: World, who: Person, count: number): Promise<void> =>
  world.happens("channel.subscription.gift", {
    ...as(who),
    total: count,
    tier: "1000",
    cumulative_total: count,
    is_anonymous: false,
    ...(isHidden(world, who) ? { user_id: null, user_login: null, user_name: null, cumulative_total: null, is_anonymous: true } : {}),
  });
let batches = 0;
/** One lot of them, and then each on its own, as Twitch tells it. */
export async function gifts(
  world: World,
  who: Person,
  count: number,
  to: readonly Person[] = LUCKY.slice(0, count),
  byLuck = to[0]!.id === "8001",
): Promise<void> {
  const hidden = isHidden(world, who);
  await giftIsTold(world, who, count);
  const chatter = hidden ? { chatter_user_id: null, chatter_user_login: null, chatter_user_name: null, chatter_is_anonymous: true } : {};
  const batch = byLuck || count > 1 ? `gift-${++batches}` : null;
  if (batch)
    await chatNotice(world, who, "community_sub_gift", {
      ...chatter,
      community_sub_gift: { id: batch, total: count, sub_tier: "1000", cumulative_total: count },
    });
  for (const one of to) {
    const sub = { duration_months: 1, sub_tier: "1000", recipient_user_id: one.id, recipient_user_login: one.login, recipient_user_name: one.name };
    await chatNotice(world, who, "sub_gift", { ...chatter, sub_gift: { ...sub, cumulative_total: count, community_gift_id: batch } });
    await isGiven(world, one);
  }
}
When("{who} gifts/gifted {int} sub(s)", (world: World, who: Person, count: number) => gifts(world, who, count));
When("somebody who hides their name gifts {int} subs", (world: World, count: number) => {
  withoutName(world, ANONYMOUS);
  return gifts(world, ANONYMOUS, count);
});
When("{who} gifts/gifted a sub to {who}", (world: World, who: Person, to: Person) => gifts(world, who, 1, [to]));
When("{who} gifts a sub to whoever is lucky, and {who} gets it", (world: World, who: Person, to: Person) => gifts(world, who, 1, [to], true));

export const resubscribes = (world: World, who: Person, month: number, words = "", inARow: number | null = null): Promise<void> =>
  world.happens("channel.subscription.message", {
    ...as(who),
    tier: "1000",
    message: { text: words, emotes: null },
    cumulative_months: month,
    streak_months: inARow,
    duration_months: 1,
  });
When("{who} resubscribes/resubscribed for month {int}", (world: World, who: Person, month: number) => resubscribes(world, who, month));
When("{who} resubscribes/resubscribed for month {int} with {string}", (world: World, who: Person, month: number, words: string) =>
  resubscribes(world, who, month, words),
);
When(
  "{who} resubscribes/resubscribed for month {int}, {int} of them in a row, with {string}",
  (world: World, who: Person, month: number, inARow: number, words: string) => resubscribes(world, who, month, words, inARow),
);

export const watches = (world: World, who: Person, streams: number): Promise<void> =>
  chatNotice(world, who, "watch_streak", { watch_streak: { streak_count: streams, channel_points_awarded: 450 } });
When("{who} shares/shared a watch streak of {int} streams", watches);

/** The train there is now, or the last there was. */
interface Train {
  id: string;
  level: number;
  at: number;
  ends: string;
  isOver: boolean;
}
const trains = new WeakMap<World, Train>();
/** The best my channel has had before it: level 1 when the story doesn't say. */
const best = new WeakMap<World, number>();
export const bestTrainWas = (world: World, level: number): void => void best.set(world, level);
/** Who gives the most to it, in bits and in subscriptions. */
type Top = { who: Person; gave: "bits" | "subscription" };
const tops = new WeakMap<World, Top[]>();
export const topOfTrain = (world: World, top: Top[]): void => void tops.set(world, top);
/** One that several channels have together, or one of Twitch's own special kinds. */
interface Special {
  sharedWith?: Person;
  kind?: "golden_kappa" | "treasure";
}
const special = new WeakMap<World, Special>();
export const trainIsSpecial = (world: World, how: Special): void => void special.set(world, how);
export function lastTrain(world: World): Train {
  const train = trains.get(world);
  if (!train) throw new Error("There has been no hype train");
  return train;
}
let ran = 0;
const A_TRAIN = 5 * 60_000;
async function trainIs(world: World, stage: "begin" | "progress" | "end", level: number): Promise<void> {
  const now = world.time.now();
  const last = trains.get(world);
  const { id, at } = last && !last.isOver ? last : { id: `train-${++ran}`, at: now };
  const ends = new Date(now + A_TRAIN).toISOString();
  trains.set(world, { id, level, at, ends, isOver: stage === "end" });
  await tellsOfTrain(world, stage);
}
async function tellsOfTrain(world: World, stage: "begin" | "progress" | "end"): Promise<void> {
  const { id, level, at, ends } = lastTrain(world);
  const { sharedWith, kind = "regular" } = special.get(world) ?? {};
  const now = world.time.now();
  await world.happens(`channel.hype_train.${stage}`, {
    id,
    total: level * 1_000,
    level,
    top_contributions: (tops.get(world) ?? []).map(({ who, gave }) => ({ ...as(who), type: gave, total: gave === "bits" ? 500 : 1_000 })),
    shared_train_participants: sharedWith ? [world.onTwitch.me, sharedWith].map((channel) => as(channel, "broadcaster_")) : null,
    started_at: new Date(at).toISOString(),
    type: kind,
    is_shared_train: sharedWith !== undefined,
    ...(stage === "end"
      ? { ended_at: new Date(now).toISOString(), cooldown_ends_at: new Date(now + 60 * 60_000).toISOString() }
      : { progress: 200, goal: 1_000, expires_at: ends, ...(stage === "begin" ? { all_time_high_level: best.get(world) ?? 1, all_time_high_total: 0 } : {}) }),
  });
}
/** Twitch doesn't promise the order it tells things in. */
export const trainSaysLate = (world: World): Promise<void> => tellsOfTrain(world, "progress");
export const trainStarts = (world: World): Promise<void> => trainIs(world, "begin", 1);
/** One that is on goes there. One that isn't is there when ShowSteward first hears of it, as after a restart. */
export const trainAt = (world: World, level: number): Promise<void> => trainIs(world, "progress", level);
export const trainEnds = (world: World): Promise<void> => trainIs(world, "end", trains.get(world)?.level ?? 3);
When("a hype train starts", trainStarts);
When("a hype train is at level {int}", trainAt);
When("the/a hype train ends", trainEnds);

/** People who aren't anybody the story speaks of by name. */
const crowd = ({ story }: World, count: number): Person[] =>
  [
    ...Object.values(PEOPLE).filter(({ name }) => !story.some((words) => words.includes(name))),
    ...Array.from({ length: count }, (_, i): Person => ({ id: String(9_001 + i), login: `follower_${i + 1}`, name: `Follower_${i + 1}`, badges: [] })),
  ].slice(0, count);
When("{int} people follow/followed me within {time}", async (world: World, count: number, within: number) => {
  // Of hundreds many come at once: each by itself takes ten seconds in all.
  const together = count > 100 ? 100 : 1;
  world.stats.state.followers += count;
  for (const [i, who] of crowd(world, count).entries()) {
    const follow = { ...as(who), followed_at: new Date(world.time.now()).toISOString() };
    if ((i + 1) % together > 0 && i > 0 && i < count - 1) {
      world.events.notify("channel.follow", { ...world.onTwitch.channel, ...follow });
      continue;
    }
    await world.happens("channel.follow", follow);
    // All in good time, and close enough together that nothing else ends meanwhile.
    await world.time.advance(Math.min(300, Math.floor((within * 0.9) / count)));
  }
});
