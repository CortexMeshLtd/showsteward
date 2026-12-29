/**
 * The emote wall (O-12, S-O14): emotes used in chat float up over the stream, and when several
 * people send the same emote it bursts big in the middle.
 *
 * - It reads the chat lines the overlay already gets ("overlay.chat.message"): each emote fragment
 *   is Twitch's picture by id. With `emoji` on,
 *   emoji typed in the message float too. Commands (messages starting with "!") and the bots the
 *   chat on stream hides (`hiddenNames`, which the Core copies from the chat widgets) are ignored.
 * - One message adds at most `perMessage` emotes. At most `max` are on screen at once; while it is
 *   full a new emote waits up to 2 seconds for room and is then skipped, so the wall never plays
 *   catch-up long after the moment.
 * - Each emote rises from the bottom edge at a slightly different speed and drift and fades out
 *   near the top (about 5 seconds at Normal). All motion is CSS.
 * - It is drawn by the theme's HTML, or the streamer's own (decision 96): a list of the emotes there are, and a list with the combo
 *   while there is one. Which ones, how many and for how long is this widget's; how they move is the HTML's.
 * - A combo starts when `comboAt` different people send the same emote within 10 seconds (one
 *   person repeating it never does): its floating copies gather in the middle, it bursts big with
 *   rays behind it, and the label counts up as more people join. It stays 3 seconds after the last
 *   one, then shrinks away. Only one combo shows at a time.
 * - The pictures come from the Core, as the chat's do (/chat-pictures/e.<id>). One that can't be had (an emote Twitch has
 *   removed) shows as a tile with the emote's name.
 * - It never queues with alerts and makes no sound.
 *
 * Props:
 *   on           the wall works (true, the default) or shows nothing
 *   max          on screen at once, 5 to 60, default 20
 *   perMessage   the most one message adds, 1 to 10, default 3
 *   speed        "slow", "normal" (default) or "fast"
 *   size         an emote's size in canvas pixels, 24 to 200, default 72
 *   emoji        emoji typed in chat float too, default false
 *   combo        the combo burst, default true
 *   comboAt      different people that start a combo, 2 to 20, default 3
 *   comboLabel   "creepHug ×8" under the burst, default true
 *   hiddenNames  names whose messages are ignored (from the Core)
 *   sample       the Studio's previews only: made-up emotes float, and there is a combo while it says of how many. The Core never sends it
 *   look         "marquee" (default), "clean", "neon" or "cosy": the combo label's look
 */
