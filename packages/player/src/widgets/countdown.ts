/**
 * The countdown widget (O-07): time left to a moment, on the look's card ("Nether trip in 04:32").
 *
 * It counts from the page's clock to `endsAt`, so a page that loads or reconnects shows the right
 * time at once. It changes once a second, on a timer (never animation frames), and stops at zero,
 * where it shows `doneText` if there is one, otherwise 00:00.
 *
 * Props:
 *   endsAt     when it reaches zero, milliseconds since the Unix epoch; absent or null shows nothing
 *   startedAt  when it was started, to tell how much of it is left; absent or null: not known
 *   label      text above the time, up to 60 characters, default none
 *   doneText   shown instead of 00:00 once it is over, up to 60 characters, default none
 *   fontSize   the time's size in canvas pixels, 24 to 300, default 64
 *   align      "left", "center" (default) or "right"
 *   look       "marquee" (default), "clean", "neon" or "cosy"
 */
import { fail, ok, type Result } from "@showsteward/protocol";
import { CARD_LABEL_MAX, parseCardProps, type CardProps } from "./card.js";
import { onTheClock } from "./clock.js";
import { textProp } from "./look.js";
import type { RawProps, WidgetDefinition } from "./types.js";

export interface CountdownProps extends CardProps {
  readonly endsAt: number | null;
  readonly startedAt: number | null;
  readonly doneText: string;
  readonly fontSize: number;
}

/** Latest end a countdown may have: the latest time a JavaScript date can hold. */
const MAX_END = 8_640_000_000_000;

export function parseCountdownProps(raw: RawProps): Result<CountdownProps> {
  const card = parseCardProps(raw, { label: "", align: "center" });
  if (!card.ok) return card;
  const isTime = (at: unknown): at is number => typeof at === "number" && Number.isInteger(at) && at >= 0 && at <= MAX_END;
  const { endsAt = null, startedAt = null } = raw;
  if ((endsAt !== null && !isTime(endsAt)) || (startedAt !== null && !isTime(startedAt)))
    return fail("endsAt and startedAt must be times in milliseconds since 1970");
  const doneText = textProp(raw, "doneText", CARD_LABEL_MAX);
  if (!doneText.ok) return doneText;
  const fontSize = raw.fontSize ?? 64;
  if (typeof fontSize !== "number" || !Number.isInteger(fontSize) || fontSize < 24 || fontSize > 300)
    return fail("fontSize must be a whole number from 24 to 300");
  return ok({ ...card.value, endsAt, startedAt, doneText: doneText.value, fontSize });
}

const two = (n: number) => String(n).padStart(2, "0");

/** "04:32", or "1:04:32" from an hour up. Whole seconds left, rounded up, so it shows 00:01 until the very end. */
export function formatTimeLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${two(minutes)}:${two(seconds)}`;
}

export const countdown: WidgetDefinition<CountdownProps> = {
  type: "countdown",
  props: parseCountdownProps,
  // At the next whole second left; over is over.
  mount: onTheClock(({ endsAt }, now) => (endsAt === null || endsAt <= now ? null : (endsAt - now) % 1000 || 1000)),
};
