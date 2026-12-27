/**
 * Words and small decisions for the Alerts screens (mock-ups S-09, S-10, S-11), kept apart from
 * the components so they can be tested on their own. Everything here works on what the Core sent.
 */
import {
  ALERT_SETS,
  ALERT_TYPES,
  amountFitting,
  amountSample,
  builtInAnimation,
  builtInSound,
  DONOR_ALERT_KEYS,
  soundLayerSchema,
  type AlertSample,
  type AnimationDocument,
  type AnimationLane,
  type AlertsCatalogue,
  type AlertSound,
  type AnyAlertKey,
  type AlertVariation,
  type AmountBasis,
  type VariationBasis,
} from "@showsteward/protocol";
import type { ArtTone } from "@showsteward/ui";

export type AlertTypeInfoMessage = AlertsCatalogue["types"][number];
export type AnimationOption = AlertsCatalogue["groups"][number]["animations"][number];

// ---------- art ----------

/** The art colour each alert's animation has in the mock-ups (S-09's Animation column). */
const TYPE_TONES: Readonly<Record<AnyAlertKey, ArtTone>> = {
  follow: "a",
  subscription: "e",
  resub: "e",
  gift: "f",
  cheer: "c",
  raid: "b",
  donation: "d",
  // Decision record 51's, which play the Donation animation.
  membership: "d",
  "shop-order": "d",
  commission: "d",
  // Decision record 65's gifts to chat on Fourthwall.
  "chat-gift": "d",
  reward: "a",
  "hype-train": "f",
  "catch-up": "c",
  // Decision record 38's alerts, as S-09 draws them.
  "watch-streak": "d",
  "sub-upgrade": "e",
  "pay-it-forward": "f",
  "bits-badge": "c",
  "mod-anniversary": "d",
  // Decision record 60's big wins, gold like the Cheer they share a sound with.
  "slots-jackpot": "c",
  "big-heist": "c",
  // Gap fixes 2026-12-22: as the Channel reward and Cheer they are kinds of.
  "twitch-reward": "a",
  "power-up": "c",
};

/** The look of each alert set's art in the picker (S-10): Clean is see-through, Cosy soft. */
/** The Clean set is see-through: its thumbnails sit on the game backdrop the preview uses (UX-127). */
const SET_TONES: Readonly<Record<string, ArtTone>> = { clean: "clean", neon: "e", cosy: "cosy" };

/** What the picker says about each set (S-10's cards). */
export const SET_WORDS: Readonly<Record<string, string>> = {
  clean: "See-through, quiet",
  neon: "Glow, high energy",
  cosy: "Soft and gentle",
};

export function artTone(option: { set: string | null; forAlert: AnyAlertKey | null } | null | undefined, fallback: AnyAlertKey): ArtTone {
  if (option?.set && SET_TONES[option.set]) return SET_TONES[option.set] ?? "a";
  return TYPE_TONES[option?.forAlert ?? fallback];
}

// ---------- amounts and variations ----------

function money(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(value);
  } catch {
    return `${value} ${currency}`;
  }
}

/** "1,000", "£5", "Tier 2". */
export function amountWords(basis: AmountBasis, value: number, currency: string | null): string {
  if (basis === "money") return money(value, currency ?? "GBP");
  if (basis === "tier") return `Tier ${value}`;
  return value.toLocaleString("en-GB");
}

/** S-11's words for a line's range: "100 to 999", "1,000 or more", "Tier 2". */
export function rangeWords(basis: AmountBasis, v: Pick<AlertVariation, "min" | "max">, currency: string | null): string {
  const min = amountWords(basis, v.min, currency);
  if (v.max === null) return `${min} or more`;
  if (v.max === v.min) return min;
  return `${min} to ${amountWords(basis, v.max, currency)}`;
}

/** "1,000 bits or more", "100 to 999 bits", "£5 or more". */
export function rangeInFull(basis: AmountBasis, v: Pick<AlertVariation, "min" | "max">, currency: string | null): string {
  if (basis === "money" || basis === "tier") return rangeWords(basis, v, currency);
  return v.max === null
    ? `${amountWords(basis, v.min, currency)} ${unitWords(basis, true, v.min, currency)}`
    : `${rangeWords(basis, v, currency)} ${v.min === 1 && v.max === 1 ? RANGE_UNIT[basis].slice(0, -1) : RANGE_UNIT[basis]}`;
}

/** What one of each alert is called in a sentence. */
const ONE: Readonly<Partial<Record<AnyAlertKey, string>>> = {
  cheer: "cheer",
  gift: "gift",
  subscription: "sub",
  resub: "resub",
  donation: "donation",
  membership: "membership",
  "shop-order": "order",
  commission: "commission",
  "power-up": "Power-up",
  "chat-gift": "gift",
};
/** "cheers", "shop orders": more than one, for S-10's "Smaller … play the alert without reading". */
export const several = (type: AnyAlertKey): string => `${ONE[type] ?? "alert"}s`;

