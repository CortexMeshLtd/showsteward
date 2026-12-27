/**
 * The Wheel widget (O-25; decision record 58): a wheel of the streamer's own choices (S-44) that
 * comes in, spins for about five seconds, lands, says what it landed on, and goes.
 *
 * The Core picks the result and puts the spin into `spin` while the wheel is on the overlay, and
 * null after WHEEL_SHOWN_MS; the page only draws it. Where the wheel has turned to comes from the
 * clock (wheelAt), so a page that reloads mid-spin draws the same turn, and every page that shows it
 * lands on the same slice at the same moment.
 *
 * - Slices are sized by shares, coloured with the look's colours turn about with a dark one.
 * - Up to WHEEL_LIMITS.labelled choices have their words on the wheel; with more, plain slices,
 *   and the card under the wheel says what it landed on.
 * - Animation frames only while it turns; none while it waits to turn, has landed or has gone.
 * - A new spin replaces the one on show at once. Every string goes in as text.
 *
 * Props:
 *   spin   the spin, from the Core (wheelOnStreamSchema); absent or null shows nothing
 *   look   "marquee" (default), "clean", "neon" or "cosy"
 */
import {
  fail,
  ok,
  WHEEL_LIMITS,
  WHEEL_SHOWN_MS,
  WHEEL_TIMES,
  WHEEL_WIDGET,
  wheelAt,
  wheelOnStreamSchema,
  wheelSlices,
  wheelTurn,
  type Result,
  type WheelOnStream,
  type WheelPhase,
} from "@showsteward/protocol";
import { el, testTag } from "./live-card.js";
import { applyLook, parseLook, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface WheelProps {
  readonly look: OverlayLook;
  readonly spin: WheelOnStream | null;
}

/** Up to this many choices, the words are bigger and may take two lines (O-25 "few"). */
export const WHEEL_FEW = 8;

export function parseWheelProps(raw: RawProps): Result<WheelProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const spin = wheelOnStreamSchema.nullable().safeParse(raw.spin ?? null);
  if (!spin.success) return fail("spin must be a wheel spin");
  if (spin.data && spin.data.landed >= spin.data.choices.length) return fail("spin must land on one of its choices");
  return ok({ look: look.value, spin: spin.data });
}

/**
 * Each slice's colour: 0, 1 or 2 (the look's three colours) on every other slice, "dark" between.
 * With an odd count the last and the first slices meet, so the last never takes the first's colour.
 */
export function wheelTones(count: number): (0 | 1 | 2 | "dark")[] {
  const tones = Array.from({ length: count }, (_, i) => (i % 2 === 1 ? "dark" : (((i / 2) % 3) as 0 | 1 | 2)));
  if (count > 1 && count % 2 === 1 && tones[count - 1] === 0) tones[count - 1] = 1;
  return tones;
}

const TONE_COLOUR = { 0: "var(--ss-wheel-c0)", 1: "var(--ss-wheel-c1)", 2: "var(--ss-wheel-c2)", dark: "var(--ss-wheel-dark)" } as const;

