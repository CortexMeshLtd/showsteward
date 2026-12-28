/**
 * The Heist card (O-28, S-O25; decision record 60): on stream only while a heist runs. The crew
 * joining with the countdown, then who got away and who was caught.
 *
 * The points engine in the Core puts the heist into `heist` (points-on-stream.ts), so a page that
 * loads or reconnects halfway says the same thing. How it is drawn is the theme's HTML
 * (../themes/classic/heist-card.ts).
 *
 * - It comes in when a heist appears, and goes when `heist` goes back to null, when the result has
 *   shown until `showUntil`, or at once when another heist replaces it.
 * - Each person who joins is at the top of the list with what they put in, and is new. With more
 *   people than the names limit, the newest are shown and the rest counted ("and 14 more").
 * - The bar and the time count down once a second. In the last 10 seconds it says "Last call".
 * - The result replaces the list: those who got away first, with what they took home, then those
 *   who were caught.
 * - No sound.
 *
 * Props:
 *   heist          the heist, from the Core (heistOnStreamSchema); absent or null shows nothing
 *   title, showNames, namesAtMost, showAmounts, joinText, resultSeconds
 *                  the streamer's settings (S-O25, points-overlay.ts); missing ones are the defaults
 */
import {
  fail,
  HEIST_CARD_LIMITS,
  HEIST_CARD_WIDGET,
  heistCardSettings,
  heistOnStreamSchema,
  ok,
  type HeistCardSettings,
  type HeistOnStream,
  type Result,
} from "@showsteward/protocol";
import { lookItem } from "../looks/look-now.js";
import { clockWords, mountLiveCard, numberWords, untilNextSecond } from "./live-card.js";
import { classesOf, itemNumbers, secondsOf, type CardNow } from "./on-show.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

type Heist = NonNullable<HeistOnStream>;
type Gathering = Extract<Heist, { phase: "gathering" }>;
type Outcome = Extract<Heist, { phase: "result" }>;

export interface HeistCardProps {
  readonly settings: HeistCardSettings;
  readonly heist: HeistOnStream;
}

export function parseHeistCardProps(raw: RawProps): Result<HeistCardProps> {
  const settings = heistCardSettings(raw);
  if (!settings) return fail("the heist card's settings must be ones S-O25 offers");
  const heist = heistOnStreamSchema.safeParse(raw.heist ?? null);
  if (!heist.success) return fail("heist must be a heist from the Core");
  return ok({ settings, heist: heist.data });
}

/** "3 got away", or "Nobody got away". */
export const gotAwayWords = (n: number): string => (n === 0 ? "Nobody got away" : `${n} got away`);
/** "3 in the crew · 1,700 Coins in". */
export const crewWords = (crew: number, coins: number, currency: string): string => `${crew} in the crew · ${numberWords(coins)} ${currency} in`;

/** One row: its key (who, and which list), its words and what became of them. */
interface RowPlan {
  readonly key: string;
  readonly kind: "crew" | "ok" | "no";
  readonly name: string;
  readonly amount: string;
}

/** The rows a heist shows, at most `limit`, newest first while gathering; got away first, then caught. */
export function heistRows(heist: Heist, settings: HeistCardSettings): { rows: RowPlan[]; more: number } {
  const all: RowPlan[] =
    heist.phase === "gathering"
      ? heist.crew.map((m) => ({ key: `crew:${m.user.id}`, kind: "crew" as const, name: m.user.displayName, amount: numberWords(m.bet) }))
      : [
          ...heist.gotAway.map((m) => ({ key: `ok:${m.user.id}`, kind: "ok" as const, name: m.user.displayName, amount: `+${numberWords(m.won)}` })),
          ...heist.caught.map((m) => ({ key: `no:${m.user.id}`, kind: "no" as const, name: m.user.displayName, amount: "caught" })),
        ];
  const rows = all.slice(0, settings.namesAtMost);
  return { rows, more: all.length - rows.length };
}

const totalIn = (h: Gathering): number => h.crew.reduce((sum, m) => sum + m.bet, 0);
const takenHome = (h: Outcome): string => (h.gotAway.length === 0 ? "" : `${numberWords(h.gotAway.reduce((sum, m) => sum + m.won, 0))} ${h.currency}`);
const moreWords = (more: number): string => (more > 0 ? `and ${numberWords(more)} more` : "");
/** How much of the time to join is left, 100 to 0, to a hundredth. */
const timeLeftPercent = (left: number, h: Gathering): number => Math.round(Math.min(1, left / Math.max(1, h.endsAt - h.startedAt)) * 10_000) / 100;

/** What the card says at `now`. */
export function heistNow(p: HeistCardProps, now: number, numbers: (names: readonly string[]) => string[]): CardNow {
  const h = p.heist!;
  const { settings } = p;
  const open = h.phase === "gathering";
  const left = open ? Math.max(0, h.endsAt - now) : 0;
  const last = open && left <= HEIST_CARD_LIMITS.lastCallMs;
  // While they gather, names can be switched off, and the count of those that don't fit goes with them.
  const { rows, more } = open && !settings.showNames ? { rows: [], more: 0 } : heistRows(h, settings);
  const keys = numbers(rows.map((row) => row.key));
  return {
    texts: {
      label: settings.title,
      heading: !open ? gotAwayWords(h.gotAway.length) : last ? "Last call" : "Gathering a crew",
      time: open ? clockWords(left) : "",
      crew: open ? crewWords(h.crew.length, totalIn(h), h.currency) : "",
      join: open ? settings.joinText.trim() : "",
      amount: open ? "" : takenHome(h),
      more: moreWords(more),
    },
    vars: { "--percent": open ? timeLeftPercent(left, h) : 0, "--seconds": secondsOf(left) },
    classes: classesOf({ open, "last-call": last, ended: !open }),
    newness: open ? String(h.crew.length) : null,
    lists: {
      person: rows.map((row, i) =>
        lookItem(
          keys[i]!,
          { name: row.name, amount: settings.showAmounts || row.kind === "no" ? row.amount : "" },
          row.kind === "ok" ? ["won"] : row.kind === "no" ? ["lost"] : i === 0 ? ["newest"] : [],
          row.kind === "crew" ? keys[i] : undefined,
        ),
      ),
    },
    size: null,
    align: "left",
    bySide: true,
  };
}

/** The result has had its time, or there is no heist: nothing shows. */
const heistOver = (h: HeistOnStream, now: number): boolean => !h || (h.phase === "result" && now >= h.showUntil);

function mountHeistCard(ctx: WidgetContext, first: HeistCardProps) {
  const numbers = itemNumbers();
  const card = mountLiveCard<HeistCardProps>(ctx, first, {
    atOnce: true,
    key: ({ heist }, now) => (heistOver(heist, now) ? null : heist!.id),
    nextTick: ({ heist }, now) => (heist!.phase === "gathering" ? untilNextSecond(heist!.endsAt, now) : heist!.showUntil - now),
    says: (p, now) => heistNow(p, now, numbers),
  });
  return { ...card, busy: card.showing };
}

export const heistCard: WidgetDefinition<HeistCardProps> = {
  type: HEIST_CARD_WIDGET,
  props: parseHeistCardProps,
  mount: mountHeistCard,
};