import {
  EMOTE_WALL_LIMITS,
  EMOTE_WALL_SPEEDS,
  fail,
  ok,
  overlayEmotePath,
  type EmoteWallSpeed,
  type LookItem,
  type LookPiece,
  type Result,
} from "@showsteward/protocol";
import { parseChatLine, WIDGET_EVENTS, type ChatLine } from "./feed-events.js";
import type { LookNow } from "../looks/look-now.js";
import { parseLook, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface EmoteWallProps {
  readonly on: boolean;
  readonly max: number;
  readonly perMessage: number;
  readonly speed: EmoteWallSpeed;
  readonly size: number;
  readonly emoji: boolean;
  readonly combo: boolean;
  readonly comboAt: number;
  readonly comboLabel: boolean;
  readonly hiddenNames: readonly string[];
  readonly look: OverlayLook;
  readonly sample: { readonly combo: number | null } | null;
}

const L = EMOTE_WALL_LIMITS;

export const EMOTE_WALL_DEFAULTS = {
  on: true,
  max: L.defaultOnScreen,
  perMessage: L.defaultPerMessage,
  speed: "normal",
  size: L.defaultSize,
  emoji: false,
  combo: true,
  comboAt: L.defaultComboAt,
  comboLabel: true,
} as const;

/** How long an emote takes to cross, by speed; each one varies by up to 15% either way. */
export const EMOTE_WALL_RISE_MS: Readonly<Record<EmoteWallSpeed, number>> = { slow: 7_500, normal: 5_000, fast: 3_200 };
/** Gathering in the middle when a combo starts, and the combo shrinking away. */
export const EMOTE_WALL_MOVE_MS = 500;
/** Most emotes waiting for room at once; more are skipped straight away. */
const MAX_WAITING = 200;

const wholeIn = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

function parseSample(raw: unknown): EmoteWallProps["sample"] {
  if (typeof raw !== "object" || raw === null) return null;
  const { combo } = raw as Record<string, unknown>;
  return { combo: wholeIn(combo, 1, 1_000) ? combo : null };
}

export function parseEmoteWallProps(raw: RawProps): Result<EmoteWallProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const p = { ...EMOTE_WALL_DEFAULTS, ...raw } as Record<string, unknown>;
  for (const key of ["on", "emoji", "combo", "comboLabel"]) if (typeof p[key] !== "boolean") return fail(`${key} must be true or false`);
  if (!wholeIn(p.max, L.minOnScreen, L.maxOnScreen)) return fail(`max must be a whole number from ${L.minOnScreen} to ${L.maxOnScreen}`);
  if (!wholeIn(p.perMessage, L.minPerMessage, L.maxPerMessage)) return fail(`perMessage must be a whole number from ${L.minPerMessage} to ${L.maxPerMessage}`);
  if (!(EMOTE_WALL_SPEEDS as readonly unknown[]).includes(p.speed)) return fail(`speed must be ${EMOTE_WALL_SPEEDS.join(", ")}`);
  if (!wholeIn(p.size, L.minSize, L.maxSize)) return fail(`size must be a whole number from ${L.minSize} to ${L.maxSize}`);
  if (!wholeIn(p.comboAt, L.minComboAt, L.maxComboAt)) return fail(`comboAt must be a whole number from ${L.minComboAt} to ${L.maxComboAt}`);
  const names = p.hiddenNames ?? [];
  if (!Array.isArray(names) || names.length > 200 || !names.every((n) => typeof n === "string" && n.length <= 64))
    return fail("hiddenNames must be a list of names");
  return ok({
    on: p.on as boolean,
    max: p.max,
    perMessage: p.perMessage,
    speed: p.speed as EmoteWallSpeed,
    size: p.size,
    emoji: p.emoji as boolean,
    combo: p.combo as boolean,
    comboAt: p.comboAt,
    comboLabel: p.comboLabel as boolean,
    hiddenNames: (names as string[]).map((n) => n.trim().toLowerCase()).filter((n) => n !== ""),
    look: look.value,
    sample: parseSample(raw.sample),
  });
}

/** One emote as the wall draws it: a Twitch emote (by id) or an emoji. `key` is the same for the same emote. */
export interface WallEmote {
  readonly key: string;
  /** The emote's name ("creepHug") or the emoji itself. */
  readonly text: string;
  /** Twitch's emote id; absent for an emoji. */
  readonly id?: string;
}

// An emoji: a pictograph, with its variation selector, skin tone and joined parts ("👩‍🚀").
const EMOJI = /\p{Extended_Pictographic}(?:️|\p{EMod})*(?:‍\p{Extended_Pictographic}(?:️|\p{EMod})*)*/gu;

/** The emotes of a chat line, in order: emote fragments, and emoji in its text when `emoji` is on. */
export function emotesOf(line: ChatLine, emoji: boolean): WallEmote[] {
  const out: WallEmote[] = [];
  for (const fragment of line.fragments) {
    if ("emote" in fragment) out.push({ key: `emote:${fragment.emote}`, text: fragment.text.trim() || fragment.emote, id: fragment.emote });
    else if (emoji) for (const match of fragment.text.matchAll(EMOJI)) out.push({ key: `emoji:${match[0]}`, text: match[0] });
  }
  return out;
}

const plainText = (line: ChatLine): string => line.fragments.map((f) => f.text).join("");