/** The conic gradient's stops, for player.css's `conic-gradient(var(--ss-wheel-slices))`. */
export function wheelGradient(shares: readonly number[]): string {
  const tones = wheelTones(shares.length);
  return wheelSlices(shares)
    .map((s, i) => `${TONE_COLOUR[tones[i] ?? "dark"]} ${round(s.start)}deg ${round(s.end)}deg`)
    .join(", ");
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

/** When each phase ends, in milliseconds from the spin's start. */
const PHASE_ENDS = {
  coming: WHEEL_TIMES.inMs,
  spinning: WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs,
  landed: WHEEL_SHOWN_MS,
} as const;

interface Shown {
  readonly spin: WheelOnStream;
  readonly stage: HTMLElement;
  readonly face: HTMLElement;
  readonly result: HTMLElement;
  phase: WheelPhase | "going";
}

function mountWheel(ctx: WidgetContext, first: WheelProps) {
  const doc = ctx.element.ownerDocument;
  const root = ctx.element;
  root.classList.add("ss-wheel");
  let shown: Shown | null = null;
  let stopFrames: (() => void) | null = null;
  let cancelLater: (() => void) | null = null;
  /** The phase whose end the timer waits for. */
  let timerFor: WheelPhase | null = null;

  const stopClock = (): void => {
    stopFrames?.();
    stopFrames = null;
    cancelLater?.();
    cancelLater = null;
    timerFor = null;
  };

  const build = (spin: WheelOnStream): Shown => {
    const stage = el(doc, "div", "ss-wheel__stage");
    const disc = el(doc, "div", "ss-wheel__disc");
    const face = el(doc, "div", "ss-wheel__face");
    face.style.setProperty("--ss-wheel-slices", wheelGradient(spin.choices.map((c) => c.shares)));
    // Where it stops, for reduced motion (reduced-motion.css): the wheel waits there and does not turn.
    face.style.setProperty("--ss-wheel-end", `${round(wheelTurn(spin) % 360)}deg`);
    if (spin.choices.length <= WHEEL_LIMITS.labelled) {
      if (spin.choices.length <= WHEEL_FEW) face.dataset.few = "";
      const tones = wheelTones(spin.choices.length);
      const slices = wheelSlices(spin.choices.map((c) => c.shares));
      spin.choices.forEach((choice, i) => {
        const slice = slices[i];
        if (!slice) return;
        const label = el(doc, "span", "ss-wheel__label");
        label.dataset.tone = String(tones[i]);
        // The words run out from the middle along the slice: 0deg in CSS points right, the top is -90deg.
        label.style.setProperty("--ss-wheel-at", `${round((slice.start + slice.end) / 2 - 90)}deg`);
        label.append(el(doc, "span", "ss-wheel__words", choice.label));
        face.append(label);
      });
    }
    disc.append(face, el(doc, "i", "ss-wheel__pointer"), el(doc, "i", "ss-wheel__hub"));

    const result = el(doc, "div", "ss-card ss-wheel__result");
    const by = el(doc, "div", "ss-card__label ss-wheel__by");
    // A giveaway's names (O-33) say what the result is; the wheel's title there is the prize.
    const who = spin.names === true ? "Giveaway winner" : spin.by === null ? spin.wheel : `${spin.by} spun`;
    by.append(el(doc, "span", "ss-wheel__who", who));
    if (spin.test) by.append(testTag(doc));
    const landed = el(doc, "b", "ss-wheel__landed", spin.choices[spin.landed]?.label ?? "");
    result.append(by, landed);
    result.hidden = true;
    stage.append(disc, result);
    return { spin, stage, face, result, phase: "coming" };
  };

  const draw = (s: Shown, phase: WheelPhase, turn: number): void => {
    s.face.style.setProperty("--ss-wheel-turn", `${round(turn)}deg`);
    s.phase = phase;
    s.stage.dataset.phase = phase;
    s.result.hidden = phase !== "landed";
  };

  /** Plays the wheel out, then takes it away. */
  const leave = (): void => {
    const s = shown;
    if (!s || s.phase === "going") return;
    stopClock();
    s.phase = "going";
    s.stage.dataset.phase = "going";
    s.stage.classList.add("is-going");
    cancelLater = ctx.later(() => {
      cancelLater = null;
      s.stage.remove();
      if (shown === s) shown = null;
    }, WHEEL_TIMES.outMs);
  };

  /**
   * Draws where the spin is now. Frames only while it turns; a timer for the end of each phase, so it
   * lands and goes on time even where the page gets no frames (an OBS source that is not on show).
   */
  const tick = (): void => {
    const s = shown;
    if (!s || s.phase === "going") return;
    const now = ctx.now();
    const at = wheelAt(s.spin, now);
    if (at.phase === "gone") return leave();
    draw(s, at.phase, at.turn);
    if (at.phase === "spinning") stopFrames ??= ctx.frames(tick);
    else {
      stopFrames?.();
      stopFrames = null;
    }
    if (timerFor === at.phase) return;
    cancelLater?.();
    timerFor = at.phase;
    cancelLater = ctx.later(
      () => {
        cancelLater = null;
        timerFor = null;
        tick();
      },
      PHASE_ENDS[at.phase] - (now - s.spin.startedAt),
    );
  };

  const show = (p: WheelProps): void => {
    applyLook(root, p.look);
    const spin = p.spin;
    // The same spin again (a new look, another published state): it carries on where it is.
    if (shown && spin?.id === shown.spin.id) return;
    if (spin === null) return leave();
    // A new spin: the old one goes at once, without playing out.
    stopClock();
    shown?.stage.remove();
    shown = null;
    const at = wheelAt(spin, ctx.now());
    if (at.phase === "gone") return;
    shown = build(spin);
    // Comes in (player.css) only when it is on its way in, not on a page that reloads mid-spin.
    if (at.phase === "coming") shown.stage.classList.add("is-coming");
    root.append(shown.stage);
    tick();
  };

  show(first);
  return {
    update: show,
    busy: () => shown !== null,
    unmount() {
      stopClock();
    },
  };
}

export const wheel: WidgetDefinition<WheelProps> = {
  type: WHEEL_WIDGET,
  props: parseWheelProps,
  mount: mountWheel,
};
