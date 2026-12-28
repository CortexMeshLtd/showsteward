/**
 * The Wheel widget (O-25; decision record 58): a wheel of the streamer's own choices (S-44) that
 * comes in, spins for about five seconds, lands, says what it landed on, and goes.
 *
 * The Core picks the result and puts the spin into `spin` while the wheel is on the overlay, and
 * null after WHEEL_SHOWN_MS; the page only draws it. Where the wheel has turned to comes from the
 * clock (wheelAt), so a page that reloads mid-spin draws the same turn, and every page that shows it
 * lands on the same slice at the same moment.
 *
 * - The turning wheel is made here, as it is worked out from the shares and turned on every frame: it goes into the
 *   theme's HTML at <slot name="wheel">, which says what is round it, and gives it its colours (--wheel-*, page-kinds.ts).
 * - Slices are sized by shares, coloured with the theme's three colours turn about with a dark one.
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
import type { LookNow } from "../looks/look-now.js";
import { parseLook, type OverlayLook } from "./look.js";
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
 * Each slice's colour: 0, 1 or 2 (the theme's three colours) on every other slice, "dark" between.
 * With an odd count the last and the first slices meet, so the last never takes the first's colour.
 */
export function wheelTones(count: number): (0 | 1 | 2 | "dark")[] {
  const tones = Array.from({ length: count }, (_, i) => (i % 2 === 1 ? "dark" : (((i / 2) % 3) as 0 | 1 | 2)));
  if (count > 1 && count % 2 === 1 && tones[count - 1] === 0) tones[count - 1] = 1;
  return tones;
}

const TONE_COLOUR = { 0: "var(--wheel-first)", 1: "var(--wheel-second)", 2: "var(--wheel-third)", dark: "var(--wheel-between)" } as const;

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
  readonly face: HTMLElement;
  /** It came in here: it hadn't started to turn when it got to this page. */
  readonly came: boolean;
  /** One more for each, so what the theme animates starts again. */
  readonly run: number;
  phase: WheelPhase | "going";
  landed: boolean;
}

/** The wheel itself, with its words on it. */
function buildFace(doc: Document, spin: WheelOnStream): HTMLElement {
  const make = (tag: string, className: string): HTMLElement => {
    const made = doc.createElement(tag);
    made.className = className;
    return made;
  };
  const shares = spin.choices.map((c) => c.shares);
  const face = make("div", "ss-wheel__face");
  face.style.setProperty("--ss-wheel-slices", wheelGradient(shares));
  // Where it stops, for reduced motion (reduced-motion.css): the wheel waits there and does not turn.
  face.style.setProperty("--ss-wheel-end", `${round(wheelTurn(spin) % 360)}deg`);
  if (spin.choices.length > WHEEL_LIMITS.labelled) return face;
  if (spin.choices.length <= WHEEL_FEW) face.dataset.few = "";
  const tones = wheelTones(shares.length);
  const slices = wheelSlices(shares);
  spin.choices.forEach((choice, i) => {
    const slice = slices[i];
    if (!slice) return;
    const label = make("span", "ss-wheel__label");
    label.dataset.tone = String(tones[i]);
    // The words run out from the middle along the slice: 0deg in CSS points right, the top is -90deg.
    label.style.setProperty("--ss-wheel-at", `${round((slice.start + slice.end) / 2 - 90)}deg`);
    const words = make("span", "ss-wheel__words");
    words.textContent = choice.label;
    label.append(words);
    face.append(label);
  });
  return face;
}

function wheelNow({ spin, came, run, phase, landed }: Shown): LookNow {
  return {
    texts: {
      // A giveaway's names (O-33) say what the result is; the wheel's title there is the prize.
      label: spin.names === true ? "Giveaway winner" : spin.by === null ? spin.wheel : `${spin.by} spun`,
      result: landed ? (spin.choices[spin.landed]?.label ?? "") : "",
      test: spin.test ? "Test" : "",
    },
    vars: {},
    // Comes in only when it is on its way in, not on a page that reloads mid-spin.
    classes: [...(came ? ["coming"] : []), ...(phase === "spinning" || phase === "going" ? [phase] : []), ...(landed ? ["landed"] : [])],
    newness: null,
    size: null,
    align: "center",
    start: { run, vars: {} },
  };
}

function mountWheel(ctx: WidgetContext, first: WheelProps) {
  let shown: Shown | null = null;
  let runs = 0;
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

  const enter = (s: Shown, phase: Shown["phase"]): void => {
    if (s.phase === phase && s.face.dataset.phase === phase) return;
    s.phase = phase;
    if (phase === "landed") s.landed = true;
    s.face.dataset.phase = phase;
    ctx.listsChanged();
  };

  /** Plays the wheel out, then takes it away. */
  const leave = (): void => {
    const s = shown;
    if (!s || s.phase === "going") return;
    stopClock();
    enter(s, "going");
    cancelLater = ctx.later(() => {
      cancelLater = null;
      shown = null;
      ctx.slot("wheel", null);
      ctx.listsChanged();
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
    s.face.style.setProperty("--ss-wheel-turn", `${round(at.turn)}deg`);
    enter(s, at.phase);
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

  const update = ({ spin }: WheelProps): void => {
    // The same spin again (another published state): it carries on where it is.
    if (shown && spin?.id === shown.spin.id) return;
    if (spin === null) return leave();
    // A new spin: the old one goes at once, without playing out.
    stopClock();
    shown = null;
    const at = wheelAt(spin, ctx.now());
    if (at.phase === "gone") return ctx.slot("wheel", null);
    shown = { spin, face: buildFace(ctx.element.ownerDocument, spin), came: at.phase === "coming", run: ++runs, phase: at.phase, landed: false };
    ctx.slot("wheel", shown.face);
    tick();
  };

  update(first);
  return {
    update,
    busy: () => shown !== null,
    shows: () => shown && wheelNow(shown),
  };
}

export const wheel: WidgetDefinition<WheelProps> = {
  type: WHEEL_WIDGET,
  props: parseWheelProps,
  mount: mountWheel,
};
