/**
 * The parts of the streamer's things a mod may see and change (decision record 64, MV-05 to MV-07): a wheel's name,
 * choices and shares and its switch; the games' switches, limits, waits and chances; a reward's title, cost, prompt,
 * input, switches and cooldown. Everything else stays the streamer's (a wheel's command, reward and chat lines, the games'
 * lines and currency, what a reward sets going), so a mod's change is laid over the thing as it is now, never instead of it.
 */
import {
  WHEEL_LIMITS,
  slotsChancesProblem,
  type GamesSettings,
  type ModGames,
  type ModReward,
  type ModWheel,
  type Reward,
  type RewardFields,
  type Wheel,
  type WheelChoice,
} from "@showsteward/protocol";
import { randomBytes } from "node:crypto";
import { versionOf } from "./desk-words.js";

// ---------------------------------------------------------------- wheels

/** What a mod sees of a wheel. */
export function modWheelOf(wheel: Wheel): ModWheel & { id: string } {
  return { id: wheel.id, name: wheel.name, on: wheel.on, choices: wheel.choices.map((c) => ({ id: c.id, text: c.label, share: c.shares })) };
}

export const wheelVersion = (wheel: Wheel): number => versionOf(modWheelOf(wheel));

const newChoiceId = (): string => `wc-${randomBytes(6).toString("hex")}`;

/** Why a mod's wheel can't be used as it is, in plain words; null when it can. */
export function modWheelProblem(given: ModWheel): string | null {
  if (given.name.length > WHEEL_LIMITS.name) return `A wheel's name can be at most ${WHEEL_LIMITS.name} characters.`;
  if (given.choices.length > WHEEL_LIMITS.maxChoices) return `A wheel can have ${WHEEL_LIMITS.maxChoices} choices.`;
  for (const c of given.choices) {
    if (c.text.length > WHEEL_LIMITS.choice) return `A choice can be at most ${WHEEL_LIMITS.choice} characters.`;
    if (c.share > WHEEL_LIMITS.maxShares) return `A choice can have at most ${WHEEL_LIMITS.maxShares} shares.`;
  }
  const ids = given.choices.flatMap((c) => (c.id ? [c.id] : []));
  if (new Set(ids).size !== ids.length) return "Two choices are the same choice.";
  return null;
}

/**
 * The wheel with a mod's name, switch, choices and shares laid over it. A choice keeps its id (and whether it is taken
 * off) when the mod kept it, so rules and the Studio still find it (lesson 98); a new one gets a new id.
 */
export function withModWheel(wheel: Wheel, given: ModWheel): Wheel {
  const before = new Map(wheel.choices.map((c) => [c.id, c]));
  const named = new Set(given.choices.flatMap((c) => (c.id && before.has(c.id) ? [c.id] : [])));
  // A new choice with the same words as one the wheel has (and the mod didn't keep by id) is that choice: it keeps its id,
  // so a change prepared before it was added makes it no new choice.
  const same = (text: string): WheelChoice | undefined => wheel.choices.find((c) => !named.has(c.id) && c.label === text);
  return {
    ...wheel,
    name: given.name,
    on: given.on,
    choices: given.choices.map((c) => {
      const kept = (c.id ? before.get(c.id) : undefined) ?? same(c.text);
      if (kept) named.add(kept.id);
      return kept ? { ...kept, label: c.text, shares: c.share } : { id: newChoiceId(), label: c.text, shares: c.share, off: false };
    }),
  };
}

/** D-50: what a mod's change did to a wheel, in a few words: 'added "Speak only in rhymes"'. */
export function wheelChangeWords(before: Wheel | null, after: Wheel): string {
  if (!before) return `made it with ${after.choices.length} choices`;
  const parts: string[] = [];
  if (before.name !== after.name) parts.push(`renamed it from "${before.name}"`);
  if (before.on !== after.on) parts.push(after.on ? "switched it on" : "switched it off");
  const was = new Map(before.choices.map((c) => [c.id, c]));
  const now = new Set(after.choices.map((c) => c.id));
  for (const c of after.choices) if (!was.has(c.id)) parts.push(`added "${c.label}"`);
  for (const c of before.choices) if (!now.has(c.id)) parts.push(`took out "${c.label}"`);
  for (const c of after.choices) {
    const old = was.get(c.id);
    if (old && old.label !== c.label) parts.push(`changed "${old.label}" to "${c.label}"`);
    else if (old && old.shares !== c.shares) parts.push(`gave "${c.label}" ${c.shares} ${c.shares === 1 ? "share" : "shares"}`);
  }
  if (parts.length === 0) return "changed nothing";
  return parts.length <= 2 ? parts.join(", ") : `${parts.slice(0, 2).join(", ")} and ${parts.length - 2} more`;
}

/** What is on a wheel, for the question of whose change to keep (D-51). The newest are at its end, so those are never left out. */
export function wheelNowWords({ choices }: Wheel): string {
  const labels = choices.map((c) => c.label);
  if (labels.length <= 6) return labels.join(", ");
  return `${labels.slice(0, 2).join(", ")}, ${labels.length - 5} more, ${labels.slice(-3).join(", ")}`;
}

// ---------------------------------------------------------------- games

export function modGamesOf(settings: GamesSettings): ModGames {
  const { slots, heist, duel } = settings;
  return {
    slots: {
      on: slots.on,
      bets: { ...slots.bets },
      waitSeconds: slots.waitSeconds,
      jackpot: { ...slots.jackpot },
      three: { ...slots.three },
      two: { ...slots.two },
    },
    heist: {
      on: heist.on,
      bets: { ...heist.bets },
      gatherSeconds: heist.gatherSeconds,
      waitMinutes: heist.waitMinutes,
      chances: { ...heist.chances },
      pays: heist.pays,
    },
    duel: { on: duel.on, bets: { ...duel.bets }, waitSeconds: duel.waitSeconds, acceptSeconds: duel.acceptSeconds },
  };
}

