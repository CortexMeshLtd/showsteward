/**
 * What a rehearsal asks of OBS is really done, and OBS then says it happened as it does for anything (D-47). So
 * each part that asks for a pretend run says so here first, and the event OBS answers with is published with the
 * rehearsal's mark (events.ts): rules it starts, Activity and the counts know it was pretend (lesson 138).
 */
import type { ObsEventType } from "@showsteward/protocol";
import { steadyNow, type Clock } from "../ports/index.js";

/** How long OBS may take to say a change happened and it still counts as the one asked for. */
export const PRETEND_OBS_MS = 15_000;
const MOST = 50;

export interface PretendObs {
  /** A pretend run is about to make this happen in OBS. Call the answer when it didn't after all. */
  expect(type: ObsEventType, matches?: (payload: Readonly<Record<string, unknown>>) => boolean): () => void;
  /** Whether this event is one a pretend run asked for. Each is used once. */
  take(type: ObsEventType, payload: Readonly<Record<string, unknown>>): boolean;
}

export function createPretendObs(clock: Clock): PretendObs {
  const steady = steadyNow(clock);
  let expected: { type: ObsEventType; matches: (payload: Readonly<Record<string, unknown>>) => boolean; until: number }[] = [];
  return {
    expect(type, matches = () => true) {
      const one = { type, matches, until: steady() + PRETEND_OBS_MS };
      expected = [...expected, one].slice(-MOST);
      return () => void (expected = expected.filter((e) => e !== one));
    },
    take(type, payload) {
      const now = steady();
      expected = expected.filter((e) => e.until >= now);
      const found = expected.find((e) => e.type === type && e.matches(payload));
      if (!found) return false;
      expected = expected.filter((e) => e !== found);
      return true;
    },
  };
}