/** Where and how fast one goes up. */
interface Path {
  /** 0 to 92, in hundredths of the wall's width. */
  readonly left: number;
  readonly drift: number;
  readonly ms: number;
  readonly chance: number;
}

interface Floating {
  readonly emote: WallEmote;
  readonly key: string;
  readonly path: Path;
  /** By the steady clock. */
  readonly began: number;
  gathering: boolean;
  cancel: () => void;
}

interface Waiting {
  readonly emote: WallEmote;
  readonly until: number;
}

interface Combo {
  readonly emote: WallEmote;
  readonly key: string;
  readonly people: Set<string>;
  stop: (() => void) | null;
  leaving: boolean;
}

/** What a made-up wall is of: an emoji, and emotes everybody on Twitch has. */
const SAMPLE_EMOTES: readonly WallEmote[] = [
  { key: "emote:25", text: "Kappa", id: "25" },
  { key: "emoji:🎉", text: "🎉" },
  { key: "emote:425618", text: "LUL", id: "425618" },
  { key: "emoji:💜", text: "💜" },
  { key: "emote:30259", text: "HeyGuys", id: "30259" },
];
const SAMPLE_FLOATING = 8;
/** 0 to 1, evenly spread, and the same every time. */
const spread = (i: number, by: number): number => (i * by) % 1;

const pieceOf = ({ text, id }: WallEmote): LookPiece => {
  const picture = id === undefined ? null : overlayEmotePath(id);
  return { text, alone: true, ...(picture === null ? {} : { picture }), ...(id === undefined ? { emoji: true } : {}) };
};

/** One of those that float, `gone` ms on its way. */
function emoteItem({ emote, key, path, gathering }: Pick<Floating, "emote" | "key" | "path" | "gathering">, gone: number): LookItem {
  const passed = Math.round(Math.min(path.ms, Math.max(0, gone))) / 1000;
  return {
    key,
    // Nothing about it changes on its way but that it gathers: where it has got to is for HTML that comes on meanwhile.
    turn: gathering ? 2 : 1,
    texts: { emote: emote.text },
    pieces: { emote: [pieceOf(emote)] },
    vars: { "--left": path.left, "--drift": path.drift, "--seconds": path.ms / 1000, "--passed": passed, "--chance": path.chance },
    classes: gathering ? ["gathering"] : [],
    pulse: [],
    lives: true,
  };
}
const wallOf = (
  { size, comboLabel }: EmoteWallProps,
  emote: readonly LookItem[],
  combo: Pick<Combo, "emote" | "key" | "people" | "leaving"> | null,
): LookNow => ({
  texts: {},
  vars: { "--size": size },
  classes: [],
  lists: {
    emote,
    combo: combo
      ? [
          {
            key: combo.key,
            texts: { emote: combo.emote.text, name: combo.emote.text, times: `×${combo.people.size}`, people: `${combo.people.size} people at once` },
            pieces: { emote: [pieceOf(combo.emote)] },
            vars: { "--people": combo.people.size },
            classes: [...(comboLabel ? [] : ["no-label"]), ...(combo.leaving ? ["going"] : [])],
            pulse: [],
          },
        ]
      : [],
  },
  newness: null,
  size: null,
  align: "center",
});

const samplePath = (i: number, { speed, size }: EmoteWallProps): Path => ({
  ms: Math.round(EMOTE_WALL_RISE_MS[speed] * (0.85 + spread(i, 0.37) * 0.3)),
  left: Math.round(spread(i, 0.618) * 92),
  drift: Math.round((spread(i, 0.71) - 0.5) * 3 * size),
  chance: spread(i, 0.23),
});
const sampleEmote = (i: number): WallEmote => SAMPLE_EMOTES[i % SAMPLE_EMOTES.length]!;
const people = (count: number): string[] => Array.from({ length: count }, (_, i) => String(i));

