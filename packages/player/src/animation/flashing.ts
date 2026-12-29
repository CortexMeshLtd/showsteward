/**
 * Flashing. Two things, both of what an animation's CSS says:
 *
 * - softenSteps: with "Reduce flashing" on (`reduceFlashing`), a sudden step in how strongly something shows, this soon after
 *   the last one, is a short fade on the page instead.
 * - checkFlashing: whether anything flashes more than three times in a second. It reads the CSS and needs no page, so the Core
 *   can ask as well as the windows.
 *
 * Based on WCAG 2.3.1 (Three Flashes or Below Threshold): a flash is a pair of opposing changes in brightness of at least 0.1,
 * and more than three in any one second is too many. It is strong, a real risk, when what flashes is more than a quarter of a
 * 10° field of view: 341 x 256 px on a 1024 x 768 screen, scaled to the stage.
 *
 * What the check can't see, it takes to be as bad as it could be: what is behind the overlay, how bright a picture is, how
 * big something is where its rule doesn't say, and the rest of an animation with more in it than is looked at (MOST_TURNS, DEEPEST).
 * It takes a file from anybody, so whatever is written in it takes no longer than that. Particles are small and soft, and aren't checked.
 */
import type { AnimationDocument } from "@showsteward/protocol";

/** Smallest change in how strongly something shows that counts. */
export const FLASH_STEP = 0.1;
/** More flashes than this in one second is too many. */
export const MAX_FLASHES_PER_SECOND = 3;
/** Shorter than any screen shows: a round that is, counts as this long. */
const SHORTEST_ROUND_MS = 5;
/** The most keyframes looked at in one animation, each round again, and the most rules inside each other. */
const MOST_TURNS = 400_000;
const DEEPEST = 20;
/** With "Reduce flashing", a step this soon after the last one is a fade. */
export const FLASH_HOLD_MS = 334;

const STEPS = /^step/;

/** The animations on a page now. Asked again whenever new ones start: a rule is only read once for each. */
export function softenSteps(root: HTMLElement): void {
  const on = (root.getRootNode?.() ?? null) as (Node & Partial<DocumentOrShadowRoot>) | null;
  for (const { effect } of on?.getAnimations?.() ?? []) {
    const frames = (effect as Partial<KeyframeEffect> | null)?.getKeyframes?.() ?? [];
    const lasts = Number(effect?.getComputedTiming().duration) || 0;
    let changed = false;
    const soft = frames.map(({ computedOffset, ...frame }, i) => {
      const next = frames[i + 1];
      if (frame.opacity === undefined || next?.opacity === undefined || !STEPS.test(frame.easing)) return frame;
      if ((next.computedOffset - computedOffset) * lasts >= FLASH_HOLD_MS) return frame;
      changed = true;
      return { ...frame, offset: computedOffset, easing: "linear" };
    });
    if (changed) (effect as KeyframeEffect).setKeyframes(soft);
  }
}

export interface FlashFinding {
  /** When the flashing starts and ends, ms. */
  readonly start: number;
  readonly end: number;
  /** The most flashes in any one second in that time. */
  readonly flashesPerSecond: number;
  /** What flashes: the CSS's own names for it, ".bulbs". */
  readonly parts: readonly string[];
  /** The line of the CSS its animation is on. */
  readonly line: number;
  /** It is over the limit in size: this is the strong flashing to warn about. */
  readonly strong: boolean;
}

export interface FlashCheck {
  /** No strong flashing found. */
  readonly ok: boolean;
  /** Every time something flashes more than three times a second, strong or not, in time order. */
  readonly findings: readonly FlashFinding[];
  /** The area limit for this stage, px². */
  readonly limitArea: number;
}

/** A quarter of a 10° field (341 x 256 px at 1024 x 768), scaled to a stage. */
export function flashAreaLimit(stage: { readonly width: number; readonly height: number }): number {
  return 0.25 * ((341 * stage.width) / 1024) * ((256 * stage.height) / 768);
}

