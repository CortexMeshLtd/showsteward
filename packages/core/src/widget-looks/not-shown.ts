/**
 * Which alerts a look shows nothing for, so that those have the built-in card from their first moment. The overlay's pages used to find
 * it out by themselves, from the first alert that showed nothing, and each forgot it when OBS loaded it again.
 *
 * It is kept by what is in the HTML (its hash), and found out in two ways:
 * - The page of the Studio's previews looks at every version out of sight, once, as every alert there is (player looks/look-over.ts):
 *   after a Save, after an update, and again when an alert gets a size it wasn't looked at in. Nothing waits for it.
 * - While an alert plays, by the page it plays on. That stays until the streamer presses "Try it again" or changes the HTML, also
 *   where the looking says otherwise: a viewer saw it.
 *
 * Who it is about: nobody. The `looks-not-shown` settings area is stored locally, and is in no backup and no file for somebody else, as
 * it is found out again there.
 */
import { looksNotShownSchema, type LookOverReport, type LooksNotShown, type LookType } from "@showsteward/protocol";
import type { Logger, Schedule } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";

/** A version nobody has answered for in this long after its looking began is passed over until the next start. */
export const LOOK_OVER_MS = 60_000;
/** More than any streamer has of HTML for alerts at once. Those of none of their themes go first. */
const KEPT = 500;

type Kept = LooksNotShown["looks"][number];

export const looksNotShownArea = defineArea<LooksNotShown>({
  name: "looks-not-shown",
  version: 1,
  defaults: { looks: [] },
  parse(data) {
    const parsed = looksNotShownSchema.safeParse(data);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "not what looks don't show");
    return parsed.data;
  },
});

/** A look of the streamer's for alerts, or for a sound's small alert, as it is saved now. */
export interface LookToSee {
  readonly id: string;
  readonly hash: string;
  readonly type: LookType;
}
/** One to look at now. */
export interface LookingAt extends LookToSee {
  readonly turn: number;
}

/** What came of looking again. `late`: it wasn't looked at in time, and may be in a minute. `undrawn`: it can't be drawn, now or later. */
export type Again = readonly string[] | "late" | "undrawn";

export interface NotShown {
  of(hash: string): readonly string[];
  /** An alert showed nothing on an overlay page. */
  seenOnStream(hash: string, alerts: readonly string[]): void;
  /** What is to be looked at now; the same until it is over. Null: nothing. */
  next(): LookingAt | null;
  /** What the previews' pages say of it. */
  heard(reports: readonly LookOverReport[]): void;
  /** "Try it again": looks at it at once, and answers with what it shows nothing for now. */
  again(hash: string): Promise<Again>;
}

