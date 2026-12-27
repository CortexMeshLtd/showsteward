/**
 * Limits a test of the whole app may shorten, so it needn't sit through a real minute (decision 75). Each has its real
 * length checked on a fake clock beside its own code. SHOWSTEWARD_TEST_LIMITS is a JSON file, read each time a limit
 * starts, so one test can shorten one limit and put it back: {"recordingQuestionMs": 5000}. It is taken only in the
 * temporary folder, with a data folder there and secrets in memory, as the other test hooks are, and only ever shortens.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export type TestLimit =
  /** How long the dashboard asks about a rule's recording (D-31). */
  | "recordingQuestionMs"
  /** How long a rehearsal's Mic silent stays (D-45). */
  | "pretendSilenceMs"
  /** One minute of a giveaway's "Close entries by itself". */
  | "giveawayMinuteMs"
  /** How long pairing waits for the Hue Bridge's button (S-53). */
  | "hueButtonMs";

/** The limit to use now, given its usual length. */
export type Limits = (name: TestLimit, usual: number) => number;

export const usualLimits: Limits = (_name, usual) => usual;

const SHORTEST_MS = 500;

const within = (outer: string, inner: string): boolean => {
  const rel = path.relative(path.resolve(outer), path.resolve(inner));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
};

/** The usual limits, unless this is a copy made for testing that names a file of shorter ones. */
export function limitsFrom(env: NodeJS.ProcessEnv, temporary = os.tmpdir()): Limits {
  const file = env.SHOWSTEWARD_TEST_LIMITS;
  const throwaway = !!env.SHOWSTEWARD_DATA_DIR && within(temporary, env.SHOWSTEWARD_DATA_DIR) && env.SHOWSTEWARD_SECRET_STORE === "memory";
  if (!file || !throwaway || !path.isAbsolute(file) || !within(temporary, file)) return usualLimits;
  return (name, usual) => {
    try {
      const asked = (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>)[name];
      return typeof asked === "number" && asked >= SHORTEST_MS ? Math.min(asked, usual) : usual;
    } catch {
      // No file: nothing is shortened now.
      return usual;
    }
  };
}
