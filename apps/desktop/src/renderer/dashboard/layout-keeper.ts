/**
 * Keeps the dashboard's layouts in step with the Core (D-24). Each change is shown at once and
 * saved straight away; while the Core is away it waits here and goes when the Core is back.
 *
 * Nothing is saved until the stored layouts have been read once. Changes made before that were made
 * to the usual layouts this window started with, so only the parts that were changed go over the
 * stored ones; the same holds for changes that waited while the Core was away. The read is tried
 * again until it works.
 *
 * The dashboard and every extra window (D-61) keep the same area, each with a keeper of its own, and a save is of all of
 * it. So a change another window made while this one's was on its way is put together with it and sent again: the Core
 * has only what it was sent last, and the window whose save came last is the one that heard the other's first.
 */
import { DEFAULT_DASHBOARD_LAYOUTS, type DashboardLayouts, type ExtraWindow } from "@showsteward/protocol";

export interface LayoutKeeperDeps {
  /** The stored layouts, or null when they cannot be understood. */
  read: () => Promise<DashboardLayouts | null>;
  save: (layouts: DashboardLayouts) => Promise<unknown>;
  show: (layouts: DashboardLayouts) => void;
  /** Nothing chosen yet: the layouts with the one that suits the window chosen. */
  firstChoice: (layouts: DashboardLayouts) => DashboardLayouts;
  /** The Core is there and did not take a save. The change still waits. */
  onRefused: () => void;
  retryMs?: number;
}

/** "waiting": the Core is away, or the stored layouts have not been read yet. */
export type LayoutsSaved = "saved" | "waiting" | "refused";

export interface LayoutKeeper {
  now(): DashboardLayouts;
  change(next: DashboardLayouts): void;
  connected(on: boolean): void;
  /** The Core says the stored layouts changed. */
  heard(stored: DashboardLayouts): void;
  /** Once what is on its way has arrived: whether every change is saved. */
  settled: () => Promise<LayoutsSaved>;
  stop(): void;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What was changed from `base` to `mine`, over `stored`. */
export function mergeLayouts(base: DashboardLayouts, mine: DashboardLayouts, stored: DashboardLayouts): DashboardLayouts {
  const pick = <K extends keyof DashboardLayouts>(key: K): DashboardLayouts[K] => (same(base[key], mine[key]) ? stored[key] : mine[key]);
  return {
    ...stored,
    chosen: pick("chosen"),
    picked: pick("picked"),
    landscape: pick("landscape"),
    portrait: pick("portrait"),
    mine: pick("mine"),
    windows: mergeWindows(base.windows, mine.windows, stored.windows),
  };
}

/** The extra windows one by one, so a window renamed here and another given a panel there are both kept. */
function mergeWindows(base: readonly ExtraWindow[], mine: readonly ExtraWindow[], stored: ExtraWindow[]): ExtraWindow[] {
  if (same(base, mine)) return stored;
  const was = new Map(base.map((w) => [w.id, w]));
  const is = new Map(mine.map((w) => [w.id, w]));
  const merged = stored
    // Deleted here.
    .filter((w) => !was.has(w.id) || is.has(w.id))
    .map((w): ExtraWindow => {
      const here = is.get(w.id);
      if (!here) return w;
      const before = was.get(w.id);
      return {
        id: w.id,
        name: same(before?.name, here.name) ? w.name : here.name,
        layout: same(before?.layout, here.layout) ? w.layout : here.layout,
      };
    });
  // Made here, or put back by an Undo: where it was. One that was there and is no longer was deleted in another window.
  mine.forEach((w, at) => {
    if (!was.has(w.id) && !merged.some((m) => m.id === w.id)) merged.splice(at, 0, w);
  });
  return merged;
}

export function createLayoutKeeper(deps: LayoutKeeperDeps): LayoutKeeper {
  const retryMs = deps.retryMs ?? 2_000;
  let shown: DashboardLayouts = DEFAULT_DASHBOARD_LAYOUTS;
  /** What is stored, as far as this window knows. */
  let base: DashboardLayouts = DEFAULT_DASHBOARD_LAYOUTS;
  let unsaved = false;
  let ready = false;
  let online = false;
  let visit = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<boolean> | null = null;
  /** What is on its way to the Core now. */
  let onItsWay: DashboardLayouts | null = null;

  const put = (next: DashboardLayouts): void => {
    shown = next;
    deps.show(next);
  };

  /** Sends until the Core has the layouts on show. False when it did not take them. */
  const run = async (): Promise<boolean> => {
    try {
      while (unsaved && ready) {
        const value = shown;
        onItsWay = value;
        await deps.save(value);
        onItsWay = null;
        base = value;
        if (value === shown) unsaved = false;
      }
      return true;
    } catch {
      onItsWay = null;
      if (ready) deps.onRefused();
      return false;
    }
  };
  const send = (): Promise<boolean> => {
    sending ??= run().finally(() => {
      sending = null;
    });
    return sending;
  };

  const load = (mine: number): void => {
    const again = (): void => {
      if (mine === visit) retry = setTimeout(() => load(mine), retryMs);
    };
    deps.read().then((stored) => {
      if (mine !== visit) return;
      if (!stored) return again();
      let next = unsaved ? mergeLayouts(base, shown, stored) : stored;
      if (!next.picked) next = deps.firstChoice(next);
      base = stored;
      unsaved = !same(next, stored);
      ready = true;
      put(next);
      // A save from before the Core went away may still be failing: this one goes after it.
      if (unsaved) void Promise.resolve(sending).then(() => send());
    }, again);
  };

  return {
    now: () => shown,
    change(next) {
      unsaved = true;
      put(next);
      if (ready) void send();
    },
    connected(on) {
      if (on === online) return;
      online = on;
      ready = false;
      visit += 1;
      clearTimeout(retry);
      if (on) load(visit);
    },
    heard(stored) {
      // Not read yet: the read has it. Or this window's own save coming back.
      if (!ready || (onItsWay && same(onItsWay, stored))) return;
      // Another window's, while a change of this one is not saved yet: both, and what is on its way is sent again with it.
      // What was put together stays this window's to send, or a third window's save could take it away again.
      const next = unsaved ? mergeLayouts(base, shown, stored) : stored;
      if (!unsaved) base = stored;
      // What is on its way already has it all: it needn't go twice.
      put(onItsWay && same(onItsWay, next) ? onItsWay : next);
    },
    async settled() {
      if (unsaved && !ready) return "waiting";
      if (unsaved && !(await send())) return ready ? "refused" : "waiting";
      return unsaved ? "waiting" : "saved";
    },
    stop() {
      visit += 1;
      online = false;
      ready = false;
      clearTimeout(retry);
    },
  };
}
