/**
 * The Giveaway card's page (S-O30; O-32, decision 68): its settings as the page shows them, the samples its
 * preview draws, and the pretend giveaway "Play a pretend giveaway" plays. Pure, so it is tested alone.
 *
 * Nothing here draws a winner: the pretend one is the drawing's own, mossy_owl, and it plays in the preview only.
 * Real draws are made in the Core (decision 68).
 */
import {
  GIVEAWAY_CARD_DEFAULTS,
  GIVEAWAY_DRAW_MS,
  giveawayCardSettings,
  sampleGiveawayOpen,
  type GiveawayCardSettings,
  type GiveawayOnStream,
  type PlayerWidget,
} from "@showsteward/protocol";

/** Where the giveaways themselves are set (S-62). */
export const GIVEAWAYS_HREF = "#giveaways";

/** The card's settings from the widget, each missing one its default. */
export const giveawayCardSettingsOf = (widget: Pick<PlayerWidget, "props">): GiveawayCardSettings =>
  giveawayCardSettings(widget.props) ?? { ...GIVEAWAY_CARD_DEFAULTS };

/**
 * "Show who just entered" switched on: the names the card had before it was switched off, else the drawing's 3.
 * Off is 0 names ("When off, just how many").
 */
export function namesWhenOn(names: GiveawayCardSettings["names"]): Exclude<GiveawayCardSettings["names"], 0> {
  return names === 0 ? GIVEAWAY_CARD_DEFAULTS.names || 3 : names;
}

/** "5 seconds", "15 seconds". */
export const secondsWords = (n: number): string => `${n} ${n === 1 ? "second" : "seconds"}`;

// ---------------------------------------------------------------- the preview's samples

const PRIZE = "Elden Ring key (Steam)";

/** O-32's open giveaway, as drawn, without the Test mark (the drawing has none). */
export const stillOpen = (now: number): NonNullable<GiveawayOnStream> => ({ ...sampleGiveawayOpen(now), test: false });

// ---------------------------------------------------------------- a pretend giveaway

/** How long the pretend giveaway takes entries, how often someone comes in, and how long its winner waits to be accepted. */
export const PRETEND_OPEN_MS = 16_000;
export const PRETEND_JOIN_MS = 1_500;
export const PRETEND_WINNER_MS = 8_000;
/** Its claim timer: the card counts it down while the winner waits. */
const PRETEND_CLAIM_MS = 60_000;
/** Who comes in, in turn, and the winner the drawing shows. */
const PRETEND_PEOPLE = [
  "tin_can_tom",
  "alexplays",
  "Rookwood",
  "DeeDeeBricks",
  "new_neighbour",
  "Kettle_Kat",
  "Peat_and_Moss",
  "quiet_quill",
  "lantern_lu",
  "pixel_pip",
];
const PRETEND_WINNER = "mossy_owl";
const PRETEND_FIRST_COUNT = 205;

/** The whole pretend giveaway, from opening to the card going. */
export const pretendLengthMs = (winnerSeconds: number): number => PRETEND_OPEN_MS + GIVEAWAY_DRAW_MS + PRETEND_WINNER_MS + winnerSeconds * 1000;

/**
 * What the card shows `elapsed` ms into a pretend giveaway that started at `startedAt`: entries open (someone
 * comes in every 1.5 seconds, the last call at the end), the draw's shuffle, the winner with a claim timer, then
 * the winner accepted for the card's own "Keep the winner up for", then nothing (the card goes).
 */
export function pretendGiveaway(run: number, startedAt: number, elapsed: number, winnerSeconds: number): GiveawayOnStream {
  const base = { id: `pretend-${run}`, prize: PRIZE, test: false };
  const closesAt = startedAt + PRETEND_OPEN_MS;
  if (elapsed < PRETEND_OPEN_MS) {
    const joined = Math.min(PRETEND_PEOPLE.length, 1 + Math.floor(elapsed / PRETEND_JOIN_MS));
    const last = PRETEND_PEOPLE.slice(0, joined)
      .map((name, i) => ({ name, at: startedAt + i * PRETEND_JOIN_MS }))
      .reverse()
      .slice(0, 10);
    return {
      ...base,
      phase: "open",
      openedAt: startedAt,
      endsAt: closesAt,
      count: PRETEND_FIRST_COUNT + joined,
      last,
      enter: { command: "!join", reward: "Enter the giveaway", word: null },
      who: "Followers only",
    };
  }
  const count = PRETEND_FIRST_COUNT + PRETEND_PEOPLE.length + 1;
  const drawnAt = closesAt + GIVEAWAY_DRAW_MS;
  if (elapsed < PRETEND_OPEN_MS + GIVEAWAY_DRAW_MS)
    return { ...base, phase: "drawing", count, shuffle: [...PRETEND_PEOPLE, PRETEND_WINNER], winner: PRETEND_WINNER, startedAt: closesAt, onWheel: false };
  if (elapsed < PRETEND_OPEN_MS + GIVEAWAY_DRAW_MS + PRETEND_WINNER_MS)
    return { ...base, phase: "winner", winner: PRETEND_WINNER, claimUntil: drawnAt + PRETEND_CLAIM_MS, place: 1, of: 1 };
  if (elapsed < pretendLengthMs(winnerSeconds)) {
    const acceptedAt = drawnAt + PRETEND_WINNER_MS;
    return { ...base, phase: "accepted", winner: PRETEND_WINNER, place: 1, of: 1, showUntil: acceptedAt + winnerSeconds * 1000 };
  }
  return null;
}