interface Rule {
  readonly at: number;
  readonly name: string;
  readonly inside: string;
}
/** The rules of some CSS, and what is in each. Comments and strings hold no braces here: they are taken out first. */
function rulesIn(css: string, from = 0): Rule[] {
  const rules: Rule[] = [];
  let start = 0;
  let depth = 0;
  let open = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{" && depth++ === 0) open = i;
    else if (css[i] === "}" && depth > 0 && --depth === 0) {
      const name = css.slice(start, open);
      const lead = name.length - name.trimStart().length;
      rules.push({ at: from + start + lead, name: name.trim(), inside: css.slice(open + 1, i) });
      start = i + 1;
    } else if (css[i] === ";" && depth === 0) start = i + 1;
  }
  return rules;
}
const blank = (text: string): string => text.replace(/[^\n]/g, " ");
/** The CSS with its comments and strings blank, in one pass: what never ends goes on to the end, or to the end of its line. */
function bare(css: string): string {
  let out = "";
  let from = 0;
  let i = 0;
  while (i < css.length) {
    const sign = css[i]!;
    let to = i;
    if (sign === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      to = end < 0 ? css.length : end + 2;
    } else if (sign === '"' || sign === "'") {
      to = i + 1;
      while (to < css.length && css[to] !== sign && css[to] !== "\n") to += css[to] === "\\" ? 2 : 1;
      to = Math.min(css.length, to + 1);
    }
    if (to === i) i++;
    else {
      out += css.slice(from, i) + blank(css.slice(i, to));
      from = i = to;
    }
  }
  return out + css.slice(from);
}
/** What it says for a property, last one first in force. */
const valueOf = (inside: string, property: string): string | undefined =>
  [...inside.matchAll(new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+)`, "gi"))].at(-1)?.[1]?.trim();

interface Frame {
  readonly at: number;
  readonly value: number;
}
/** How strongly something shows, by its keyframes: its opacity, whether it is there, and how bright a filter makes it. */
function strengthsOf(inside: string): Frame[] {
  const strength = (said: string): number | null => {
    const number = (text: string): number => Number.parseFloat(text) / (text.trim().endsWith("%") ? 100 : 1);
    const opacity = valueOf(said, "opacity");
    if (opacity !== undefined && Number.isFinite(number(opacity))) return Math.min(1, Math.max(0, number(opacity)));
    const seen = valueOf(said, "visibility");
    if (seen !== undefined) return seen.startsWith("visible") ? 1 : 0;
    const bright = /brightness\(([^)]+)\)/.exec(valueOf(said, "filter") ?? "")?.[1];
    return bright === undefined ? null : Math.min(1, Math.max(0, number(bright) / 2));
  };
  return rulesIn(inside)
    .flatMap(({ name, inside: said }) => {
      const value = strength(said);
      return value === null
        ? []
        : name.split(",").map((at): Frame => ({ at: at.trim() === "from" ? 0 : at.trim() === "to" ? 1 : Number.parseFloat(at) / 100, value }));
    })
    .filter((f) => Number.isFinite(f.at))
    .sort((a, b) => a.at - b.at);
}

const time = (text: string): number => Number.parseFloat(text) * (/ms$/i.test(text) ? 1 : 1000);
interface Use {
  readonly name: string;
  readonly lasts: number;
  readonly delay: number;
  readonly times: number;
  readonly turns: boolean;
}
/** The animations one rule starts, by the shorthand. */
const usesIn = (value: string, names: ReadonlySet<string>): Use[] =>
  value
    .replace(/\([^()]*\)/g, (inside) => inside.replaceAll(",", " "))
    .split(",")
    .flatMap((one) => {
      const words = one.trim().split(/\s+/);
      const name = words.find((w) => names.has(w));
      if (name === undefined) return [];
      const [lasts = 0, delay = 0] = words.filter((w) => /^-?[\d.]+m?s$/i.test(w)).map(time);
      const times = words.includes("infinite") ? Infinity : Number(words.find((w) => /^\d+(?:\.\d+)?$/.test(w)) ?? 1);
      return [{ name, lasts, delay, times, turns: words.some((w) => w.startsWith("alternate")) }];
    });

/** When how strongly it shows turns round by enough to be seen, ms from the animation's start. */
function turnsOf(frames: readonly Frame[], { lasts: said, times, delay: from, turns }: Use, endMs: number): number[] {
  const lasts = Math.max(SHORTEST_ROUND_MS, said);
  // Longer ago than this is no different, and is a number that can still be counted on from.
  const delay = Math.max(-1e9, from);
  const out: number[] = [];
  let [dir, extreme] = [0, frames[0]!.value];
  const say = (at: number, value: number): void => {
    if (Math.sign(value - extreme) === dir || (dir === 0 && value === extreme)) return void (extreme = value);
    if (Math.abs(value - extreme) < FLASH_STEP) return;
    dir = Math.sign(value - extreme);
    extreme = value;
    out.push(at);
  };
  if (said <= 0) return [];
  // Before its start there is nothing to see.
  for (let round = Math.max(0, Math.min(times, Math.floor(-delay / lasts))); round < times && delay + round * lasts < endMs; round++) {
    const order = turns && round % 2 === 1 ? [...frames].reverse().map((f) => ({ ...f, at: 1 - f.at })) : frames;
    order.forEach((frame) => {
      const at = delay + (round + frame.at) * lasts;
      if (at <= endMs && at >= 0) say(at, frame.value);
    });
  }
  return out;
}

/** Stretches of time with more than three flashes in some second, and the most in one second. */
function tooFast(times: readonly number[]): { start: number; end: number; flashes: number }[] {
  const spans: { start: number; end: number; flashes: number }[] = [];
  let j = 0;
  times.forEach((from, i) => {
    j = Math.max(i, j);
    while (j + 1 < times.length && times[j + 1]! < from + 1000) j++;
    const flashes = Math.floor((j - i + 1) / 2);
    if (flashes <= MAX_FLASHES_PER_SECOND) return;
    const last = spans.at(-1);
    if (last && from <= last.end) Object.assign(last, { end: Math.max(last.end, times[j]!), flashes: Math.max(last.flashes, flashes) });
    else spans.push({ start: from, end: times[j]!, flashes });
  });
  return spans;
}

/** Checks an animation for flashing. A video isn't looked into. */
export function checkFlashing(doc: AnimationDocument): FlashCheck {
  const limitArea = Math.round(flashAreaLimit(doc.stage));
  if (doc.kind !== "html") return { ok: true, findings: [], limitArea };
  const css = bare(doc.css);
  const frames = new Map<string, Frame[]>();
  const rules: Rule[] = [];
  /** There is more of it than was looked at. */
  let more = false;
  const read = (all: readonly Rule[], depth = 0): void => {
    for (const rule of all) {
      const [, name] = /^@(?:-webkit-)?keyframes\s+(\S+)/i.exec(rule.name) ?? [];
      if (name !== undefined) frames.set(name, strengthsOf(rule.inside));
      else if (rule.name.startsWith("@")) {
        if (depth < DEEPEST) read(rulesIn(rule.inside, rule.at + rule.name.length + 1), depth + 1);
        else more = true;
      } else rules.push(rule);
    }
  };
  read(rulesIn(css));
  const names = new Set([...frames].filter(([, f]) => f.length > 1).map(([name]) => name));
  const findings: FlashFinding[] = [];
  const lines: number[] = [];
  for (let at = css.indexOf("\n"); at >= 0; at = css.indexOf("\n", at + 1)) lines.push(at);
  const lineOf = (at: number): number => {
    let [low, high] = [0, lines.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (lines[middle]! < at) low = middle + 1;
      else high = middle;
    }
    return low + 1;
  };
  let left = MOST_TURNS;
  for (const { at, name, inside } of rules) {
    const size = (property: string, all: number): number => {
      const [, number, unit] = /^([\d.]+)(px|%)$/.exec(valueOf(inside, property) ?? "") ?? [];
      return number === undefined ? all : unit === "%" ? (all * Number(number)) / 100 : Number(number);
    };
    const area = size("width", doc.stage.width) * size("height", doc.stage.height);
    for (const use of usesIn(valueOf(inside, "animation") ?? "", names)) {
      const lasts = Math.max(SHORTEST_ROUND_MS, use.lasts);
      left -= frames.get(use.name)!.length * Math.ceil(Math.min(use.times, doc.durationMs / lasts));
      if (left < 0) {
        more = true;
        break;
      }
      for (const { start, end, flashes } of tooFast(turnsOf(frames.get(use.name)!, use, doc.durationMs)))
        findings.push({
          start: Math.round(start),
          end: Math.round(end),
          flashesPerSecond: flashes,
          parts: [name.replace(/\s+/g, " ")],
          line: lineOf(at),
          strong: area > limitArea,
        });
    }
  }
  if (more)
    findings.push({
      ...{ start: 0, end: doc.durationMs, flashesPerSecond: MAX_FLASHES_PER_SECOND + 1 },
      ...{ parts: ["more animations than can be checked"], line: 1, strong: true },
    });
  findings.sort((a, b) => a.start - b.start);
  return { ok: !findings.some((f) => f.strong), findings, limitArea };
}