export interface NotShownDeps {
  settings: Pick<Settings, "get" | "update">;
  /** The streamer's saved HTML that may be drawn, the theme in use first. */
  looks: () => readonly LookToSee[];
  /** Whether any look still has this version. */
  isKept: (hash: string) => boolean;
  /** The sizes the streamer's alerts have. */
  sizes: () => readonly string[];
  schedule: Schedule;
  /** There may be something else to look at. */
  changed: () => void;
  logger: Logger;
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** Whether every one of these is still hidden: a whole kind holds each size of it. */
export const stillHides = (before: readonly string[], now: readonly string[]): boolean =>
  before.every((sort) => now.includes(sort) || now.includes(`${sort.split(" ")[0]} *`));

export function createNotShown({ settings, looks, isKept, sizes, schedule, changed, logger }: NotShownDeps): NotShown {
  let now: (LookingAt & { readonly sizes: readonly string[]; readonly stop: (() => void) | null }) | null = null;
  let turns = 0;
  const passedOver = new Set<string>();
  /** Those that "Try it again" waits for. */
  const asked = new Map<string, ((hides: Again) => void)[]>();
  const find = (hash: string): Kept | undefined => settings.get(looksNotShownArea).looks.find((l) => l.hash === hash);

  function keep(hash: string, next: (was: Kept) => Kept): void {
    settings
      .update(looksNotShownArea, ({ looks }) => {
        const was = looks.find((l) => l.hash === hash) ?? { hash, hides: [], onStream: [], sizes: null };
        const all = [...looks.filter((l) => l.hash !== hash), next(was)];
        return { looks: (all.length <= KEPT ? all : all.filter((l) => l.hash === hash || isKept(l.hash))).slice(-KEPT) };
      })
      .catch((err: unknown) => logger.error("could not keep which alerts a look doesn't show", { error: err instanceof Error ? err.message : String(err) }));
  }

  const answer = (hash: string, hides: Again): void => {
    const waiting = asked.get(hash) ?? [];
    asked.delete(hash);
    for (const done of waiting) done(hides);
  };

  function over(): void {
    now?.stop?.();
    now = null;
    changed();
  }

  const wants = ({ hash }: LookToSee, has: readonly string[]): boolean => {
    if (asked.has(hash)) return true;
    if (passedOver.has(hash)) return false;
    const seenIn = find(hash)?.sizes;
    return !seenIn || has.some((size) => !seenIn.includes(size));
  };

  return {
    of(hash) {
      const kept = find(hash);
      return kept ? [...new Set([...kept.hides, ...kept.onStream])] : [];
    },

    seenOnStream(hash, alerts) {
      const fresh = alerts.filter((a) => !find(hash)?.onStream.includes(a));
      if (fresh.length === 0) return;
      logger.info("a look showed nothing for an alert, so those have the built-in card from now on", { alerts: fresh.join(", ") });
      keep(hash, (was) => ({ ...was, onStream: [...new Set([...was.onStream, ...fresh])] }));
    },

    next() {
      const all = looks();
      const has = sizes();
      const is = now;
      // Changed, deleted, or one the streamer waits for comes first.
      if (is && all.some((l) => l.hash === is.hash) && (asked.size === 0 || asked.has(is.hash))) return is;
      const next = all.find((l) => asked.has(l.hash)) ?? all.find((l) => wants(l, has));
      now?.stop?.();
      now = next ? { id: next.id, hash: next.hash, type: next.type, turn: ++turns, sizes: has, stop: null } : null;
      return now;
    },

    heard(reports) {
      const mine = reports.filter((r) => r.turn === now?.turn && r.hash === now.hash);
      const report = mine.find((r) => r.done) ?? mine[0];
      if (!now || !report) return;
      const { hash, sizes: seenIn } = now;
      if (!report.done) {
        // Its page is there from now on.
        if (now.stop === null)
          now = {
            ...now,
            stop: schedule(() => {
              if (now?.hash !== hash) return;
              logger.warn("a look for alerts was looked at for too long, so it is left until the next start", { look: now.id });
              passedOver.add(hash);
              answer(hash, "late");
              over();
            }, LOOK_OVER_MS),
          };
        return;
      }
      if (report.whole) {
        const again = asked.has(hash);
        const before = find(hash);
        // Asked for by the streamer, it is also the way back from what was found on stream.
        const onStream = again ? [] : (before?.onStream ?? []);
        if (!before || !same(before.hides, report.hides) || !same(before.onStream, onStream) || !before.sizes || !same(before.sizes, seenIn))
          keep(hash, (was) => ({ ...was, hides: [...report.hides], onStream, sizes: [...seenIn] }));
        passedOver.delete(hash);
      } else {
        logger.warn("a look for alerts couldn't be drawn to be looked at, so it is left until the next start", { look: now.id });
        passedOver.add(hash);
      }
      answer(hash, report.whole ? report.hides : "undrawn");
      over();
    },

    again(hash) {
      return new Promise((done) => {
        let stop = (): void => undefined;
        const said = (hides: Again): void => {
          stop();
          done(hides);
        };
        // The page it is looked at on may never come.
        stop = schedule(() => {
          const others = (asked.get(hash) ?? []).filter((one) => one !== said);
          if (others.length > 0) asked.set(hash, others);
          else asked.delete(hash);
          done("late");
        }, LOOK_OVER_MS);
        // Looked at afresh, also where it is being looked at already.
        if (now?.hash === hash) {
          now.stop?.();
          now = null;
        }
        asked.set(hash, [...(asked.get(hash) ?? []), said]);
        changed();
      });
    },
  };
}