/** The previews' made-up wall, standing still. */
export function sampleWallNow(props: EmoteWallProps): LookNow | null {
  const { sample, max } = props;
  if (!sample) return null;
  const floating = Array.from({ length: Math.min(max, SAMPLE_FLOATING) }, (_, i) => {
    const path = samplePath(i, props);
    return emoteItem({ emote: sampleEmote(i), key: String(i), path, gathering: false }, (path.ms * i) / SAMPLE_FLOATING);
  });
  return wallOf(
    props,
    floating,
    sample.combo === null ? null : { emote: SAMPLE_EMOTES[0]!, key: "combo", people: new Set(people(sample.combo)), leaving: false },
  );
}

function mountEmoteWall(ctx: WidgetContext, first: EmoteWallProps) {
  let props = first;
  const floating = new Set<Floating>();
  let waiting: Waiting[] = [];
  /** Who sent each emote lately: key -> person -> when. */
  const seen = new Map<string, Map<string, number>>();
  let combo: Combo | null = null;
  /** One more for each that is ever there, so no two are the same item. */
  let made = 0;
  /** The made-up wall is going. */
  let sampling = false;

  const drop = (f: Floating): void => {
    f.cancel();
    floating.delete(f);
    ctx.listsChanged();
  };

  /** Room was made: the oldest waiting emote that has not waited too long goes up. */
  const drain = (): void => {
    const now = ctx.now();
    waiting = waiting.filter((w) => w.until >= now);
    while (floating.size < props.max && waiting.length > 0) rise(waiting.shift()!.emote);
  };

  /** `gone`: how long it is already on its way. */
  const rise = (emote: WallEmote, path = anyPath(), gone = 0): void => {
    const f: Floating = { emote, key: String(++made), path, began: ctx.steady() - gone, gathering: false, cancel: () => {} };
    f.cancel = ctx.later(() => {
      drop(f);
      if (sampling) sampleRise(0);
      drain();
    }, path.ms - gone);
    floating.add(f);
    ctx.listsChanged();
  };
  const anyPath = (): Path => ({
    ms: Math.round(EMOTE_WALL_RISE_MS[props.speed] * (0.85 + Math.random() * 0.3)),
    left: Math.round(Math.random() * 920) / 10,
    drift: Math.round((Math.random() - 0.5) * 6 * props.size) / 2,
    chance: Math.round(Math.random() * 1000) / 1000,
  });

  const float = (emote: WallEmote): void => {
    if (floating.size < props.max) return rise(emote);
    if (waiting.length < MAX_WAITING) waiting.push({ emote, until: ctx.now() + L.waitMs });
  };

  const wallNow = (): LookNow =>
    wallOf(
      props,
      Array.from(floating, (f) => emoteItem(f, ctx.steady() - f.began)),
      combo,
    );
  const comboGone = (): void => {
    combo = null;
    ctx.listsChanged();
  };

  const endCombo = (): void => {
    const c = combo;
    if (!c || c.leaving) return;
    c.stop?.();
    c.leaving = true;
    ctx.listsChanged();
    c.stop = ctx.later(() => {
      if (combo !== c) return;
      comboGone();
      seen.delete(c.emote.key);
    }, EMOTE_WALL_MOVE_MS);
  };

  const stay = (c: Combo): void => {
    c.stop?.();
    c.stop = ctx.later(endCombo, L.comboStayMs);
  };

  const startCombo = (emote: WallEmote, who: Iterable<string>): void => {
    const c: Combo = { emote, key: String(++made), people: new Set(who), stop: null, leaving: false };
    combo = c;
    // Its floating copies gather in the middle, then go.
    for (const f of [...floating]) {
      if (f.emote.key !== emote.key) continue;
      f.cancel();
      f.gathering = true;
      f.cancel = ctx.later(() => {
        drop(f);
        drain();
      }, EMOTE_WALL_MOVE_MS);
    }
    waiting = waiting.filter((w) => w.emote.key !== emote.key);
    ctx.listsChanged();
    stay(c);
  };

  /** Counts a person sending an emote; true when the combo for it has it (so it does not float). */
  const countForCombo = (emote: WallEmote, person: string): boolean => {
    if (!props.combo) return false;
    const now = ctx.now();
    if (combo && !combo.leaving && combo.emote.key === emote.key) {
      combo.people.add(person);
      ctx.listsChanged();
      stay(combo);
      return true;
    }
    const senders = seen.get(emote.key) ?? new Map<string, number>();
    senders.set(person, now);
    for (const [who, at] of senders) if (now - at > L.comboWindowMs) senders.delete(who);
    seen.set(emote.key, senders);
    // Forget emotes nobody has sent lately.
    if (seen.size > 500) for (const [key, s] of seen) if ([...s.values()].every((at) => now - at > L.comboWindowMs)) seen.delete(key);
    if (senders.size >= props.comboAt && !combo) {
      startCombo(emote, senders.keys());
      return true;
    }
    return false;
  };

  const onLine = (line: ChatLine): void => {
    if (!props.on) return;
    if (plainText(line).trimStart().startsWith("!") || props.hiddenNames.includes(line.name.trim().toLowerCase())) return;
    const emotes = emotesOf(line, props.emoji);
    if (emotes.length === 0) return;
    const person = line.userId;
    // Each emote once per message for combos; up to perMessage of them float.
    const counted = new Set<string>();
    let added = 0;
    for (const emote of emotes) {
      const joined = !counted.has(emote.key) && countForCombo(emote, person);
      counted.add(emote.key);
      if (joined || (combo && !combo.leaving && combo.emote.key === emote.key)) continue;
      if (added >= props.perMessage) continue;
      added += 1;
      float(emote);
    }
  };

  const clear = (): void => {
    for (const f of [...floating]) drop(f);
    waiting = [];
    seen.clear();
    combo?.stop?.();
    comboGone();
  };

  /** The previews' wall: as full as it would be a while in, so there is something to see at once. */
  const drawSample = (): void => {
    const { sample } = props;
    if (!sample) {
      if (!sampling) return;
      sampling = false;
      for (const f of [...floating]) drop(f);
      return endCombo();
    }
    if (!sampling) {
      sampling = true;
      for (let i = 0; i < Math.min(props.max, SAMPLE_FLOATING); i++) sampleRise(i / SAMPLE_FLOATING);
    }
    if (sample.combo === null) return endCombo();
    const who = people(sample.combo);
    if (combo && !combo.leaving) for (const person of who) combo.people.add(person);
    else {
      combo?.stop?.();
      startCombo(SAMPLE_EMOTES[0]!, who);
    }
    // It stays for as long as it is asked for.
    combo?.stop?.();
    ctx.listsChanged();
  };
  /** `gone`: how much of its way it has had, 0 to 1. */
  const sampleRise = (gone: number): void => {
    const path = samplePath(made, props);
    rise(sampleEmote(made), path, path.ms * gone);
  };

  drawSample();
  ctx.on(WIDGET_EVENTS.chatMessage, (event) => {
    const line = parseChatLine(event.payload);
    // D-35: only the streamer's own chat fills the wall, not other channels in shared chat.
    if (line.ok && !line.value.source) onLine(line.value);
  });

  return {
    update(next: EmoteWallProps) {
      const off = props.on && !next.on;
      props = next;
      if (off) clear();
      drawSample();
      // A smaller limit: the newest over it go at once.
      while (floating.size > props.max) {
        const last = Array.from(floating).pop();
        if (!last) break;
        drop(last);
      }
    },
    shows: () => (floating.size === 0 && !combo ? null : wallNow()),
    unmount: clear,
  };
}

export const emoteWall: WidgetDefinition<EmoteWallProps> = {
  type: "emote-wall",
  props: parseEmoteWallProps,
  mount: mountEmoteWall,
};
