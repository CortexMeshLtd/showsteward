/**
 * The Giveaway card (O-32, S-O30; decision 68): on stream only while a giveaway runs. The prize, how to
 * enter, the time left and the last few names in; Last call at the end; the names shuffling at the draw;
 * then the winner, with the claim countdown.
 *
 * The giveaways module in the Core puts the giveaway into `giveaway` (GiveawayOnStream), so a page that
 * loads or reconnects halfway says the same thing. The winner is drawn in the Core before the shuffle
 * starts: the page only shows the name it is given, so every copy of the overlay lands on the same one.
 * How it is drawn is the theme's HTML (../themes/classic/giveaway-card.ts).
 *
 * - It comes in when a giveaway appears, and goes when `giveaway` goes back to null (cancelled,
 *   or done), when the accepted winner has shown until `showUntil`, or at once when another giveaway
 *   replaces it.
 * - Open: the prize, the time left with a bar running down (neither with no timer),
 *   how to enter with the command in type, the newest names with how long ago ("just now", "4 s"), the
 *   count and who can enter. In the last GIVEAWAY_LAST_CALL_MS it says "Last call".
 * - Drawing: `shuffle` steps through the middle line, fast at first and slowing, for GIVEAWAY_DRAW_MS
 *   from `startedAt`, and lands on `winner`. Where it is comes from the clock (shuffleStep), so a page that
 *   reloads mid-draw shows the same name at the same moment. With the names on the Wheel (`onWheel`), the
 *   card steps aside into a small tag while the wheel spins (O-33).
 * - The winner, with "Type in chat to claim" and the countdown when the claim timer is on; then accepted,
 *   until `showUntil`. Several winners show one after another, each with its own reveal.
 * - Counting down is said again once a second; the shuffle steps on timers too. No animation frames, no
 *   sound. A name longer than 25 characters ends in "…".
 *
 * Props:
 *   giveaway       the giveaway, from the Core (giveawayOnStreamSchema); absent or null shows nothing
 *   title, names, showWho, showClaim, winnerSeconds
 *                  the streamer's settings (S-O30, giveawayCardSettings); missing ones are the defaults
 */
import {
  fail,
  GIVEAWAY_CARD_WIDGET,
  GIVEAWAY_DRAW_MS,
  GIVEAWAY_LAST_CALL_MS,
  giveawayCardSettings,
  giveawayOnStreamSchema,
  ok,
  type GiveawayCardSettings,
  type GiveawayOnStream,
  type Result,
} from "@showsteward/protocol";
import { lookItem } from "../looks/look-now.js";
import { clockWords, mountLiveCard, numberWords, untilNextSecond } from "./live-card.js";
import { classesOf, itemNumbers, secondsOf, type CardNow } from "./on-show.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

type Giveaway = NonNullable<GiveawayOnStream>;
type Open = Extract<Giveaway, { phase: "open" }>;
type Drawing = Extract<Giveaway, { phase: "drawing" }>;
type Won = Extract<Giveaway, { phase: "winner" | "accepted" }>;

export interface GiveawayCardProps {
  readonly settings: GiveawayCardSettings;
  readonly giveaway: GiveawayOnStream;
}

export function parseGiveawayCardProps(raw: RawProps): Result<GiveawayCardProps> {
  const settings = giveawayCardSettings(raw);
  if (!settings) return fail("the giveaway card's settings must be ones S-O30 offers");
  const giveaway = giveawayOnStreamSchema.safeParse(raw.giveaway ?? null);
  if (!giveaway.success) return fail("giveaway must be a giveaway from the Core");
  return ok({ settings, giveaway: giveaway.data });
}

// ---------------------------------------------------------------- words

/** Twitch's longest name: a longer one (a covered name, a name from elsewhere) ends in "…". */
export const GIVEAWAY_NAME_MAX = 25;

