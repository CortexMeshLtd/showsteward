/**
 * Notices an overlay page that a look has brought to a standstill (decision 72). In OBS a look has a process of its own, and
 * the page itself takes over from one that hangs; in a browser that gives it none, the page hangs with it and can say nothing.
 *
 * So while a look draws an alert its page says so every two seconds (LOOK_LIMITS.answer.beatMs). One that said it and is then
 * silent for ten, though its connection is still there, stands still. It is looked at twice, a moment apart: after this PC
 * slept, or ShowSteward itself was busy, what the page did say is read first.
 */
import { LOOK_LIMITS, type AlertLookReport } from "@showsteward/protocol";
import { scheduleAt, type Schedule } from "../ports/index.js";
import type { LookPage } from "./widget-looks.js";

const SURE_MS = 3_000;

export interface LookSilenceDeps {
  readonly pages: () => readonly LookPage[];
  readonly now: () => number;
  readonly schedule: Schedule;
  /** These were drawing alerts when their page fell silent. */
  readonly froze: (looks: readonly AlertLookReport[]) => void;
}

const playing = (page: LookPage): readonly AlertLookReport[] => (page.obs ? (page.lastStatus?.alertLooks?.looks.filter((l) => l.playing) ?? []) : []);

export function createLookSilence({ pages, now, schedule, froze }: LookSilenceDeps): { heard(): void; stop(): void } {
  let cancel = (): void => undefined;
  /** The last word of each page that seems to stand still, and when it was found so. */
  let doubted: ReadonlyMap<string, number> = new Map();
  /** Told of already. */
  const told = new Set<string>();

  function heard(): void {
    cancel();
    const waiting = pages().flatMap((page) => {
      const at = page.lastStatus?.at;
      return at !== undefined && !told.has(at) && playing(page).length > 0 ? [{ page, at, due: Date.parse(at) + LOOK_LIMITS.answer.silentMs }] : [];
    });
    const late = waiting.filter((w) => w.due <= now());
    const sure = late.filter((w) => now() - (doubted.get(w.at) ?? Infinity) >= SURE_MS);
    doubted = new Map(late.map((w) => [w.at, doubted.get(w.at) ?? now()]));
    if (sure.length > 0) {
      for (const { at } of sure) told.add(at);
      froze(sure.flatMap((w) => playing(w.page)));
    }
    const rest = waiting.filter((w) => !sure.includes(w));
    if (rest.length === 0) return;
    const next = Math.min(...rest.map((w) => (doubted.has(w.at) ? doubted.get(w.at)! + SURE_MS : w.due)));
    cancel = scheduleAt(schedule, now, next, heard);
  }
  return { heard, stop: () => cancel() };
}
