/**
 * The Wheel widget (O-25; decision record 58): a wheel of the streamer's own choices (S-44) that
 * comes in, spins for about five seconds, lands, says what it landed on, and goes.
 *
 * The Core picks the result and puts the spin into `spin` while the wheel is on the overlay, and
 * null after WHEEL_SHOWN_MS; the page only draws it. Where the wheel has turned to comes from the
 * clock (wheelAt), so a page that reloads mid-spin draws the same turn, and every page that shows it
 * lands on the same slice at the same moment.
 *
 * - The theme's HTML draws it all, or the streamer's own (decision 96): this says what each slice is (its words, its share, where
 *   it starts and ends, which of four colours it takes) and, on every frame, how far the wheel has turned (`--turn`).
 * - What it lands on is in nothing the HTML is told until it has landed.
 * - Slices are sized by shares, coloured with the theme's three colours turn about with a dark one.
 * - Up to WHEEL_LIMITS.labelled choices have their words on the wheel; with more, plain slices,
 *   and the card under the wheel says what it landed on. Up to WHEEL_FEW, they may be bigger (`few`).
 * - Animation frames only while it turns; none while it waits to turn, has landed or has gone.
 * - A new spin replaces the one on show at once. Every string goes in as text.
 *
 * Props:
 *   spin   the spin, from the Core (wheelOnStreamSchema); absent or null shows nothing
 *   stopped  the Studio's previews only: it stands where it landed for as long as `spin` is there. The Core never sends it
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
  type LookItem,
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
  readonly stopped: boolean;
}

/** Up to this many choices, there is room for bigger words, on two lines (O-25 "few"). */
export const WHEEL_FEW = 8;

export function parseWheelProps(raw: RawProps): Result<WheelProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const spin = wheelOnStreamSchema.nullable().safeParse(raw.spin ?? null);
  if (!spin.success) return fail("spin must be a wheel spin");
  if (spin.data && spin.data.landed >= spin.data.choices.length) return fail("spin must land on one of its choices");
  return ok({ look: look.value, spin: spin.data, stopped: raw.stopped === true });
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

const TONE_CLASS = { 0: "first", 1: "second", 2: "third", dark: "between" } as const;

function slicesOf({ choices }: WheelOnStream): Slice[] {
  const tones = wheelTones(choices.length);
  return wheelSlices(choices.map((c) => c.shares)).map(({ start, end }, i) => ({
    texts: { choice: choices.length > WHEEL_LIMITS.labelled ? "" : (choices[i]?.label ?? "") },
    vars: { "--share": Math.round(((end - start) / 360) * 1e6) / 1e6, "--start": round(start), "--middle": round((start + end) / 2), "--end": round(end) },
    tone: TONE_CLASS[tones[i] ?? "dark"],
  }));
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
  readonly slices: readonly Slice[];
  /** It came in here: it hadn't started to turn when it got to this page. */
  readonly came: boolean;
  /** One more for each, so what the theme animates starts again. */
  readonly run: number;
  phase: WheelPhase | "going";
  landed: boolean;
  /** In degrees. */
  turn: number;
}

type Slice = Pick<LookItem, "texts" | "vars"> & { readonly tone: string };

function wheelNow({ spin, slices, came, run, phase, landed, turn }: Shown): LookNow {
  return {
    texts: {
      // A giveaway's names (O-33) say what the result is; the wheel's title there is the prize.
      label: spin.names === true ? "Giveaway winner" : spin.by === null ? spin.wheel : `${spin.by} spun`,
      result: landed ? (spin.choices[spin.landed]?.label ?? "") : "",
      test: spin.test ? "Test" : "",
    },
    vars: { "--turn": turn },
    // Comes in only when it is on its way in, not on a page that reloads mid-spin.
    classes: [
      ...(came ? ["coming"] : []),
      ...(phase === "spinning" || phase === "going" ? [phase] : []),
      ...(landed ? ["landed"] : []),
      ...(slices.length <= WHEEL_FEW ? ["few"] : []),
    ],
    lists: {
      slice: slices.map(({ texts, vars, tone }, i) => ({
        key: String(i),
        texts,
        vars,
        classes: landed && i === spin.landed ? [tone, "won"] : [tone],
        pulse: [],
      })),
    },
    newness: null,
    size: null,
    align: "center",
    start: { run, vars: {} },
  };
}

/** A spin that has landed, for a preview: where it stands for as long as it is there. */
const landedAt = (spin: WheelOnStream, came: boolean, run: number): Shown => ({
  ...{ spin, slices: slicesOf(spin), came, run },
  ...{ phase: "landed", landed: true, turn: round(wheelTurn(spin)) },
});
export const wheelStands = ({ spin }: WheelProps): LookNow | null => spin && wheelNow(landedAt(spin, false, 0));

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
    if (s.phase === phase) return;
    s.phase = phase;
    if (phase === "landed") s.landed = true;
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
    const turn = round(at.turn);
    if (turn !== s.turn) {
      s.turn = turn;
      ctx.varsChanged({ "--turn": turn });
    }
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

  const update = ({ spin, stopped }: WheelProps): void => {
    if (spin && stopped) return stand(spin);
    // The same spin again (another published state): it carries on where it is.
    if (shown && spin?.id === shown.spin.id) return;
    if (spin === null) return leave();
    // A new spin: the old one goes at once, without playing out.
    stopClock();
    shown = null;
    const at = wheelAt(spin, ctx.now());
    if (at.phase !== "gone") {
      const { phase } = at;
      shown = { spin, slices: slicesOf(spin), came: phase === "coming", run: ++runs, phase, landed: phase === "landed", turn: round(at.turn) };
      tick();
    }
    ctx.listsChanged();
  };

  /** Where it landed, with nothing that ends it. */
  const stand = (spin: WheelOnStream): void => {
    stopClock();
    const same = shown?.spin.id === spin.id ? shown : null;
    shown = landedAt(spin, same?.came ?? false, same?.run ?? ++runs);
    ctx.listsChanged();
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
