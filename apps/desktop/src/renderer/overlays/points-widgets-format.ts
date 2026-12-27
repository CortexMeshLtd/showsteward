/**
 * The Heist card's and the Leaderboard's pages (S-O25, S-O26; decision record 60): where they link, which
 * currency the leaderboard shows, and the pretend heist their preview plays. Pure, so it is tested alone.
 */
import { POINTS_SAMPLE_PEOPLE, sampleHeistResult, type HeistOnStream, type HeistResultSeconds } from "@showsteward/protocol";

/**
 * Where the links go: Games (S-51) and Viewer points (S-50), the points engine's pages.
 * (Their Studio routes are the points engine's; these are the names decision record 60 gives the pages.)
 */
export const GAMES_HREF = "#games";
export const VIEWER_POINTS_HREF = "#viewer-points";

// ---------------------------------------------------------------- the leaderboard's currency

/** A currency the Leaderboard can show: its id in the points engine and its name. */
export interface LeaderboardCurrency {
  id: string;
  name: string;
}

/**
 * The currency a leaderboard shows, from what its `currency` prop holds: that id, or a name (as the Core also
 * reads it), or the first currency for null or one that has gone (LEADERBOARD_DEFAULTS). Null while the
 * currencies aren't known.
 */
export function leaderboardCurrency(currencies: readonly LeaderboardCurrency[], stored: string | null): LeaderboardCurrency | null {
  const asked = stored ?? "";
  return currencies.find((c) => c.id === asked) ?? currencies.find((c) => c.name.toLowerCase() === asked.toLowerCase()) ?? currencies[0] ?? null;
}

/**
 * What to save when the streamer picks a currency in the list: its id, or nothing when it is the one the
 * board already shows (so a board left on "the first" stays so until another is picked).
 */
export function currencyChange(currencies: readonly LeaderboardCurrency[], stored: string | null, picked: string): { currency: string } | null {
  const now = leaderboardCurrency(currencies, stored);
  const chosen = currencies.find((c) => c.id === picked);
  return chosen && chosen.id !== now?.id ? { currency: chosen.id } : null;
}

// ---------------------------------------------------------------- a pretend heist

/** How long the pretend crew gathers, and how often someone joins it. */
export const PRETEND_GATHER_MS = 12_000;
export const PRETEND_JOIN_MS = 1_500;

const P = POINTS_SAMPLE_PEOPLE;
/** The pretend crew in the order they join. */
const PRETEND_CREW = [
  { user: P.tom, bet: 500 },
  { user: P.alexplays, bet: 1000 },
  { user: P.rookwood, bet: 300 },
  { user: P.deedee, bet: 250 },
  { user: P.neighbour, bet: 50 },
  { user: P.mossy, bet: 200 },
] as const;

/**
 * What the card shows `elapsed` ms into a pretend heist that started at `startedAt`: the crew gathering
 * (newest joiner first), then who got away, then nothing (the card goes) once the result has shown.
 */
export function pretendHeist(run: number, startedAt: number, elapsed: number, resultSeconds: HeistResultSeconds, currency: string): HeistOnStream {
  const id = `pretend-${run}`;
  if (elapsed < PRETEND_GATHER_MS) {
    const joined = Math.min(PRETEND_CREW.length, 1 + Math.floor(elapsed / PRETEND_JOIN_MS));
    return {
      phase: "gathering",
      id,
      currency,
      startedAt,
      endsAt: startedAt + PRETEND_GATHER_MS,
      crew: PRETEND_CREW.slice(0, joined).reverse(),
      joinLine: "!heist 100",
    };
  }
  if (elapsed < PRETEND_GATHER_MS + resultSeconds * 1000) return { ...sampleHeistResult(startedAt + PRETEND_GATHER_MS, resultSeconds, currency), id };
  return null;
}