/** A name as the card shows it: at most 25 characters, the last "…" when cut. Counts characters, not UTF-16 units. */
export function cardName(name: string): string {
  const chars = Array.from(name);
  return chars.length > GIVEAWAY_NAME_MAX ? `${chars.slice(0, GIVEAWAY_NAME_MAX - 1).join("")}…` : name;
}

/** How long ago someone came in: "just now", "4 s", "2 min". */
export function agoWords(ms: number): string {
  if (ms < 2_000) return "just now";
  if (ms < 60_000) return `${Math.floor(ms / 1000)} s`;
  return `${Math.floor(ms / 60_000)} min`;
}

/**
 * A size for words that must fit the card at their longest (lesson 71): "l" up to `large` characters, "m" up to
 * `medium`, "s" beyond. The theme's HTML has each as no class, `.long` and `.longer`.
 */
export function sizeFor(text: string, large: number, medium: number): "l" | "m" | "s" {
  const n = Array.from(text).length;
  return n <= large ? "l" : n <= medium ? "m" : "s";
}

/** "214 entered". */
export const enteredWords = (n: number): string => `${numberWords(n)} entered`;

/** One piece of "how to enter": words, or a word set in type (the command, the word) or lit (the reward). */
export type HowPiece = { readonly text: string; readonly kind: "words" | "code" | "reward" };

/**
 * How to enter, in pieces: "Type !join or redeem Enter the giveaway"; at the last call, "Type !join now".
 * Every way the giveaway has, joined with commas and "or". Empty when it has none.
 */
export function howPieces(enter: Open["enter"], lastCall: boolean): HowPiece[] {
  const ways: HowPiece[][] = [];
  if (enter.command)
    ways.push([
      { text: "type ", kind: "words" },
      { text: enter.command, kind: "code" },
    ]);
  if (enter.reward)
    ways.push([
      { text: "redeem ", kind: "words" },
      { text: enter.reward, kind: "reward" },
    ]);
  if (enter.word)
    ways.push([
      { text: "say ", kind: "words" },
      { text: enter.word, kind: "code" },
      { text: " in chat", kind: "words" },
    ]);
  if (ways.length === 0) return [];
  const out: HowPiece[] = [];
  ways.forEach((way, i) => {
    if (i > 0) out.push({ text: i === ways.length - 1 ? " or " : ", ", kind: "words" });
    out.push(...way);
  });
  if (lastCall) out.push({ text: " now", kind: "words" });
  const first = out[0]!;
  out[0] = { ...first, text: first.text.charAt(0).toUpperCase() + first.text.slice(1) };
  return out;
}

// ---------------------------------------------------------------- the shuffle

/** Steps in the shuffle, the first gap, and how much longer each gap is than the one before (ms). */
export const SHUFFLE_STEPS = 25;
const FIRST_GAP_MS = 70;
const GROWTH_MS = (GIVEAWAY_DRAW_MS - SHUFFLE_STEPS * FIRST_GAP_MS) / ((SHUFFLE_STEPS * (SHUFFLE_STEPS + 1)) / 2);

/** When step `k` (1 to SHUFFLE_STEPS) comes, in ms from the start: fast at first, slowing to the last at GIVEAWAY_DRAW_MS. */
export function shuffleStepAt(k: number): number {
  return Math.round(FIRST_GAP_MS * k + (GROWTH_MS * k * (k + 1)) / 2);
}

/** The step the shuffle is on `elapsed` ms after it started: 0 before the first, SHUFFLE_STEPS once it has landed. */
export function shuffleStep(elapsed: number): number {
  let k = 0;
  while (k < SHUFFLE_STEPS && shuffleStepAt(k + 1) <= elapsed) k++;
  return k;
}

/**
 * The names on show at step `k`: the one in the middle, the one before it and the one after. The last
 * step is the winner. Taken in turn from `shuffle` (whose order the Core made from the fair draw).
 */
