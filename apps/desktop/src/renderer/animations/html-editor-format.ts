/**
 * What an animation's HTML editor works out (S-O87): its effects and sound in the HTML, its times, what can be put in, and what
 * its checks say. Pure, so it is tested alone.
 */
import {
  ANIMATION_LIMITS,
  builtInSound,
  readAnimationTags,
  writeEffect,
  writeSound,
  type AnimationDocument,
  type EffectKind,
  type EffectTag,
  type HtmlAnimation,
  type LookCheck,
  type LookProblem,
  type SoundTag,
} from "@showsteward/protocol";
import { checkRows, isError, lineAt, type CheckRow } from "../overlays/looks-format.js";
import { seconds } from "./animations-format.js";

// ---------------------------------------------------------------- what can be put in

export const VALUES = ["{title}", "{main}", "{second}", "{amount}", "{message}"] as const;
/** Those, then the others this one is shown with: a command's animation may have none of them. */
export const valuesFor = ({ samples }: Pick<HtmlAnimation, "samples">): string[] => [
  ...new Set([...VALUES, ...Object.keys(samples).map((name) => `{${name}}`)]),
];

export const EFFECTS: readonly { readonly kind: EffectKind; readonly label: string }[] = [
  { kind: "confetti", label: "Confetti" },
  { kind: "fireworks", label: "Fireworks" },
  { kind: "hearts", label: "Hearts" },
  { kind: "sparks", label: "Sparks" },
  { kind: "snow", label: "Snow" },
  { kind: "streamers", label: "Streamers" },
];
const EFFECT_NAMES: Readonly<Partial<Record<EffectKind, string>>> = { finale: "Big finish", tickets: "Tickets", light: "Soft light" };
const nameOfEffect = (kind: EffectKind): string => EFFECTS.find((e) => e.kind === kind)?.label ?? EFFECT_NAMES[kind] ?? kind;

/** A line of its own, whatever is before the cursor. */
export const effectCode = (kind: EffectKind): string => `\n${writeEffect(kind)}\n`;

const FROM: Readonly<Record<EffectTag["from"], string>> = {
  top: "from the top",
  bottom: "from the bottom",
  centre: "from the middle",
  corners: "from the corners",
};
/** "Sparks from the bottom, Confetti from the top"; "None". */
export function effectsWords(html: string): string {
  const { effects } = readAnimationTags(html);
  return effects.length === 0 ? "None" : effects.map((e) => `${nameOfEffect(e.kind)} ${FROM[e.from]}`).join(", ");
}
/** The line its first effect is on. */
export function effectLine(html: string): number | null {
  const at = html.search(/<ss-effect\b/i);
  return at < 0 ? null : lineAt(html, at);
}

// ---------------------------------------------------------------- its sound

const SOUND = /\s*<ss-sound\b(?:"[^"]*"|'[^']*'|[^>"'])*>(?:\s*<\/ss-sound>)?/i;
/** Its one sound, or how many there are when a list can't show them. */
export function soundIn(html: string): SoundTag | "none" | number {
  const { sounds } = readAnimationTags(html);
  return sounds.length > 1 ? sounds.length : (sounds[0] ?? "none");
}
/** With this sound in place of the one it has, at the same moment and as loud; null: with none. */
export function withSound(html: string, sound: { readonly name: string } | { readonly asset: string } | null): string {
  const was = soundIn(html);
  if (sound === null) return html.replace(SOUND, "");
  const { asset: _asset, name: _name, trimStart: _start, trimEnd: _end, ...same } = typeof was === "object" ? was : ({} as SoundTag);
  const tag = writeSound(sound, same);
  return typeof was === "object" ? html.replace(SOUND, (whole) => `${/^\s*/.exec(whole)![0]}${tag}`) : `${html.trimEnd()}\n${tag}\n`;
}
export const soundName = ({ name, asset }: Pick<SoundTag, "name" | "asset">, files: readonly { readonly id: string; readonly name: string }[]): string =>
  (name !== null && builtInSound(name)?.name) || (files.find((f) => f.id === asset)?.name ?? "A file of yours");

// ---------------------------------------------------------------- its times

/** "0.6 s", "0.6", "600ms", "0,6" in ms; null when it is no time. */
export function parseSeconds(typed: string): number | null {
  const [, number, unit] = /^\s*(\d{1,5}(?:[.,]\d{1,3})?)\s*(ms|s|seconds?|)\s*$/i.exec(typed) ?? [];
  if (number === undefined) return null;
  return Math.round(Number(number.replace(",", ".")) * (unit!.toLowerCase() === "ms" ? 1 : 1000));
}
export const secondsText = (ms: number): string => `${Number((ms / 1000).toFixed(3))} s`;

export type TimeName = "length" | "comesIn" | "leaves";
export type Times = Pick<HtmlAnimation, "durationMs" | "comesInMs" | "leavesAt">;
export const timeNow = ({ durationMs, comesInMs, leavesAt }: Times, name: TimeName): number =>
  name === "length" ? durationMs : name === "comesIn" ? comesInMs : leavesAt === null ? 0 : durationMs - leavesAt;

