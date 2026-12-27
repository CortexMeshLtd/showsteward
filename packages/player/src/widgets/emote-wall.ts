/**
 * The emote wall (O-12, S-O14): emotes used in chat float up over the stream, and when several
 * people send the same emote it bursts big in the middle.
 *
 * - It reads the chat lines the overlay already gets ("overlay.chat.message"): each emote fragment
 *   is Twitch's picture by id (static-cdn.jtvnw.net, as the chat widget draws it). With `emoji` on,
 *   emoji typed in the message float too. Commands (messages starting with "!") and the bots the
 *   chat on stream hides (`hiddenNames`, which the Core copies from the chat widgets) are ignored.
 * - One message adds at most `perMessage` emotes. At most `max` are on screen at once; while it is
 *   full a new emote waits up to 2 seconds for room and is then skipped, so the wall never plays
 *   catch-up long after the moment.
 * - Each emote rises from the bottom edge at a slightly different speed and drift and fades out
 *   near the top (about 5 seconds at Normal). All motion is CSS (transform and opacity).
 * - A combo starts when `comboAt` different people send the same emote within 10 seconds (one
 *   person repeating it never does): its floating copies gather in the middle, it bursts big with
 *   rays behind it, and the label counts up as more people join. It stays 3 seconds after the last
 *   one, then shrinks away. Only one combo shows at a time.
 * - A picture that will not load (an emote Twitch has removed, or a window that may not load
 *   Twitch's pictures) shows as a tile with the emote's name.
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
 *   look         "marquee" (default), "clean", "neon" or "cosy": the combo label's look
 */
import { EMOTE_WALL_LIMITS, EMOTE_WALL_SPEEDS, fail, ok, type EmoteWallSpeed, type Result } from "@showsteward/protocol";
import { emoteUrl } from "./chat.js";
import { parseChatLine, WIDGET_EVENTS, type ChatLine } from "./feed-events.js";
import { applyLook, parseLook, type OverlayLook } from "./look.js";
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

interface Floating {
  readonly emote: WallEmote;
  readonly element: HTMLElement;
  cancel: () => void;
}

interface Waiting {
  readonly emote: WallEmote;
  readonly until: number;
}

interface Combo {
  readonly emote: WallEmote;
  readonly people: Set<string>;
  stop: (() => void) | null;
  leaving: boolean;
}

