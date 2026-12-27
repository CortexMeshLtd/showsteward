/**
 * The Next stream widget (O-24; decision record 56): the day and time of the next stream on the Twitch
 * schedule, and its title and category, on the look's card.
 *
 * The Core puts the stream into `next` when it publishes the state. The page makes the words itself, so
 * "Tomorrow" becomes "Today" at midnight (the streamer's) by itself. With nothing on the schedule it
 * shows nothing.
 *
 * Props:
 *   next          the stream, from the Core (nextStreamOnStreamSchema); absent or null shows nothing
 *   label         the small line above, up to 60 characters, default "Next stream"
 *   streamTitle   show the stream's title, default true
 *   category      show its category, default true
 *   timeZone      "UK time" after the time, default false
 *   fontSize      the time's size in canvas pixels, 24 to 300, default 88; everything else goes with it
 *   align         "left", "center" (default) or "right"
 *   look          "marquee" (default), "clean", "neon" or "cosy"
 */
import {
  fail,
  NEXT_STREAM_SIZE,
  NEXT_STREAM_WIDGET,
  nextStreamLines,
  nextStreamOnStreamSchema,
  ok,
  type NextStreamOnStream,
  type Result,
} from "@showsteward/protocol";
import { buildCard, parseCardProps, type CardProps } from "./card.js";
import { ownSize } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface NextStreamProps extends CardProps {
  readonly next: NextStreamOnStream | null;
  readonly streamTitle: boolean;
  readonly category: boolean;
  readonly timeZone: boolean;
  readonly fontSize: number;
}

const MINUTE = 60_000;

export function parseNextStreamProps(raw: RawProps): Result<NextStreamProps> {
  const card = parseCardProps(raw, { label: "Next stream", align: "center" });
  if (!card.ok) return card;
  const next = nextStreamOnStreamSchema.nullable().safeParse(raw.next ?? null);
  if (!next.success) return fail("next must be a stream");
  const { streamTitle = true, category = true, timeZone = false, fontSize = NEXT_STREAM_SIZE } = raw;
  if (typeof streamTitle !== "boolean" || typeof category !== "boolean" || typeof timeZone !== "boolean")
    return fail("streamTitle, category and timeZone must be true or false");
  if (typeof fontSize !== "number" || !Number.isInteger(fontSize) || fontSize < 24 || fontSize > 300)
    return fail("fontSize must be a whole number from 24 to 300");
  return ok({ ...card.value, next: next.data, streamTitle, category, timeZone, fontSize });
}

function mountNextStream(ctx: WidgetContext, first: NextStreamProps) {
  const doc = ctx.element.ownerDocument;
  const parts = buildCard(ctx.element, "next-stream");
  ctx.element.classList.add("ss-next");
  const when = doc.createElement("div");
  when.className = "ss-next__when";
  const what = doc.createElement("div");
  what.className = "ss-next__what";
  parts.body.append(when, what);
  let props = first;
  let cancel: (() => void) | null = null;

  const tick = (): void => {
    cancel = null;
    const { next } = props;
    if (!next) return;
    const lines = nextStreamLines(next, props, ctx.now());
    when.textContent = lines.when;
    what.textContent = lines.what;
    what.hidden = lines.what === "";
    // Midnight falls on a whole minute in every time zone.
    cancel = ctx.later(again, MINUTE - (ctx.now() % MINUTE));
  };
  const again = (): void => {
    tick();
    ctx.listsChanged();
  };

  const show = (p: NextStreamProps): void => {
    props = p;
    parts.show(p);
    ctx.element.style.setProperty("--ss-next-size", `${p.fontSize}px`);
    // Decision 37: a text size of its own (S-O23) wins over an own theme's size percentage (player.css).
    ownSize(ctx.element, p.fontSize !== NEXT_STREAM_SIZE);
    parts.card.hidden = p.next === null;
    cancel?.();
    tick();
  };

  show(first);
  return {
    update: show,
    unmount() {
      cancel?.();
    },
  };
}

export const nextStream: WidgetDefinition<NextStreamProps> = {
  type: NEXT_STREAM_WIDGET,
  props: parseNextStreamProps,
  mount: mountNextStream,
};
