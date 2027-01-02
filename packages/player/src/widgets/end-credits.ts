/**
 * End credits (O-26; S-O24; decision record 58): everybody who was part of the stream, by name, rolling
 * like a film's credits, then the last card ("See you on Wednesday", "19:00 UK time").
 *
 * - It rolls from when it comes on stream: when its scene comes on (OBS has had its page open since long
 *   before), when its layout comes on in a page of all of them (the widget is mounted then), or when it is
 *   shown again after being hidden. It rolls once, then stays on the last card; with "Go
 *   round again" the last card stays for a while and it rolls again.
 * - The roll itself is a CSS animation of the theme's, so it costs nothing per frame here; a timer says
 *   when it is over. New names during the roll join it where they belong.
 * - For people who switched off moving pictures in their system, nothing moves: the credits show a
 *   boxful at a time, one after the other, and then the last card. How tall they are is known only to the
 *   theme's CSS, so it is told once a second what share of the time has gone, and picks the boxful by it.
 * - The Core fills `credits` (this stream's people) and `next` (the next stream on the schedule). The
 *   page works the last card's words out itself, so "tomorrow" turns over at midnight. Every name goes
 *   in as text.
 *
 * Props:
 *   credits     EndCreditsOnStream, from the Core; absent: nobody yet
 *   next        NextStreamOnStream or null, from the Core
 *   order       the eight groups in the order they roll
 *   groups      the groups switched on
 *   firstLine   the big line at the top, up to 80 characters, default "Thank you for watching"
 *   lastCard    up to 120 characters, default "See you on {next_stream}"
 *   speed       "auto" (default), 30, 60 or 120 seconds for the whole roll
 *   loop        "Go round again", default false
 *   run         any number: a new one starts it again from the top (the preview's "From the top")
 *   from        seconds: how far in it starts, for the preview of a look; "Go round again" is always from the top
 *   look        "marquee" (default), "clean", "neon" or "cosy"
 */
import {
  END_CREDITS_LOOP_PAUSE_MS,
  END_CREDITS_WIDGET,
  endCreditsOnStreamSchema,
  endCreditsSettings,
  fail,
  NO_CREDITS,
  nextStreamOnStreamSchema,
  ok,
  type EndCreditsOnStream,
  type EndCreditsSettings,
  type NextStreamOnStream,
  type Result,
} from "@showsteward/protocol";
import { creditsLength, endCreditsNow } from "../looks/kinds/end-credits.js";
import { parseLook, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface EndCreditsProps extends EndCreditsSettings {
  readonly credits: EndCreditsOnStream;
  readonly next: NextStreamOnStream | null;
  readonly run: number;
  readonly from: number;
  readonly look: OverlayLook;
}

const MINUTE = 60_000;
/** Without moving pictures, how often it is said how far they have got. */
const STILL_TICK_MS = 1_000;

export function parseEndCreditsProps(raw: RawProps): Result<EndCreditsProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const credits = endCreditsOnStreamSchema.safeParse(raw.credits ?? NO_CREDITS);
  if (!credits.success) return fail("credits must be this stream's people");
  const next = nextStreamOnStreamSchema.nullable().safeParse(raw.next ?? null);
  if (!next.success) return fail("next must be a stream");
  const run = typeof raw.run === "number" && Number.isFinite(raw.run) ? raw.run : 0;
  const from = typeof raw.from === "number" && raw.from > 0 ? raw.from : 0;
  return ok({ ...endCreditsSettings(raw), credits: credits.data, next: next.data, run, from, look: look.value });
}

/** In ShowSteward's own windows, for someone who has turned animations off on this PC (--ss-calm, looks/page-look.ts). Never on stream. */
function stillWanted(element: HTMLElement): boolean {
  const view = (element.ownerDocument as Document | undefined)?.defaultView;
  return typeof view?.getComputedStyle === "function" && view.getComputedStyle(element).getPropertyValue("--ss-calm").trim() === "1";
}

function mountEndCredits(ctx: WidgetContext, first: EndCreditsProps) {
  const root = ctx.element;
  let props = first;
  let still = false;
  /** When the roll began (the steady clock), or null while the last card shows. */
  let rolledAt: number | null = null;
  let runs = 0;
  let cancelEnd: (() => void) | null = null;
  let cancelTick: (() => void) | null = null;
  let cancelMidnight: (() => void) | null = null;
  let wasHidden = root.hidden;

  /** After `ms`, and what it changes is drawn. */
  const later = (run: () => void, ms: number): (() => void) =>
    ctx.later(() => {
      run();
      ctx.listsChanged();
    }, ms);

  /** "Tomorrow" on the last card becomes "today" at midnight, which falls on a whole minute in every time zone. */
  const midnight = (): void => {
    cancelMidnight?.();
    cancelMidnight = props.next ? later(midnight, MINUTE - (ctx.now() % MINUTE)) : null;
  };

  const lengthMs = (): number => creditsLength(props, still) * 1000;

  /** The last card, after the roll; with "Go round again" it rolls again after a while. */
  const finish = (): void => {
    cancelEnd?.();
    cancelTick?.();
    rolledAt = null;
    cancelEnd = props.loop ? later(() => start(), END_CREDITS_LOOP_PAUSE_MS) : null;
  };

  /** The roll goes on, and ends when its time is up: after new settings or people, its new time. */
  const roll = (): void => {
    if (rolledAt === null) return;
    cancelEnd?.();
    cancelEnd = later(finish, Math.max(0, lengthMs() - (ctx.steady() - rolledAt)));
  };

  const tick = (): void => {
    cancelTick = later(tick, STILL_TICK_MS);
  };

  /** From the top, or this many milliseconds in. */
  function start(from = 0): void {
    cancelTick?.();
    still = stillWanted(root);
    rolledAt = ctx.steady() - from;
    runs++;
    if (from >= lengthMs()) return finish();
    roll();
    if (still) tick();
  }

  midnight();
  start(first.from * 1000);
  return {
    update(p: EndCreditsProps) {
      const again = p.run !== props.run;
      const loopNow = p.loop && !props.loop && rolledAt === null;
      props = p;
      midnight();
      if (again) start(p.from * 1000);
      else if (loopNow) start();
      else roll();
    },
    moved() {
      // Shown again after being hidden ("Show or hide a widget"): it comes on stream now.
      const comesOn = wasHidden && !root.hidden;
      wasHidden = root.hidden;
      if (comesOn) start();
    },
    comesOnAir() {
      start();
      ctx.listsChanged();
    },
    shows: () => endCreditsNow(props, ctx.now(), { run: runs, rolled: rolledAt === null ? null : ctx.steady() - rolledAt, still }),
  };
}

export const endCredits: WidgetDefinition<EndCreditsProps> = {
  type: END_CREDITS_WIDGET,
  props: parseEndCreditsProps,
  mount: mountEndCredits,
};
