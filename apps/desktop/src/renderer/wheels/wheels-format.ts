/**
 * Words, numbers and changes for the Wheels pages (S-44; decision record 58). Pure, so it is tested alone.
 */
import {
  wheelChance,
  wheelIdSchema,
  WHEEL_LIMITS,
  wheelWords,
  type CounterRole,
  type QueueLaneState,
  type Wheel,
  type WheelChoice,
  type WheelCommand,
  type WheelReward,
  type WheelsState,
} from "@showsteward/protocol";
import { durationWords } from "../rules/rule-words.js";
import { putBack } from "../shell/put-back.js";

export const WHEELS_ROUTE = "#wheels";
export const wheelRoute = (id: string): string => `${WHEELS_ROUTE}/${encodeURIComponent(id)}`;

/** #wheels is the list; #wheels/<id> one wheel. */
export function readWheelsRoute(hash: string): { wheel: string | null } {
  const part = hash.split("/")[1];
  return { wheel: part ? decodeURIComponent(part) : null };
}

/** S-44's slice colours, in its order, then round again. The dots beside the choices are the same. */
export const WHEEL_COLOURS = ["#ff8fc4", "#8ef6ff", "#ffd27a", "#b8ffcf", "#b7a6ff"] as const;
export const choiceColour = (at: number): string => WHEEL_COLOURS[at % WHEEL_COLOURS.length]!;

/** "1 share", "2 shares". */
export const sharesText = (n: number): string => (n === 1 ? "1 share" : `${n} shares`);

/** The choices still on the wheel: one taken off is not, until Reset. */
export const onTheWheel = (wheel: Pick<Wheel, "choices">): WheelChoice[] => wheel.choices.filter((c) => !c.off);

/** A choice's chance, as S-44 shows it ("17%"), among those still on the wheel; "Off" for one taken off. */
export function chanceText(wheel: Pick<Wheel, "choices">, choice: WheelChoice): string {
  if (choice.off) return "Off";
  const on = onTheWheel(wheel);
  return `${wheelChance(
    on.map((c) => c.shares),
    on.indexOf(choice),
  )}%`;
}

/** Who may use the command, as the summary says it ("everyone", "VIPs and mods"). */
const WHO_WORDS: Readonly<Record<CounterRole, string>> = {
  everyone: "everyone",
  followers: "followers",
  subscribers: "subs",
  vips: "VIPs and mods",
  moderators: "mods",
};
export const whoWords = (who: CounterRole): string => WHO_WORDS[who];

/** "once in 5 minutes", "once a minute", "as often as they like". */
export function waitWords(seconds: number): string {
  if (seconds <= 0) return "as often as they like";
  if (seconds === 60) return "once a minute";
  if (seconds === 3_600) return "once an hour";
  return `once in ${durationWords(seconds)}`;
}

/** S-44 "A command": "!spin · everyone, once in 5 minutes". */
export const commandText = (command: WheelCommand): string => `!${command.word} · ${whoWords(command.who)}, ${waitWords(command.waitSeconds)}`;

/** S-44 "A channel point reward": "Spin the wheel · 2,000 points", or what to do when none is chosen. */
export function rewardText(reward: WheelReward): string {
  if (!reward.id) return "Choose one of your channel's rewards";
  return `${reward.title || "A reward"} · ${reward.cost.toLocaleString("en-GB")} ${reward.cost === 1 ? "point" : "points"}`;
}

/** "All your wheels": "5 choices · !spin", "12 choices · only you". */
export function wheelLine(wheel: Wheel): string {
  const how = [wheel.command.on ? `!${wheel.command.word}` : null, wheel.reward.on && wheel.reward.id ? wheel.reward.title || "a reward" : null].filter(
    (x): x is string => x !== null,
  );
  const off = wheel.choices.filter((c) => c.off).length;
  const choices = `${wheel.choices.length} choices${off > 0 ? `, ${off} taken off` : ""}`;
  return `${choices} · ${how.length > 0 ? how.join(", ") : "only you"}`;
}

/**
 * "Paste a list": one choice a line. Bullets and numbers at the start are taken off, empty lines and
 * repeats are left out, and each is cut to a choice's length. At most `room` come back.
 */
export function readPastedList(text: string, room: number): { labels: string[]; left: number } {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const label = raw
      .replace(/^\s*(?:[-*•·]|\d{1,3}[.)])\s+/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, WHEEL_LIMITS.choice)
      .trim();
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    labels.push(label);
  }
  const fit = Math.max(0, room);
  return { labels: labels.slice(0, fit), left: Math.max(0, labels.length - fit) };
}

/** A command word as typed ("!Spin " -> "spin"), or why it can't be one. */
export function readCommandWord(text: string): { ok: true; word: string } | { ok: false; why: string } {
  const word = text.trim().replace(/^!/, "").toLowerCase();
  if (!word) return { ok: false, why: "Write the command, such as spin." };
  if (!/^[a-z0-9_]{1,50}$/.test(word)) return { ok: false, why: "Use letters, digits or _ with no spaces, such as spin." };
  return { ok: true, word };
}