export function shuffleNames(shuffle: readonly string[], winner: string, k: number): { before: string; pick: string; after: string } {
  const names = shuffle.includes(winner) ? shuffle : [...shuffle, winner];
  const n = names.length;
  const w = names.indexOf(winner);
  const at = (step: number): string => names[(((w - (SHUFFLE_STEPS - step)) % n) + n) % n] ?? winner;
  return { before: at(k - 1), pick: at(k), after: at(k + 1) };
}

// ---------------------------------------------------------------- what it says

const wonLabel = (g: Won, title: string): string => (title === "" ? "" : `${title} winner${g.of > 1 ? ` ${g.place} of ${g.of}` : ""}`);
const claimLeft = (g: Won, settings: GiveawayCardSettings, now: number): number =>
  g.phase === "winner" && settings.showClaim && g.claimUntil !== null ? Math.max(0, g.claimUntil - now) : 0;
const LONG_CLASSES = { l: [], m: ["long"], s: ["longer"] } as const;
const prizeClasses = (prize: string): readonly string[] => LONG_CLASSES[sizeFor(prize, 24, 40)].map((long) => `${long}-prize`);
/** Everything, empty: each stage fills in what the card shows at it. */
const NOTHING = { label: "", heading: "", prize: "", how: "", count: "", who: "", time: "", name: "", before: "", after: "", status: "", test: "" };

/**
 * What the card says at `now`. A name in the draw is given when the shuffle reaches it and not before, and nothing at all
 * is said of the draw while the names are on the Wheel.
 */
export function giveawayNow(p: GiveawayCardProps, now: number, numbers: (names: readonly string[]) => string[]): CardNow {
  const g = p.giveaway!;
  const { settings } = p;
  const say = (
    texts: Partial<typeof NOTHING>,
    classes: readonly string[],
    more: { readonly newness?: string; readonly vars?: CardNow["vars"]; readonly lists?: CardNow["lists"] } = {},
  ): CardNow => ({
    texts: { ...NOTHING, label: settings.title, prize: g.prize, ...texts, test: g.test ? "Test" : "" },
    vars: { "--percent": 0, "--seconds": 0, ...more.vars },
    classes: [...classes, ...prizeClasses(g.prize)],
    newness: more.newness ?? null,
    lists: { entry: [], piece: [], ...more.lists },
    size: null,
    align: "left",
    bySide: true,
  });
  const count = "count" in g ? numberWords(g.count) : "";
  switch (g.phase) {
    case "open": {
      const left = g.endsAt === null ? null : Math.max(0, g.endsAt - now);
      const last = left !== null && left <= GIVEAWAY_LAST_CALL_MS;
      const entries = last ? [] : g.last.slice(0, settings.names);
      const keys = numbers(entries.map((entry) => `${entry.name}@${entry.at}`));
      const pieces = howPieces(g.enter, last);
      return say(
        {
          heading: last ? "Last call" : g.prize,
          how: pieces.map((piece) => piece.text).join(""),
          count,
          who: !last && settings.showWho ? g.who : "",
          time: left === null ? "" : clockWords(left),
        },
        ["open", ...classesOf({ "last-call": last, timed: left !== null }), ...LONG_CLASSES[last ? "l" : sizeFor(g.prize, 24, 40)]],
        {
          newness: String(g.count),
          vars: left === null ? {} : { "--percent": timeLeftPercent(left, g), "--seconds": secondsOf(left) },
          lists: {
            entry: entries.map((entry, i) =>
              lookItem(keys[i]!, { name: cardName(entry.name), ago: agoWords(Math.max(0, now - entry.at)) }, i === 0 ? ["newest"] : [], keys[i]),
            ),
            piece: pieces.map((piece, i) => lookItem(`${i} ${piece.kind}`, { words: piece.text }, piece.kind === "words" ? [] : [piece.kind])),
          },
        },
      );
    }
    case "closed":
      return say({ heading: "Entries closed", count, status: "Drawing soon" }, ["closed"]);
    case "drawing": {
      if (g.onWheel) return say({ heading: g.prize, count }, ["on-wheel", ...LONG_CLASSES[sizeFor(g.prize, 24, 40)]]);
      const draw = drawingNow(g, now);
      return say(
        { heading: "Drawing a winner", count, name: draw.pick, before: draw.before, after: draw.after, status: "Good luck!" },
        ["drawing", ...classesOf({ landed: draw.step >= SHUFFLE_STEPS }), ...LONG_CLASSES[sizeFor(draw.pick, 12, 18)]],
        { newness: `draw ${draw.step}` },
      );
    }
    case "winner":
    case "accepted": {
      const left = claimLeft(g, settings, now);
      const name = cardName(g.winner);
      return say(
        {
          label: wonLabel(g, settings.title),
          name,
          time: left > 0 ? clockWords(left) : "",
          status: g.phase === "accepted" ? "Congratulations!" : left > 0 ? "Type in chat to claim" : "",
        },
        ["won", ...classesOf({ accepted: g.phase === "accepted", timed: left > 0 }), ...LONG_CLASSES[sizeFor(name, 10, 16)]],
        // Each of several winners is a reveal of its own; the same one accepted isn't.
        { newness: `won ${g.place} ${g.winner}`, vars: { "--seconds": secondsOf(left) } },
      );
    }
  }
}

