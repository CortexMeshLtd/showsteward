/**
 * What a look for alerts is looked at as, out of sight, before a viewer sees an alert in it (not-shown.ts): every kind there is, as it
 * usually is and with all there can be of everything, in each sub tier, and every size the streamer's own alerts have.
 */
import {
  ALERT_KINDS_FIRST,
  ALERT_LOOK_KINDS,
  LOOK_OVER_MOST,
  type AlertSampleAsk,
  type AnyAlertKey,
  type LookOver,
  type SampleWords,
} from "@showsteward/protocol";
import { builtInLibrary, cardOf, cardSays } from "@showsteward/player";
import type { Alerts } from "../alerts/index.js";
import type { AlertSize } from "./widget-looks.js";

const ANY_LENGTH_MS = 6_000;
type Sample = Omit<AlertSampleAsk, "at" | "playing" | "turn">;

/** As it usually is, and with all there can be of everything. */
export const TRIED: readonly Pick<AlertSampleAsk, "big" | "longName" | "longMessage">[] = [{}, { big: true, longName: true, longMessage: true }];

/** Where the lines of a card would have words, whatever they are, a look has some to show. */
function madeUpLines(kind: AnyAlertKey, values: SampleWords["values"]): { title: string; main: string; second: string } {
  const { label } = ALERT_LOOK_KINDS[kind];
  const { user = label, summary = user, amount = label, message = "" } = values;
  return { title: summary, main: amount, second: message };
}

/** The words and the length one alert would have. Null: it was changed in the rule editor, so that nothing here can be tried on it. */
export function wordsOf(sampleCard: Alerts["sampleCard"], ask: Sample, length: number | null): SampleWords | null {
  try {
    const { play, alert, values } = sampleCard(ask, length);
    return { alert, values, ...madeUpLines(ask.kind, values), lengthMs: play.durationMs ?? ANY_LENGTH_MS };
  } catch {
    return null;
  }
}

type Tried = LookOver["alerts"][number];
const TIERS = ["Tier 1", "Tier 2", "Tier 3"];
/**
 * One alert as the overlay page would tell a look of it: its own lines, and where its animation has the card. In each sub tier, where it
 * has one. None for one that can't be tried (wordsOf).
 */
function asOnStream(sampleCard: Alerts["sampleCard"], ask: Sample, length: number | null, eachTier: boolean): Tried[] {
  try {
    const { play, alert, values, variation } = sampleCard(ask, length);
    const doc = play.document ?? builtInLibrary().get(play.animation);
    if (!doc) return [];
    // A video, say, has no card for a look now, and may be changed for one that has.
    const text = cardOf(doc) ? play.text : madeUpLines(ask.kind, values);
    const tiers = eachTier && TIERS.includes(values.tier ?? "") ? TIERS.map((tier) => ({ tier })) : [{}];
    return tiers.map((tier) => ({
      ...{ kind: ask.kind, lengthMs: play.durationMs ?? ANY_LENGTH_MS },
      now: { lists: {}, ...cardSays(doc, { alert, values: { ...values, ...tier }, variation }, text, { ...play.variables, ...tier }) },
    }));
  } catch {
    return [];
  }
}

/** The kinds first: with more sizes than there is room for, the last of those are left to the page an alert plays on. */
export function alertsToTry(sampleCard: Alerts["sampleCard"], sizes: readonly AlertSize[], length: number | null): Tried[] {
  const kinds = ALERT_KINDS_FIRST.flatMap((kind: AnyAlertKey) => TRIED.flatMap((how) => asOnStream(sampleCard, { kind, ...how }, length, true)));
  const own = sizes.flatMap(({ kind, alert, variation, byTier }) => asOnStream(sampleCard, { kind, id: alert, variation }, length, !byTier));
  return [...kinds, ...own].slice(0, LOOK_OVER_MOST);
}