/** S-10's heading over "Edit variations": "Different animations for bigger cheers". */
export function variationsHeading(type: AnyAlertKey, basis: VariationBasis): string {
  if (basis === "tier") return "Different animations by sub tier";
  if (basis === "months") return type === "mod-anniversary" ? "Different animations for longer anniversaries" : "Different animations for longer resubs";
  if (basis === "streak") return "Different animations for longer streaks";
  if (basis === "per-reward") return "Different animations for each reward";
  return `Different animations for bigger ${ONE[type] ?? "alert"}s`;
}

const listWords = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1] ?? ""}`;

/** S-10's line: "You have 3 variations: 1 to 99, 100 to 999, and 1,000 or more." (smallest first). */
export function variationsSummary(
  type: AnyAlertKey,
  basis: AmountBasis,
  variations: readonly Pick<AlertVariation, "min" | "max">[],
  currency: string | null,
): string {
  if (variations.length === 0) return `None yet, so every ${ONE[type] ?? "alert"} plays the main alert.`;
  const ranges = [...variations].sort((a, b) => a.min - b.min || (a.max ?? Infinity) - (b.max ?? Infinity)).map((v) => rangeWords(basis, v, currency));
  return `You have ${variations.length} ${variations.length === 1 ? "variation" : "variations"}: ${listWords(ranges)}.`;
}

/** The unit after an amount in a sentence: "bits", "months"; none for money and tiers, which carry their own. */
const RANGE_UNIT: Readonly<Record<AmountBasis, string>> = { bits: "bits", gifts: "gifts", months: "months", streak: "streams", tier: "", money: "" };

/** "from 1 to 100,000 bits or more", "from Tier 1 to Tier 3": the span the lines cover, lowest to highest. */
export function variationsSpan(basis: AmountBasis, variations: readonly Pick<AlertVariation, "min" | "max">[], currency: string | null): string {
  if (variations.length === 0) return "";
  const lowest = Math.min(...variations.map((v) => v.min));
  const open = variations.filter((v) => v.max === null);
  const top = open.length ? Math.max(...open.map((v) => v.min)) : Math.max(...variations.map((v) => v.max ?? v.min));
  const unit = RANGE_UNIT[basis];
  const end = `${amountWords(basis, top, currency)}${unit ? ` ${unit}` : ""}${open.length ? " or more" : ""}`;
  return lowest === top && open.length === 0
    ? amountWords(basis, top, currency) + (unit ? ` ${unit}` : "")
    : `from ${amountWords(basis, lowest, currency)} to ${end}`;
}

/**
 * S-10's line under the Animation card (UX-124), in place of the sentence that listed every range:
 * "10 variations for bigger cheers, from 1 to 100,000 bits or more".
 */
export function variationsLine(
  type: AnyAlertKey,
  basis: AmountBasis,
  variations: readonly Pick<AlertVariation, "min" | "max">[],
  currency: string | null,
): string {
  const n = variations.length;
  const what = variationsHeading(type, basis).replace(/^Different animations /, "");
  return `${n} ${n === 1 ? "variation" : "variations"} ${what}, ${variationsSpan(basis, variations, currency)}`;
}

/** What one line of a basis covers, counted: "10 amount ranges", "2 sub tiers". */
function rangesWords(basis: AmountBasis, n: number): string {
  const one = n === 1;
  switch (basis) {
    case "bits":
    case "gifts":
    case "money":
      return `${n} ${one ? "amount range" : "amount ranges"}`;
    case "months":
      return `${n} ${one ? "range of months" : "ranges of months"}`;
    case "streak":
      return `${n} ${one ? "streak range" : "streak ranges"}`;
    case "tier":
      return `${n} ${one ? "sub tier" : "sub tiers"}`;
  }
}

// ---------- the Alerts list's groups (S-09, UX-123) ----------

export type AlertGroup = "twitch" | "donations" | "big-wins" | "catch-up";

/** S-09's headings, in their order. Catch-up (held alerts) is last, on its own. */
export const ALERT_GROUPS: readonly { id: AlertGroup; label: string }[] = [
  { id: "twitch", label: "Twitch" },
  { id: "donations", label: "Donations and Ko-fi" },
  { id: "big-wins", label: "Big wins" },
  { id: "catch-up", label: "Catch-up" },
];

/** Every alert's heading: a new kind of alert must be given one, or the build fails (lesson 27). */
const ALERT_GROUP: Readonly<Record<AnyAlertKey, AlertGroup>> = {
  follow: "twitch",
  subscription: "twitch",
  resub: "twitch",
  gift: "twitch",
  cheer: "twitch",
  raid: "twitch",
  reward: "twitch",
  "hype-train": "twitch",
  "watch-streak": "twitch",
  "sub-upgrade": "twitch",
  "pay-it-forward": "twitch",
  "bits-badge": "twitch",
  "mod-anniversary": "twitch",
  "twitch-reward": "twitch",
  "power-up": "twitch",
  donation: "donations",
  membership: "donations",
  "shop-order": "donations",
  commission: "donations",
  "chat-gift": "donations",
  "slots-jackpot": "big-wins",
  "big-heist": "big-wins",
  "catch-up": "catch-up",
};

/** The list's rows under their headings, each group in the list's own order; empty groups are left out. */
export function groupAlerts<T extends { type: AnyAlertKey }>(rows: readonly T[]): { id: AlertGroup; label: string; rows: T[] }[] {
  return ALERT_GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => ALERT_GROUP[r.type] === g.id) })).filter((g) => g.rows.length > 0);
}

/** S-09's Variations cell. */
export function variationsCell(count: number, by: VariationBasis | null): { text: string; link: boolean } {
  if (by === "per-reward") return { text: "Set per reward", link: false };
  if (!by || count === 0) return { text: "None", link: false };
  const what = by === "tier" ? "tier" : by === "months" ? "months" : by === "streak" ? "streak" : "amount";
  return { text: `${count} by ${what}`, link: true };
}

/** The words after a line's amount boxes in S-11: "bits or more", "to … bits", "gift or more". */
export function unitWords(basis: AmountBasis, orMore: boolean, min: number, currency: string | null): string {
  const one = min === 1;
  switch (basis) {
    case "bits":
      return orMore ? "bits or more" : "bits";
    case "gifts":
      return orMore ? (one ? "gift or more" : "gifts or more") : "gifts";
    case "months":
      return orMore ? (one ? "month or more" : "months or more") : "months";
    case "tier":
      return orMore ? "tier or higher" : "tier";
    case "streak":
      return orMore ? (one ? "stream or more" : "streams or more") : "streams";
    case "money": {
      const word = currency === "GBP" || currency === null ? "pounds" : currency;
      return orMore ? `${word} or more` : word;
    }
  }
}

/** The lines (1 is the top) an amount fits, in order. */
export function linesFitting(variations: readonly Pick<AlertVariation, "min" | "max">[], amount: number): number[] {
  const lines: number[] = [];
  variations.forEach((v, i) => {
    if (amount >= v.min && (v.max === null || amount <= v.max)) lines.push(i + 1);
  });
  return lines;
}

/**
 * Whether one line on its own takes every amount ("1 gift or more"), so the main alert can never
 * play and S-11 leaves out its "Anything else" line (as the Gift subs mock-up does).
 */
export function catchesEverything(basis: AmountBasis, variations: readonly Pick<AlertVariation, "min" | "max">[]): boolean {
  const smallest = basis === "money" ? 0 : 1;
  return variations.some((v) => v.max === null && v.min <= smallest);
}

/** "alexplays gifting 5 subs", "250 bits", "£5". */
function amountPhrase(type: AnyAlertKey, basis: AmountBasis, amount: number, currency: string | null, user: string): string {
  const n = amount.toLocaleString("en-GB");
  switch (basis) {
    case "gifts":
      return `${user || "Someone"} gifting ${n} ${amount === 1 ? "sub" : "subs"}`;
    case "bits":
      return type === "power-up"
        ? `${user || "Someone"} spending ${n} ${amount === 1 ? "bit" : "bits"} on a Power-up`
        : `${user || "Someone"} cheering ${n} ${amount === 1 ? "bit" : "bits"}`;
    case "months":
      return `A ${type === "mod-anniversary" ? "mod anniversary" : "resub"} of ${n} ${amount === 1 ? "month" : "months"}`;
    case "tier":
      return `A Tier ${n} sub`;
    case "streak":
      return `A streak of ${n} ${amount === 1 ? "stream" : "streams"}`;
    case "money":
      return `${type === "shop-order" ? "An order" : `A ${ONE[type] ?? "donation"}`} of ${money(amount, currency ?? "GBP")}`;
  }
}

/**
 * S-11's note under the list when an amount fits more than one line: "alexplays gifting 5 subs
 * fits line 2 and line 3. Line 2 is higher, so it wins." Null when it fits one line or none.
 */
export function overlapNote(
  type: AnyAlertKey,
  basis: AmountBasis,
  variations: readonly Pick<AlertVariation, "min" | "max">[],
  amount: number,
  currency: string | null,
  user: string,
): string | null {
  const fits = linesFitting(variations, amount);
  if (fits.length < 2) return null;
  const lines = fits.map((l) => `line ${l}`);
  const named = lines.length === 2 ? lines.join(" and ") : listWords(lines);
  return `${amountPhrase(type, basis, amount, currency, user)} fits ${named}. Line ${fits[0]} is higher, so it wins.`;
}

/** The Core's "Try an amount" answer as S-11's chip shows it: "uses line 2: 100 to 999". */
export function tryChipText(message: string): string {
  return /^Uses line /.test(message) ? `u${message.slice(1)}` : message;
}

/** Reads one amount box: a number, or null when it is not one (the Core checks ranges). */
export function readAmount(text: string): number | null {
  const trimmed = text.trim().replace(/[£$€,\s]/g, "");
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** A line as typed: the min box, and the max box (null when the line is "or more"). */
export interface VariationDraft {
  key: number;
  min: string;
  max: string | null;
  animation: string;
  /** Its own for good, wherever it is moved to; the Core gives a new line one. */
  number?: number | undefined;
}

/** The drafts as the Core takes them, or the first line that cannot be read and why. */
export function readDrafts(drafts: readonly VariationDraft[]): { ok: true; variations: AlertVariation[] } | { ok: false; line: number; error: string } {
  const variations: AlertVariation[] = [];
  for (const [i, d] of drafts.entries()) {
    const min = readAmount(d.min);
    if (min === null) return { ok: false, line: i + 1, error: `Line ${i + 1}: enter the lowest amount using digits only.` };
    let max: number | null = null;
    if (d.max !== null && d.max.trim() !== "") {
      max = readAmount(d.max);
      if (max === null) return { ok: false, line: i + 1, error: `Line ${i + 1}: enter the highest amount using digits only.` };
    }
    variations.push({ min, max, animation: d.animation, ...(d.number === undefined ? {} : { number: d.number }) });
  }
  return { ok: true, variations };
}

/** A new line for "Add a variation": below the others, from 1 up to just under the lowest line so far. */
export function newVariation(variations: readonly Pick<AlertVariation, "min" | "max">[], animation: string): AlertVariation {
  const lowest = variations.length ? Math.min(...variations.map((v) => v.min)) : null;
  if (lowest === null || lowest - 1 < 1) return { min: 1, max: null, animation };
  return { min: 1, max: lowest - 1, animation };
}

/** A box's words for a number: "1000", "2.5". */
export const amountText = (value: number): string => String(value);

/** An amount box that is not being typed in (UX-066): "100,000"; what can't be read stays as typed. */
export function amountShown(text: string): string {
  const value = readAmount(text);
  return value === null ? text : value.toLocaleString("en-GB", { maximumFractionDigits: 2 });
}

/** Moves one item of a list from `from` to `to`. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

// ---------- the editor (S-10) ----------

/** "6 seconds", "1 second", "2.5 seconds". */
export function secondsWords(ms: number): string {
  const s = Math.round(ms / 100) / 10;
  return `${s} ${s === 1 ? "second" : "seconds"}`;
}

/** A copy the streamer made of a built-in ("marquee-follow-mine", "neon-cheer-mine-2", "...-copy"). */
const OWN_COPY_ID = /-(mine|copy)(-\d+)?$/;

/**
 * Whether an animation id is one of ShowSteward's own: one this copy has, or one of a built-in alert
 * set's ("neon-big-cheer") that a later version has and this one does not. Any other id is one of
 * the streamer's own animations.
 */
export function isBuiltInAnimationId(id: string): boolean {
  if (builtInAnimation(id)) return true;
  return ALERT_SETS.some((s) => id.startsWith(`${s.id}-`)) && !OWN_COPY_ID.test(id);
}

/**
 * What S-10, S-11 and S-13 show for an animation the catalogue does not have: one of the
 * streamer's own that was deleted (pick another with Change), or a built-in this copy of
 * ShowSteward does not have.
 */
export function missingAnimation(id: string): { name: string; facts: string; deleted: boolean } {
  if (isBuiltInAnimationId(id)) return { name: id, facts: "Not in this copy of ShowSteward", deleted: false };
  return { name: "Deleted animation", facts: "This animation was deleted. Press Change to pick another.", deleted: true };
}

/** S-10's line under the animation's name: "Built in · Themed alert sets · 6 seconds". `id` names it when the catalogue does not have it. */
export function animationFacts(option: AnimationOption | undefined, groupLabel: string | undefined, id: string): string {
  if (!option) return missingAnimation(id).facts;
  return [option.builtIn ? "Built in" : "Your own", groupLabel, secondsWords(option.durationMs)].filter(Boolean).join(" · ");
}

/** S-10: the help under "Second line". The Ko-fi alerts say what their big line is too, which is not typed here. */
export function secondLineHelp(type: string): string {
  switch (type) {
    case "membership":
      return "Hidden when they wrote nothing. The big line is the tier's name.";
    case "shop-order":
      return "The big line is the amount. Use {message} to show what the buyer wrote.";
    case "commission":
      return "Hidden when they wrote nothing. The big line is the amount.";
    // Decision record 65 (S-10-chat-gift).
    case "chat-gift":
      return "What they bought, as your shop names it. The big line is the amount.";
    default:
      return "Left empty, the second line is hidden.";
  }
}

/** Whether one of the Ko-fi alerts plays a built-in set's Donation card, as they do until another is chosen. */
export const sharesDonationCard = (type: string, option: AnimationOption | undefined): boolean =>
  isKofiAlert(type) && option?.builtIn === true && option.id.endsWith("-donation");

/**
 * The lines after picking another animation: words still the old animation's own become the new
 * one's own; words the streamer wrote stay.
 */
export function swapLines(lines: { main: string; second: string }, from: AnimationOption | undefined, to: AnimationOption): { main: string; second: string } {
  const swap = (line: string, old: string | null | undefined, next: string | null): string =>
    old !== undefined && old !== null && line === old ? (next ?? "") : line;
  return { main: swap(lines.main, from?.lines.main, to.lines.main), second: swap(lines.second, from?.lines.second, to.lines.second) };
}

/**
 * The sound list's value for a sound (S-10 and S-13 "Sound"), and back: "animation", "none",
 * "library:<id>" for one of ShowSteward's own, "file:<asset id>" for one of the streamer's files.
 */
export type SoundChoice = "animation" | "none" | `library:${string}` | `file:${string}`;
export function soundChoice(sound: AlertSound): SoundChoice {
  if (sound.source === "library") return `library:${sound.id}`;
  if (sound.source === "file") return `file:${sound.asset}`;
  return sound.source;
}
/** Null for a value that is not a sound ("Choose a file…"). */
export function soundOf(choice: string): AlertSound | null {
  if (choice === "animation" || choice === "none") return { source: choice };
  if (choice.startsWith("library:") && choice.length > "library:".length) return { source: "library", id: choice.slice("library:".length) };
  if (choice.startsWith("file:") && choice.length > "file:".length) return { source: "file", asset: choice.slice("file:".length) };
  return null;
}

/** The file "Listen" plays for a choice: the streamer's own file, or a built-in sound's; null when there is none. */
export function listenAsset(choice: string, option: AnimationOption | undefined): string | null {
  const sound = soundOf(choice);
  if (sound?.source === "file") return sound.asset;
  if (sound?.source === "library") return builtInSound(sound.id)?.asset ?? null;
  if (sound?.source === "animation" && option?.sound) return builtInSound(option.sound.id)?.asset ?? null;
  return null;
}

/**
 * The first option of the sound list: "Coin drop (comes with the animation)". The streamer's own
 * animations bring their sound in their own layers, which the catalogue does not name.
 */
export function animationSoundLabel(option: AnimationOption | undefined): string {
  if (option?.sound) return `${option.sound.name} (comes with the animation)`;
  return option && !option.builtIn ? "Comes with the animation" : "The animation's own sound (it has none)";
}

/** The id of the sound layer a copy of a built-in is given (an animation's layer ids are its own). */
const COPIED_SOUND_LAYER = "built-in-sound";

/** A built-in's document with the sound that comes with it as a layer, for its copy. */
export function withCatalogueSound(doc: AnimationDocument, option: AnimationOption, lane: AnimationLane, volume: number): AnimationDocument {
  const asset = option.sound ? builtInSound(option.sound.id)?.asset : undefined;
  if (!option.sound || !asset || doc.layers.some((l) => l.type === "sound" || l.id === COPIED_SOUND_LAYER)) return doc;
  // Counts as the lane's sounds and is silent while alerts are muted, as the play's own sound was.
  const layer = soundLayerSchema.parse({ type: "sound", id: COPIED_SOUND_LAYER, name: option.sound.name, asset, volume, bus: lane });
  return { ...doc, layers: [...doc.layers, layer] };
}

/** Should S-10 offer "Show what the viewer wrote"? Only for alerts that carry the viewer's words. */
export const hasViewerWords = (variables: readonly { name: string }[]): boolean => variables.some((v) => v.name === "message" || v.name === "input");

// ---------- the sample viewer ----------

/** Every value a sample can have, in the order of its boxes. A new one must be added here to build. */
const SAMPLE_KEYS = Object.keys({
  user: 0,
  streak: 0,
  kind: 0,
  amount: 0,
  months: 0,
  tier: 0,
  tierName: 0,
  items: 0,
  badge: 0,
  gifter: 0,
  viewers: 0,
  currency: 0,
  reward: 0,
  level: 0,
  won: 0,
  bet: 0,
  crew: 0,
  winners: 0,
  points: 0,
  message: 0,
} satisfies Record<SampleKey, 0>) as SampleKey[];
type SampleKey = keyof AlertSample;
/** The lowest number each number box takes. */
const NUMBER_KEYS: Readonly<Partial<Record<SampleKey, number>>> = {
  amount: 0,
  months: 1,
  tier: 1,
  viewers: 0,
  level: 1,
  streak: 1,
  badge: 1,
  items: 1,
  won: 0,
  bet: 0,
  crew: 1,
};
/** {kind}'s two values, as its variable words them. */
const KIND_WORDS = { gift: "gifted sub", prime: "Prime sub" } as const;
/** Each box is named for the variable it fills; a membership tier is a name, so it has a box of its own. */
const boxWords = (key: SampleKey, sample: Readonly<Record<string, string | number>>): string =>
  key === "kind" ? KIND_WORDS[sample.kind === "prime" ? "prime" : "gift"] : String(sample[key]);

export interface SampleField {
  key: SampleKey;
  label: string;
  numeric: boolean;
  value: string;
}
/** The Ko-fi alerts' boxes (S-10): what was paid is written as money, so its currency has no box of its own. */
const KOFI_SAMPLE: readonly SampleKey[] = ["user", "tierName", "items", "amount", "message"];
const isKofiAlert = (type: string): boolean => (DONOR_ALERT_KEYS as readonly string[]).includes(type);

/** The sample viewer's boxes for an alert type: the values its own sample has, in the mock-up's order. */
export function sampleFields(sample: Readonly<Record<string, string | number>>, type = ""): SampleField[] {
  const kofi = isKofiAlert(type);
  return (
    (kofi ? KOFI_SAMPLE : SAMPLE_KEYS)
      // The points name ({currency}) is the streamer's own setting, not something to try out.
      .filter((k) => sample[k] !== undefined && k !== "points")
      .map((key) => ({
        key,
        // A gift to chat's sample "items" is its {count} (decision record 65).
        label: key === "tierName" ? "{tier}" : key === "items" && type === "chat-gift" ? "{count}" : `{${key}}`,
        numeric: NUMBER_KEYS[key] !== undefined,
        value:
          kofi && key === "amount"
            ? new Intl.NumberFormat("en-GB", { style: "currency", currency: String(sample.currency ?? "GBP") }).format(Number(sample.amount))
            : boxWords(key, sample),
      }))
  );
}

/** How the sample's card is laid out: its heading, the boxes side by side, and those with a line of their own. */
export function sampleLayout(fields: readonly SampleField[], type: string): { heading: string; pairs: readonly SampleField[]; whole: readonly SampleField[] } {
  const kofi = isKofiAlert(type);
  const heading = kofi ? "Sample" : type === "big-heist" ? "Sample heist" : "Sample viewer";
  // A heist's list of who got away has a line of its own, as a message does.
  if (type === "big-heist") return { heading, pairs: fields.filter((f) => f.key !== "winners"), whole: fields.filter((f) => f.key === "winners") };
  // The Ko-fi alerts' message stands beside the last box when there is a place for it.
  if (kofi && fields.length % 2 === 0) return { heading, pairs: fields, whole: [] };
  return { heading, pairs: fields.filter((f) => f.key !== "message"), whole: fields.filter((f) => f.key === "message") };
}

/** The sample as the Core takes it. Boxes left empty or not numbers are left out (the Core uses its own). */
export function readSample(values: Readonly<Record<string, string>>): AlertSample {
  const out: Record<string, string | number> = {};
  for (const key of SAMPLE_KEYS) {
    const raw = values[key];
    if (raw === undefined) continue;
    const text = raw.trim();
    const least = NUMBER_KEYS[key];
    if (least !== undefined) {
      if (text === "") continue;
      const n = Number(text.replace(/[£$€,\s]/g, ""));
      if (!Number.isFinite(n) || n < least) continue;
      if (key === "tier" && n !== 1 && n !== 2 && n !== 3) continue;
      out[key] = key === "amount" ? n : Math.round(n);
    } else if (key === "currency") {
      if (/^[A-Za-z]{3}$/.test(text)) out[key] = text.toUpperCase();
    } else if (key === "kind") {
      if (/prime/i.test(text)) out[key] = "prime";
      else if (/gift/i.test(text)) out[key] = "gift";
    } else {
      out[key] = raw;
    }
  }
  return out;
}

/** The amount "Try an amount" starts with: the sample's own (S-11 shows 250 bits, 5 gifts). */
export function sampleAmount(basis: AmountBasis, sample: Readonly<Record<string, string | number>>): number {
  const key: Readonly<Record<AmountBasis, SampleKey>> = {
    bits: "amount",
    gifts: "amount",
    money: "amount",
    tier: "tier",
    months: "months",
    streak: "streak",
  };
  const pick = sample[key[basis]];
  return typeof pick === "number" ? pick : Number(pick ?? 1) || 1;
}

/** The sample a line's Test uses: the line's lowest amount (or its highest if that is 0). */
export function lineSample(basis: AmountBasis, v: Pick<AlertVariation, "min" | "max">): AlertSample {
  return amountSample(basis, amountFitting(v));
}

// ---------- Advanced: the rule underneath ----------

const EVENT_WORDS: Readonly<Record<string, readonly [string, string | null]>> = {
  "twitch.follow": ["Someone follows", null],
  "twitch.sub": ["Someone subscribes", "Any tier"],
  "twitch.resub": ["Someone shares their resub message", null],
  "twitch.gift.batch": ["Someone gifts subs", "Several at once"],
  "twitch.gift.single": ["Someone gifts a sub", "To one viewer"],
  "twitch.cheer": ["Someone cheers", "Any amount of bits"],
  "twitch.raid": ["Another channel raids you", "Any number of viewers"],
  "donation.received": ["Someone donates", "Through a connected service"],
  "donation.membership": ["Someone starts a membership", "On Ko-fi, Patreon or Fourthwall"],
  "donation.shop_order": ["Someone buys from your shop", "On Ko-fi or Fourthwall"],
  "donation.chat_gift": ["Someone buys gifts for chat", "On Fourthwall"],
  "donation.commission": ["Someone commissions you", "On Ko-fi"],
  "twitch.reward.redeemed": ["A viewer redeems a reward", "Any reward"],
  "twitch.hype_train.begin": ["A Hype Train starts", null],
  "twitch.hype_train.progress": ["A Hype Train levels up", null],
  "twitch.hype_train.end": ["A Hype Train ends", null],
  "alerts.catch_up": ["Held alerts are caught up in one", null],
  "twitch.watch_streak": ["Someone shares a watch streak", "From 5 streams"],
  "twitch.sub.upgraded": ["Someone upgrades a gifted or Prime sub", "Either kind"],
  "twitch.pay_it_forward": ["Someone gifted a sub gifts one on", null],
  "twitch.bits_badge": ["Someone shares a new bits badge", "Any badge"],
  "twitch.mod_anniversary": ["A mod shares their anniversary", null],
  "points.slots_jackpot": ["Someone hits the slots jackpot", null],
  "points.big_heist": ["A heist crew takes home a big win", null],
  "twitch.reward.builtin": ["Someone uses one of Twitch's own rewards", "Any of them"],
  "twitch.power_up": ["Someone uses a Power-up", "Any Power-up"],
};

export interface RuleBlock {
  title: string;
  detail: string | null;
  /** The alert's variations as one card, with Edit variations (UX-065). */
  variations?: true;
}

/** S-10 "Advanced": the alert as the rule the Core makes of it (packages/core/src/alerts/compile.ts). */
export function ruleBlocks(
  info: Readonly<Pick<AlertTypeInfoMessage, "key" | "variationBy">> & { readonly events: readonly string[] },
  alert: {
    animationName: string;
    withSound: boolean;
    variations: readonly Pick<AlertVariation, "min" | "max">[];
    currency: string | null;
    /** Big heist's "Only for" (decision record 60), when the alert has one. */
    onlyFor?: number | null;
    /** The name of the heist's currency, for "Only for" (Coins until the streamer renames it). */
    points?: string;
  },
): { triggers: RuleBlock[]; checks: RuleBlock[]; actions: RuleBlock[] } {
  const triggers = info.events.map((e) => {
    const [title, detail] = EVENT_WORDS[e] ?? [e, null];
    return { title, detail };
  });
  const checks: RuleBlock[] = [];
  if (info.key === "subscription") checks.push({ title: "Not a gifted sub", detail: "Gifted subs play the Gift subs alert" });
  if (typeof alert.onlyFor === "number")
    checks.push({
      title: `${alert.points ?? "Coins"} taken home is ${alert.onlyFor.toLocaleString("en-GB")} or more`,
      detail: "Smaller heists are said in chat without an alert",
    });
  const basis = info.variationBy;
  const least = ALERT_TYPES.find((t) => t.key === info.key)?.minAmount;
  if (least !== undefined && basis && basis !== "per-reward")
    checks.push({
      title: `${basis === "streak" ? "Streak" : "Amount"} is ${rangeWords(basis, { min: least, max: null }, alert.currency)}`,
      detail: "Anything less plays nothing",
    });
  // The variations are one card, not one check a line (UX-065): read as checks, "100,000 or more" and
  // "1 to 99" could never both hold. They choose the animation; the lines stay on S-11.
  if (basis && basis !== "per-reward" && alert.variations.length > 0)
    checks.push({
      title: "Variations",
      detail: `${rangesWords(basis, alert.variations.length)}, ${variationsSpan(basis, alert.variations, alert.currency)}. The first that fits picks the animation.`,
      variations: true,
    });
  const lane = `In the Alerts lane, ${alert.withSound ? "with sound" : "no sound"}`;
  const actions: RuleBlock[] = [{ title: `Play "${alert.animationName}"`, detail: alert.variations.length ? `${lane}, unless a variation fits` : lane }];
  return { triggers, checks, actions };
}

// ---------- will a line read on stream? (S-10, UX-062) ----------

/** What the preview's player found for one of the card's lines, as it will be drawn on stream (preview-player.ts). */
export interface LineFit {
  line: "main" | "second";
  /** Its words as drawn, variables filled in. */
  chars: number;
  /** Its letters' size against the font's: 1 when not made smaller. */
  shrink: number;
  /** Cut with "…", or lines left out. */
  cut: boolean;
  /** The words that show before the cut; null when nothing is cut, or where it is cut could not be measured. */
  shown: string | null;
  /** About how many characters fit before it gets smaller (or, for a line that wraps, before lines are left out); null when not known. */
  fits: number | null;
}

/** Below this size against the font's, a line is too small to read on stream. */
export const READABLE_SHRINK = 0.6;

/** About how many characters fit, from the room a line has and the room its words needed (TextFit's room and needed). */
export function charactersFitting(chars: number, room: number | undefined, needed: number | undefined, lines = 1): number | null {
  if (!room || !needed || chars <= 0) return null;
  return Math.max(1, Math.floor((chars * room * lines) / needed));
}

/**
 * The line under a text box (UX-062): "138 characters. About 60 fit the Marquee card; longer lines get
 * smaller." The second line's is only "Up to about 140 characters fit." (after its own help). `warn` when the
 * card made it smaller or cut it. `card` names the card ("the Marquee card").
 */
export function fitGuide(line: "main" | "second", typed: string, fit: LineFit | undefined, card: string): { text: string; warn: boolean } {
  const count = `${typed.length.toLocaleString("en-GB")} ${typed.length === 1 ? "character" : "characters"}.`;
  const warn = Boolean(fit && (fit.cut || fit.shrink < 1));
  if (line === "main") return { text: fit?.fits ? `${count} About ${fit.fits} fit ${card}; longer lines get smaller.` : count, warn };
  return { text: fit?.fits ? `Up to about ${fit.fits} characters fit.` : "", warn };
}

/** The last few words before a cut, for "cuts it after "Thank y"": at most about 12 characters, whole words where it can. */
export function cutTail(shown: string): string {
  const words = shown.trimEnd().split(/\s+/);
  let tail = words.pop() ?? "";
  while (words.length > 0 && tail.length + 1 + (words[words.length - 1]?.length ?? 0) <= 12) tail = `${words.pop() ?? ""} ${tail}`;
  return tail;
}

/**
 * The amber notes under S-10's preview (UX-062): one for each line the card cuts or makes too small to
 * read on stream, naming the line and where it is cut. Lines that fit, or only get a little smaller,
 * have none.
 */
export function fitNotes(fits: readonly LineFit[]): { title: string; text: string }[] {
  const notes: { title: string; text: string }[] = [];
  for (const fit of fits) {
    if (!fit.cut && fit.shrink >= READABLE_SHRINK) continue;
    const name = fit.line === "main" ? "main line" : "second line";
    const where = fit.cut && fit.shown ? ` after "${cutTail(fit.shown)}"` : "";
    const fix = fit.line === "main" ? "Shorten it, or move part of it to the second line." : "Shorten it.";
    if (fit.line === "main")
      notes.push({
        title: "The main line is too long to read on stream",
        text: fit.cut
          ? `The card makes it smaller and cuts it${where}. ${fix}`
          : `The card makes it ${Math.round(fit.shrink * 100)}% of its size, too small to read. ${fix}`,
      });
    else
      notes.push({
        title: `The ${name} is too long for the card`,
        text: fit.cut ? `The card cuts it${where}. ${fix}` : `The card makes it ${Math.round(fit.shrink * 100)}% of its size, too small to read. ${fix}`,
      });
  }
  return notes;
}

/** Where the preview stage (alert-preview.tsx) has got to with its animation. */
export type PreviewStatus = "loading" | "ready" | "missing";

/**
 * Why the preview's Play (S-10, S-13) has nothing to play, or null when it can play: the stage's
 * note (no animation, a preview the Core refused), no preview yet, an animation that could not be
 * loaded, or one still loading. The button is disabled with this as its reason.
 */
export function playBlocked(stage: { preview: boolean; note: string | null; status: PreviewStatus }): string | null {
  if (stage.note) return stage.note;
  if (!stage.preview) return "There is nothing to play yet.";
  if (stage.status === "missing") return "The animation could not be loaded, so there is nothing to play.";
  if (stage.status === "loading") return "The animation is still loading.";
  return null;
}

/** A still moment of an animation for the preview before Play: once the card has landed, before it leaves. */
export function stillTime(durationMs: number, exitMs: number | undefined): number {
  const end = exitMs ?? durationMs;
  return Math.max(0, Math.min(2000, end - 100));
}
