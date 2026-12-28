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
import { fail, NEXT_STREAM_SIZE, NEXT_STREAM_WIDGET, nextStreamOnStreamSchema, ok, type NextStreamOnStream, type Result } from "@showsteward/protocol";
import { parseCardProps, type CardProps } from "./card.js";
import { onTheClock } from "./clock.js";
import type { RawProps, WidgetDefinition } from "./types.js";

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

export const nextStream: WidgetDefinition<NextStreamProps> = {
  type: NEXT_STREAM_WIDGET,
  props: parseNextStreamProps,
  // Midnight falls on a whole minute in every time zone.
  mount: onTheClock(({ next }, now) => (next ? MINUTE - (now % MINUTE) : null)),
};