/** What "Say it in chat" may say, or why not. */
export function sayProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return "Write what it says, or switch it off.";
  if (t.length > WHEEL_LIMITS.say) return `At most ${WHEEL_LIMITS.say} characters.`;
  if (/^[/.]/.test(t)) return "It can't start with / or . because Twitch would take it as a chat command.";
  return null;
}

/** What chat would see, with a made-up viewer and the first choice on the wheel. */
export function wheelWordsSample(text: string, wheel: Pick<Wheel, "name" | "choices">): string {
  return wheelWords(text.trim(), { user: "tin_can_tom", result: onTheWheel(wheel)[0]?.label ?? "No armour", wheel: wheel.name });
}

/** The wheel's choices for the dashboard's Run menu: those switched on, in their order. */
export function spinnable(state: Pick<WheelsState, "wheels"> | null): { id: string; name: string }[] {
  return (state?.wheels ?? []).filter((e) => e.wheel.on).map((e) => ({ id: e.wheel.id, name: e.wheel.name }));
}

/** The wheel a "Spin a wheel" step names, by its id or (an older step's) its name, case ignored; undefined when none. */
export function wheelByRef<W extends { id: string; name: string }>(wheels: readonly W[], ref: string): W | undefined {
  const key = ref.trim();
  return wheels.find((w) => w.id === key) ?? wheels.find((w) => w.name.toLowerCase() === key.toLowerCase());
}

/**
 * "Which wheel" for the step "Spin a wheel" (WHEEL4-7): each wheel by its id, shown by its name, and
 * the one shown as chosen for a step that holds `value` (an id, or an older step's name). A step whose
 * wheel has gone shows "A deleted wheel", not its id.
 */
export function wheelStepChoices(
  wheels: readonly { id: string; name: string }[],
  value: string,
): { shown: string; choices: { value: string; label: string }[] } {
  const shown = wheelByRef(wheels, value)?.id ?? value;
  const choices = wheels.map((w) => ({ value: w.id, label: w.name }));
  if (shown && !wheels.some((w) => w.id === shown))
    choices.unshift({ value: shown, label: wheelIdSchema.safeParse(shown).success ? "A deleted wheel" : shown });
  return { shown, choices };
}

/**
 * Beside a wheel's "1 waiting" (WHEEL4-4): why its spins wait when the Alerts lane is held or
 * paused, or null when they only wait their turn.
 */
export function waitingWhy(lane: Pick<QueueLaneState, "heldBy" | "held" | "paused"> | null | undefined): string | null {
  if (!lane) return null;
  if (lane.heldBy === "panic" || lane.heldBy === "after-panic") return "the panic button is holding alerts";
  if (lane.held) return "alerts are on hold";
  return lane.paused ? "alerts are paused" : null;
}

// ---------------------------------------------------------------- changes the keeper makes

export type WheelChange = (wheel: Wheel) => Wheel;

export const setWheel =
  (fields: Partial<Omit<Wheel, "id" | "choices">>): WheelChange =>
  (wheel) => ({ ...wheel, ...fields });

export const setChoice =
  (id: string, fields: Partial<Omit<WheelChoice, "id">>): WheelChange =>
  (wheel) => ({ ...wheel, choices: wheel.choices.map((c) => (c.id === id ? { ...c, ...fields } : c)) });

/** Never below WHEEL_LIMITS.minChoices: the last two stay. */
export const removeChoice =
  (id: string): WheelChange =>
  (wheel) =>
    wheel.choices.length <= WHEEL_LIMITS.minChoices ? wheel : { ...wheel, choices: wheel.choices.filter((c) => c.id !== id) };

/** Undo for a choice taken off. `order`: the choices' order when it was (shell/put-back.ts). A full wheel stays as it is. */
export const putChoiceBack =
  (choice: WheelChoice, order: readonly string[]): WheelChange =>
  (wheel) =>
    wheel.choices.length >= WHEEL_LIMITS.maxChoices ? wheel : { ...wheel, choices: putBack(wheel.choices, choice, order) };

/** Adds choices at the end, as many as there is room for. */
export const addChoices =
  (choices: readonly WheelChoice[]): WheelChange =>
  (wheel) => ({ ...wheel, choices: [...wheel.choices, ...choices.filter((c) => !wheel.choices.some((x) => x.id === c.id))].slice(0, WHEEL_LIMITS.maxChoices) });

/** A label for a new choice that isn't on the wheel yet: "Choice 3". */
export function newChoiceLabel(wheel: Pick<Wheel, "choices">): string {
  const taken = new Set(wheel.choices.map((c) => c.label.toLowerCase()));
  for (let n = wheel.choices.length + 1; ; n++) if (!taken.has(`choice ${n}`)) return `Choice ${n}`;
}

/** An id for a new choice, of the form the Core keeps ("wc-" and 10 letters or digits). */
export function newChoiceId(random: () => number = Math.random): string {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "wc-";
  for (let i = 0; i < 10; i++) id += letters[Math.floor(random() * letters.length)] ?? "a";
  return id;
}

/** Two wheels are the same to save. */
export const sameWheel = (a: Wheel, b: Wheel): boolean => JSON.stringify(a) === JSON.stringify(b);