function mountEmoteWall(ctx: WidgetContext, first: EmoteWallProps) {
  const doc = ctx.element.ownerDocument;
  const root = ctx.element;
  root.classList.add("ss-ewall");
  const field = doc.createElement("div");
  field.className = "ss-ewall__field";
  const burst = doc.createElement("div");
  burst.className = "ss-ewall__combo";
  burst.hidden = true;
  const rays = doc.createElement("div");
  rays.className = "ss-ewall__rays";
  const big = doc.createElement("div");
  big.className = "ss-ewall__big";
  const label = doc.createElement("div");
  label.className = "ss-card ss-ewall__label";
  const labelName = doc.createElement("span");
  labelName.className = "ss-ewall__label-name";
  const times = doc.createElement("span");
  times.className = "ss-ewall__times";
  const people = doc.createElement("small");
  people.className = "ss-ewall__people";
  label.append(labelName, times, people);
  burst.append(rays, big, label);
  root.append(field, burst);

  let props = first;
  const floating = new Set<Floating>();
  let waiting: Waiting[] = [];
  /** Who sent each emote lately: key -> person -> when. */
  const seen = new Map<string, Map<string, number>>();
  let combo: Combo | null = null;

  /**
   * An emote in its holder: Twitch's picture, the emoji, or (no picture, or it will not load) a
   * tile with its name. The holder places and moves it; the picture is drawn inside at its size.
   */
  const picture = (emote: WallEmote, className: string): HTMLElement => {
    const holder = doc.createElement("span");
    holder.className = className;
    const words = (kind: "tile" | "emoji"): HTMLElement => {
      const span = doc.createElement("span");
      span.className = `ss-ewall__pic ss-ewall__${kind}`;
      span.textContent = emote.text;
      holder.dataset.kind = kind;
      return span;
    };
    if (emote.id) {
      const img = doc.createElement("img");
      img.className = "ss-ewall__pic ss-ewall__img";
      img.alt = emote.text;
      img.decoding = "async";
      img.draggable = false;
      img.addEventListener("error", () => img.replaceWith(words("tile")));
      img.src = emoteUrl(emote.id);
      holder.dataset.kind = "picture";
      holder.append(img);
    } else holder.append(words("emoji"));
    return holder;
  };

  const style = (): void => {
    applyLook(root, props.look);
    root.style.setProperty("--ss-ewall-size", `${props.size}px`);
    root.dataset.speed = props.speed;
    label.hidden = !props.comboLabel;
  };

  const drop = (f: Floating): void => {
    f.cancel();
    f.element.remove();
    floating.delete(f);
  };

  /** Room was made: the oldest waiting emote that has not waited too long goes up. */
  const drain = (): void => {
    const now = ctx.now();
    waiting = waiting.filter((w) => w.until >= now);
    while (floating.size < props.max && waiting.length > 0) rise(waiting.shift()!.emote);
  };

  const rise = (emote: WallEmote): void => {
    const element = picture(emote, "ss-ewall__emote");
    const ms = Math.round(EMOTE_WALL_RISE_MS[props.speed] * (0.85 + Math.random() * 0.3));
    element.style.setProperty("left", `${(Math.random() * 92).toFixed(1)}%`);
    element.style.setProperty("--ss-ewall-drift", `${Math.round((Math.random() - 0.5) * 6 * props.size) / 2}px`);
    element.style.setProperty("--ss-ewall-ms", `${ms}ms`);
    field.append(element);
    const f: Floating = { emote, element, cancel: () => {} };
    f.cancel = ctx.later(() => {
      drop(f);
      drain();
    }, ms);
    floating.add(f);
  };

  const float = (emote: WallEmote): void => {
    if (floating.size < props.max) return rise(emote);
    if (waiting.length < MAX_WAITING) waiting.push({ emote, until: ctx.now() + L.waitMs });
  };

  const showCount = (c: Combo): void => {
    const n = c.people.size;
    times.textContent = `×${n}`;
    people.textContent = `${n} people at once`;
  };

  const endCombo = (): void => {
    const c = combo;
    if (!c || c.leaving) return;
    c.leaving = true;
    burst.classList.add("is-leaving");
    c.stop = ctx.later(() => {
      if (combo !== c) return;
      combo = null;
      burst.hidden = true;
      burst.classList.remove("is-leaving");
      big.replaceChildren();
      seen.delete(c.emote.key);
    }, EMOTE_WALL_MOVE_MS);
  };

  const stay = (c: Combo): void => {
    c.stop?.();
    c.stop = ctx.later(endCombo, L.comboStayMs);
  };

  const startCombo = (emote: WallEmote, who: Iterable<string>): void => {
    const c: Combo = { emote, people: new Set(who), stop: null, leaving: false };
    combo = c;
    big.replaceChildren(picture(emote, "ss-ewall__big-emote"));
    labelName.textContent = emote.text;
    showCount(c);
    burst.classList.remove("is-leaving");
    burst.hidden = false;
    // Its floating copies gather in the middle, then go.
    for (const f of [...floating]) {
      if (f.emote.key !== emote.key) continue;
      f.cancel();
      f.element.classList.add("is-gathering");
      f.cancel = ctx.later(() => {
        drop(f);
        drain();
      }, EMOTE_WALL_MOVE_MS);
    }
    waiting = waiting.filter((w) => w.emote.key !== emote.key);
    stay(c);
  };

  /** Counts a person sending an emote; true when the combo for it has it (so it does not float). */
  const countForCombo = (emote: WallEmote, person: string): boolean => {
    if (!props.combo) return false;
    const now = ctx.now();
    if (combo && !combo.leaving && combo.emote.key === emote.key) {
      combo.people.add(person);
      showCount(combo);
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
    combo = null;
    burst.hidden = true;
    burst.classList.remove("is-leaving");
    big.replaceChildren();
  };

  style();
  ctx.on(WIDGET_EVENTS.chatMessage, (event) => {
    const line = parseChatLine(event.payload);
    // D-35: only the streamer's own chat fills the wall, not other channels in shared chat.
    if (line.ok && !line.value.source) onLine(line.value);
  });

  return {
    update(next: EmoteWallProps) {
      const off = props.on && !next.on;
      props = next;
      style();
      if (off) clear();
      // A smaller limit: the newest over it go at once.
      while (floating.size > props.max) {
        const last = Array.from(floating).pop();
        if (!last) break;
        drop(last);
      }
    },
    unmount: clear,
  };
}

export const emoteWall: WidgetDefinition<EmoteWallProps> = {
  type: "emote-wall",
  props: parseEmoteWallProps,
  mount: mountEmoteWall,
};