/** With one of its times changed, or why it can't be. The way out stays as long as it was when the length changes. */
export function withTime(times: Times, name: TimeName, ms: number): Times | string {
  const { durationMs, comesInMs } = times;
  const out = timeNow(times, "leaves");
  const { minDurationMs, maxDurationMs } = ANIMATION_LIMITS;
  if (name === "length") {
    if (ms < minDurationMs || ms > maxDurationMs) return `From ${minDurationMs / 1000} to ${maxDurationMs / 1000} seconds.`;
    if (comesInMs + out > ms) return `It takes ${seconds(comesInMs + out)} to come in and leave, so it can't be shorter than that.`;
    return { durationMs: ms, comesInMs, leavesAt: times.leavesAt === null ? null : ms - out };
  }
  if (ms + (name === "comesIn" ? out : comesInMs) > durationMs) return `It is ${seconds(durationMs)} long, so there isn't the time.`;
  return name === "comesIn" ? { ...times, comesInMs: ms } : { ...times, leavesAt: ms === 0 ? null : durationMs - ms };
}

/**
 * A time as it is typed: the times with it, or why it can't be. `before` is what they were when the typing began: they are that
 * again once what is typed can't be, as "9" on the way to "90" could.
 */
export function typedTime({ durationMs, comesInMs, leavesAt }: Times, name: TimeName, typed: string): { readonly times: Times; readonly wrong: string | null } {
  const before: Times = { durationMs, comesInMs, leavesAt };
  const ms = parseSeconds(typed);
  const next = ms === null ? "Seconds, such as 0.6." : withTime(before, name, ms);
  return typeof next === "string" ? { times: before, wrong: next } : { times: next, wrong: null };
}

// ---------------------------------------------------------------- its checks

export const LONG_NAME = "xX_TheLegendaryDiamondMiner_2009_Xx";
/** The most a name and an amount are likely to be, for the words that have to fit. */
export function longSamples({ samples }: Pick<HtmlAnimation, "samples">): Record<string, string> {
  const long: Record<string, string> = {
    user: LONG_NAME,
    amount: "£12,345.67",
    bits: "100,000",
    viewers: "123,456",
    message: "Thank you for every single stream this year. ".repeat(4).trim(),
  };
  return Object.fromEntries(Object.entries({ ...long, ...samples }).map(([name, value]) => [name, long[name] ?? value]));
}

/** Frames this long or longer are ones that were missed at 60 a second. */
const MISSED_MS = 25;
/** What playing it once here told: each frame's length, ms. Null until there is enough of it. */
export function smoothRow(frames: readonly number[] | null): CheckRow {
  const text = "Watched while it plays here";
  if (!frames || frames.length < 30) return { tone: "wait", title: "Smooth", text: "Play it to find out" };
  const missed = frames.filter((ms) => ms >= MISSED_MS).length;
  const rate = Math.min(60, Math.round(1000 / (frames.reduce((sum, ms) => sum + ms, 0) / frames.length)));
  return missed / frames.length > 0.05
    ? {
        tone: "warn",
        title: "This drops frames while it moves",
        text: `${rate} frames a second on this PC. A smaller blur, or less that moves at once, would help`,
      }
    : { tone: "good", title: "Smooth", text: `${rate} frames a second. ${text}` };
}
export const fitsRow = (cut: boolean | null): CheckRow =>
  cut === null
    ? { tone: "wait", title: "Words always fit", text: "Trying it with a long name and a large amount" }
    : cut
      ? {
          tone: "warn",
          title: "Some words don't fit",
          text: "Tried with a long name and a large amount. data-fit on the element makes its words smaller until they do",
        }
      : { tone: "good", title: "Words always fit", text: "Tried with a long name and a large amount" };
export const flashRow = (at: number | null): CheckRow =>
  at === null
    ? { tone: "good", title: "No flashing", text: "Nothing in it could harm somebody who is sensitive to it" }
    : { tone: "bad", title: "It flashes strongly", text: `More than three times a second, from ${seconds(at)}. That can harm somebody who is sensitive to it` };

/** Then what keeps it safe, in the words a widget's HTML has. */
export const animationChecks = (check: Pick<LookCheck, "problems" | "bytes" | "parts">, first: readonly CheckRow[]): CheckRow[] => [
  ...first,
  ...checkRows(check, first[0]!).slice(0, 2),
];

export const canSave = (problems: readonly LookProblem[]): boolean => !problems.some(isError);

/** The same but for its name, which is changed elsewhere. */
export const sameWork = (a: AnimationDocument, b: AnimationDocument): boolean => {
  const { name: _a, ...x } = a;
  const { name: _b, ...y } = b;
  return JSON.stringify(x) === JSON.stringify(y);
};