export const gamesVersion = (settings: GamesSettings): number => versionOf(modGamesOf(settings));

/** The games' settings with a mod's laid over them: their lines and currencies stay the streamer's. */
export function withModGames(settings: GamesSettings, given: ModGames): GamesSettings {
  return {
    ...settings,
    slots: { ...settings.slots, ...given.slots },
    heist: { ...settings.heist, ...given.heist },
    duel: { ...settings.duel, ...given.duel },
  };
}

export function modGamesProblem(given: ModGames): string | null {
  for (const [name, game] of [
    ["Slots", given.slots],
    ["Heist", given.heist],
    ["Duel", given.duel],
  ] as const)
    if (game.bets.min > game.bets.max) return `${name}: the smallest bet can't be more than the largest.`;
  return slotsChancesProblem(given.slots);
}

const GAME_NAMES = { slots: "Slots", heist: "Heist", duel: "Duel" } as const;
const chanceWords = (n: number): string => (n === 5 ? "half" : n === 10 ? "all" : n === 0 ? "none" : `${n} in 10`);

/** D-50: 'changed Heist: crews of 1 to 4 get away 3 in 10, was 4 in 10'. */
export function gamesChangeWords(before: ModGames, after: ModGames): string {
  const parts: string[] = [];
  for (const key of ["slots", "heist", "duel"] as const) {
    const a = before[key] as Record<string, unknown>;
    const b = after[key] as Record<string, unknown>;
    for (const field of Object.keys(b)) {
      if (JSON.stringify(a[field]) === JSON.stringify(b[field])) continue;
      const name = GAME_NAMES[key];
      if (field === "on") parts.push(`${b[field] ? "switched on" : "switched off"} ${name}`);
      else if (key === "heist" && field === "chances") {
        const was = before.heist.chances;
        const now = after.heist.chances;
        const crew = now.small !== was.small ? ["small", "1 to 4"] : now.medium !== was.medium ? ["medium", "5 to 9"] : ["large", "10 or more"];
        const k = crew[0] as "small" | "medium" | "large";
        parts.push(`${name}: crews of ${crew[1]} get away ${chanceWords(now[k])}, was ${chanceWords(was[k])}`);
      } else parts.push(`${name}: ${fieldWords(field)}`);
    }
  }
  if (parts.length === 0) return "changed nothing";
  return parts.length <= 2 ? parts.join("; ") : `${parts.slice(0, 2).join("; ")} and ${parts.length - 2} more`;
}

const FIELD_WORDS: Readonly<Record<string, string>> = {
  bets: "the bets",
  waitSeconds: "the wait",
  waitMinutes: "the wait between heists",
  gatherSeconds: "the time to gather a crew",
  acceptSeconds: "the time to accept",
  jackpot: "the jackpot",
  three: "three of a kind",
  two: "two of a kind",
  pays: "what it pays",
};
const fieldWords = (field: string): string => `changed ${FIELD_WORDS[field] ?? field}`;

// ---------------------------------------------------------------- rewards

export function modRewardOf(reward: Reward): ModReward & { id: string } {
  return {
    id: reward.id,
    title: reward.title,
    cost: reward.cost,
    prompt: reward.prompt.slice(0, 200),
    userInput: reward.userInput,
    paused: reward.paused,
    enabled: reward.enabled,
    cooldownSeconds: reward.cooldownSeconds !== null && reward.cooldownSeconds >= 60 ? reward.cooldownSeconds : null,
  };
}

export const rewardVersion = (reward: Reward): number => versionOf(modRewardOf(reward));

/** A reward's fields with a mod's laid over them: its colour, limits and queue stay the streamer's. */
export function withModReward(reward: Reward | null, given: ModReward): RewardFields {
  return {
    title: given.title,
    cost: given.cost,
    prompt: given.prompt,
    colour: reward?.colour.toUpperCase() ?? "#9147FF",
    userInput: given.userInput,
    enabled: given.enabled,
    paused: given.paused,
    cooldownSeconds: given.cooldownSeconds,
    maxPerStream: reward?.maxPerStream ?? null,
    maxPerUserPerStream: reward?.maxPerUserPerStream ?? null,
    skipQueue: reward?.skipQueue ?? false,
  };
}

/** D-51: "cost 300 to 250". */
export function rewardChangeWords(before: Reward | null, after: ModReward): string {
  if (!before) return `made it, costing ${after.cost.toLocaleString("en-GB")}`;
  const parts: string[] = [];
  if (before.title !== after.title) parts.push(`renamed it from "${before.title}"`);
  if (before.cost !== after.cost) parts.push(`cost ${before.cost.toLocaleString("en-GB")} to ${after.cost.toLocaleString("en-GB")}`);
  if (before.paused !== after.paused) parts.push(after.paused ? "paused it" : "unpaused it");
  if (before.enabled !== after.enabled) parts.push(after.enabled ? "showed it to viewers" : "hid it from viewers");
  if (before.prompt !== after.prompt) parts.push("changed its description");
  if (before.userInput !== after.userInput) parts.push(after.userInput ? "asks viewers to type something" : "asks viewers for nothing");
  if ((before.cooldownSeconds ?? null) !== after.cooldownSeconds) parts.push("changed its cooldown");
  if (parts.length === 0) return "changed nothing";
  return parts.length <= 2 ? parts.join(", ") : `${parts.slice(0, 2).join(", ")} and ${parts.length - 2} more`;
}
