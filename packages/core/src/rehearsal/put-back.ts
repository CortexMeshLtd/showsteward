/**
 * Rehearsal (D-47): the record of the rehearsal running now (`rehearsal-now`), and putting back what an older
 * ShowSteward took down in it.
 *
 * This ShowSteward saves nothing a rehearsal changes: counters, goal bars, the latest follower and donation,
 * the event list and the top lists keep the rehearsal's changes in a copy that is only shown, and drop it when
 * it ends (pretend-copy.ts, counters.ts). So what real people did meanwhile stays, and nothing is put back,
 * and its record keeps nothing. An older one took down those areas as they were when it started, and put
 * them back whole when it ended: a record it left when it closed during a rehearsal is put back here once.
 */
import { goalCountKey, rehearsalNowSchema, type PlayerWidget, type RehearsalKept, type RehearsalNow } from "@showsteward/protocol";
import { countersArea } from "../counters/index.js";
import type { Overlay } from "../overlay/index.js";
import type { Logger } from "../ports/index.js";
import { defineArea, type AreaDefinition, type Settings } from "../settings/index.js";

export type { RehearsalKept, RehearsalNow };

/**
 * The rehearsal running now and what it will put back, written before its first change. Found at start-up,
 * it was running when ShowSteward closed: it is put back and ended. Holds viewers' names (the latest
 * follower, the top lists), and is about this PC only.
 */
export const rehearsalNowArea = defineArea<RehearsalNow>({
  name: "rehearsal-now",
  version: 1,
  defaults: { running: null },
  oneBackup: true,
  parse: (data) => rehearsalNowSchema.parse(data),
  // What runs here is no part of a set-up: a file or a backup never starts or ends one.
  keepRunning: (_next, now) => now,
});

export interface RehearsalKeeper {
  /** Resolves with null when everything is back, or with why not, in words. Never rejects. */
  putBack(kept: RehearsalKept): Promise<string | null>;
}

export interface RehearsalKeeperDeps {
  settings: Pick<Settings, "get" | "set">;
  /** Put back whole. */
  areas: readonly AreaDefinition<unknown>[];
  overlay: Pick<Overlay, "saved" | "updateWidget">;
  logger: Logger;
}

/** The goal bars that move on by themselves and save what they count (overlay/goal-counts.ts). */
const movesByItself = (w: PlayerWidget): boolean => goalCountKey(w) !== null;

export function createRehearsalKeeper(deps: RehearsalKeeperDeps): RehearsalKeeper {
  const log = deps.logger.child("rehearsal");
  const words = (err: unknown): string => (err instanceof Error ? err.message : String(err));

  return {
    async putBack(kept) {
      const failed: string[] = [];
      for (const area of deps.areas) {
        if (!Object.hasOwn(kept.areas, area.name)) continue;
        try {
          await deps.settings.set(area, area.parse(kept.areas[area.name]));
        } catch (err) {
          log.warn("an area was not put back after a rehearsal", { area: area.name, error: words(err) });
          failed.push(area.name);
        }
      }
      try {
        const doc = deps.settings.get(countersArea);
        const before = new Map(kept.counters.map((c) => [c.id, c]));
        const counters = doc.counters.map((c) => {
          const was = before.get(c.id);
          return was ? { ...c, value: was.value, last: was.last as typeof c.last } : c;
        });
        if (JSON.stringify(counters) !== JSON.stringify(doc.counters)) await deps.settings.set(countersArea, { ...doc, counters });
      } catch (err) {
        log.warn("counters were not put back after a rehearsal", { error: words(err) });
        failed.push("counters");
      }
      for (const goal of kept.goals) {
        const widget = deps.overlay
          .saved()
          .layouts.find((l) => l.id === goal.layout)
          ?.widgets.find((w) => w.id === goal.widget);
        if (!widget || !movesByItself(widget) || Number(widget.props.current) === goal.current) continue;
        try {
          await deps.overlay.updateWidget(widget.id, { props: { ...widget.props, current: goal.current } }, goal.layout);
        } catch (err) {
          log.warn("a goal bar was not put back after a rehearsal", { widget: goal.widget, error: words(err) });
          failed.push("goals");
        }
      }
      if (failed.length === 0) return null;
      return failed.includes("counters") || failed.includes("goals")
        ? "Some counts and goals could not be put back as they were. Check them on the Counters panel and the overlay."
        : "Some of what the overlay shows could not be put back as it was. Check the latest follower and the top lists.";
    },
  };
}