/** How much of the time to enter is left, 100 to 0, to a hundredth. */
const timeLeftPercent = (left: number, g: Open): number => Math.round(Math.min(1, left / Math.max(1, (g.endsAt ?? 0) - g.openedAt)) * 10_000) / 100;

/** The names the draw has on show at `now`. With one name in it there is none before or after. */
function drawingNow(g: Drawing, now: number): { step: number; before: string; pick: string; after: string } {
  const step = shuffleStep(Math.max(0, now - g.startedAt));
  const names = shuffleNames(g.shuffle, g.winner, step);
  const alone = new Set([...g.shuffle, g.winner]).size < 2;
  return { step, pick: cardName(names.pick), before: alone ? "" : cardName(names.before), after: alone ? "" : cardName(names.after) };
}

/** There is none, or its accepted winner has had their time: nothing shows. */
const giveawayOver = (g: GiveawayOnStream, now: number): boolean => !g || (g.phase === "accepted" && now >= g.showUntil);

/** When it says something else by itself. */
function giveawayTick({ giveaway, settings }: GiveawayCardProps, now: number): number | null {
  const g = giveaway!;
  switch (g.phase) {
    case "open":
      // Once a second with no timer too: how long ago each name came in.
      return (g.endsAt === null ? null : untilNextSecond(g.endsAt, now)) ?? 1000;
    case "closed":
      return null;
    case "drawing": {
      const step = shuffleStep(Math.max(0, now - g.startedAt));
      return g.onWheel || step >= SHUFFLE_STEPS ? null : g.startedAt + shuffleStepAt(step + 1) - now;
    }
    case "winner":
      return claimLeft(g, settings, now) > 0 ? untilNextSecond(g.claimUntil!, now) : null;
    case "accepted":
      return g.showUntil - now;
  }
}

function mountGiveawayCard(ctx: WidgetContext, first: GiveawayCardProps) {
  const numbers = itemNumbers();
  const card = mountLiveCard<GiveawayCardProps>(ctx, first, {
    atOnce: true,
    key: ({ giveaway }, now) => (giveawayOver(giveaway, now) ? null : giveaway!.id),
    nextTick: giveawayTick,
    says: (p, now) => giveawayNow(p, now, numbers),
  });
  return { ...card, busy: card.showing };
}

export const giveawayCard: WidgetDefinition<GiveawayCardProps> = {
  type: GIVEAWAY_CARD_WIDGET,
  props: parseGiveawayCardProps,
  mount: mountGiveawayCard,
};
