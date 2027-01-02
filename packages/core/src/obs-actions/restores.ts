/**
 * Things to put back in OBS later: a source shown "for 60 seconds", a filter with "Turn it back
 * after". One place for both, so that:
 *
 * - only the latest timed change to a thing puts it back, to how it was before all of them;
 * - a change that is meant to stay (no time given) cancels what was waiting;
 * - with OBS closed, or changing its scene collection, when the time is up, it is put back when OBS is there again;
 * - when ShowSteward closes, everything still waiting is put back first;
 * - what couldn't be put back by then, as OBS was away, is put back after the next start (./put-back-area.ts).
 *
 * One whose time isn't up is in memory only: what is waiting when the PC loses power stays as it is.
 */
import { ObsError, type Obs, type SceneItemTarget } from "../obs/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { obsPutBackArea, type PutBackThing } from "./put-back-area.js";
import { obsRequest } from "./requests.js";

/** One thing to put back. Compared by identity: a later timed change replaces it. */
export interface Restore {
  readonly what: PutBackThing;
  /** On (true) or off, as it was before the first of the overlapping changes. */
  readonly to: boolean;
  /** When its time was up and OBS could not be reached, in milliseconds since 1970; null while it isn't. */
  dueSince: number | null;
  /** The earlier timed change it took over from, put back in place by undo(). */
  readonly before: Restore | null;
}

/** "later": OBS is closed, busy or did not answer; it is put back when OBS is there again. "replaced": a newer change decides now. */
export type RestoreEnd = "done" | "later" | "replaced";

export interface ObsRestores {
  /** What couldn't be put back before ShowSteward closed last time: put back once OBS is there. Once, when the settings are open. */
  start(): void;
  /** A timed change to `what`, which is `current` now: what to put back afterwards, or null when it is already `wanted` and nothing waits. */
  begin(what: PutBackThing, current: boolean, wanted: boolean): Restore | null;
  /** The timed change did not work: as if it had never begun. */
  undo(restore: Restore | null): void;
  /** Its time is up. Throws when OBS refuses for a reason waiting will not cure (the source is gone). */
  finish(restore: Restore): Promise<RestoreEnd>;
  /** Runs a change that is meant to stay; what was waiting for `key` is forgotten once it has worked. */
  keep<T>(key: string, change: () => Promise<T>): Promise<T>;
  /** The same for a scene item named by the streamer (or a window). */
  keepItem<T>(obs: Obs, target: SceneItemTarget, change: () => Promise<T>): Promise<T>;
  /** Puts everything waiting back now (ShowSteward is closing), for at most `limitMs`. */
  flush(limitMs?: number): Promise<void>;
}

const itemKey = (sceneUuid: string, sceneItemId: number): string => `item ${sceneUuid}#${sceneItemId}`;
export const filterKey = (source: string, filter: string): string => `filter ${source}#${filter}`;
const keyOf = (what: PutBackThing): string => (what.kind === "item" ? itemKey(what.sceneUuid, what.sceneItemId) : filterKey(what.source, what.filter));

/** One kept for longer is forgotten: it has long been changed by hand. */
const STALE_MS = 24 * 60 * 60 * 1000;

/** OBS is away for now, rather than saying no. */
const isAway = (err: unknown): boolean => err instanceof ObsError && (err.code === "not-connected" || err.code === "timeout" || err.code === "busy");

/** `kept`: where what couldn't be put back waits for the next start; without it, it is forgotten when ShowSteward closes. */
export function createObsRestores(obs: Obs | null, logger: Logger, kept: { readonly settings: Settings; readonly clock: Clock } | null = null): ObsRestores {
  const log = logger.child("obs-restores");
  const waiting = new Map<string, Restore>();
  let saving: Promise<unknown> = Promise.resolve();
  const now = (): number => kept?.clock.now().getTime() ?? 0;

  /** Keeps what is due, and as ShowSteward closes everything that waits. */
  function remember(all = false): Promise<unknown> {
    if (!kept) return saving;
    const { settings } = kept;
    const list = [...waiting.values()].filter((r) => all || r.dueSince !== null).map(({ what, to, dueSince }) => ({ what, to, at: dueSince ?? now() }));
    saving = saving
      .then(() => (list.length === 0 && settings.get(obsPutBackArea).waiting.length === 0 ? undefined : settings.set(obsPutBackArea, { waiting: list })))
      .catch((err: unknown) => log.warn("could not keep what is to be put back in OBS", { error: err }));
    return saving;
  }
  function forget(restore: Restore): void {
    const key = keyOf(restore.what);
    if (waiting.get(key) !== restore) return;
    waiting.delete(key);
    if (restore.dueSince !== null) void remember();
  }

  async function put({ what, to }: Restore): Promise<void> {
    if (!obs) return;
    if (what.kind === "item") return obs.setSourceVisible({ sceneUuid: what.sceneUuid, sceneItemId: what.sceneItemId }, to);
    await obsRequest(
      obs,
      `turn the filter "${what.filter}" on "${what.source}" back ${to ? "on" : "off"}`,
      "SetSourceFilterEnabled",
      { sourceName: what.source, filterName: what.filter, filterEnabled: to },
      `"${what.source}" has no filter called "${what.filter}".`,
    );
  }

  async function finish(restore: Restore): Promise<RestoreEnd> {
    if (waiting.get(keyOf(restore.what)) !== restore) return "replaced";
    try {
      await put(restore);
    } catch (err) {
      if (isAway(err)) {
        if (restore.dueSince === null) {
          restore.dueSince = now();
          void remember();
        }
        return "later";
      }
      forget(restore);
      throw err;
    }
    forget(restore);
    return "done";
  }

  const retry = (restore: Restore): Promise<unknown> =>
    finish(restore).catch((err: unknown) => log.warn("could not put something back in OBS", { what: keyOf(restore.what), error: err }));

  const retryDue = (): void => {
    for (const restore of [...waiting.values()]) if (restore.dueSince !== null) void retry(restore);
  };

  let connected = obs?.state().status === "connected";
  obs?.subscribe((state) => {
    const there = state.status === "connected";
    if (there === connected) return;
    connected = there;
    if (there) retryDue();
  });
  obs?.onEvent((eventType) => {
    if (eventType === "CurrentSceneCollectionChanged") retryDue();
  });

  async function keep<T>(key: string | null, change: () => Promise<T>): Promise<T> {
    const earlier = key === null ? undefined : waiting.get(key);
    const result = await change();
    if (earlier) forget(earlier);
    return result;
  }

  return {
    start() {
      if (!kept) return;
      const oldest = now() - STALE_MS;
      const { waiting: list } = kept.settings.get(obsPutBackArea);
      for (const { what, to, at } of list) if (at >= oldest) waiting.set(keyOf(what), { what, to, dueSince: at, before: null });
      if (list.length > waiting.size) void remember();
      if (connected) retryDue();
    },
    begin(what, current, wanted) {
      const earlier = waiting.get(keyOf(what));
      if (!earlier && current === wanted) return null;
      const restore: Restore = { what, to: earlier ? earlier.to : current, dueSince: null, before: earlier ?? null };
      waiting.set(keyOf(what), restore);
      return restore;
    },
    undo(restore) {
      if (!restore || waiting.get(keyOf(restore.what)) !== restore) return;
      if (restore.before) waiting.set(keyOf(restore.what), restore.before);
      else waiting.delete(keyOf(restore.what));
    },
    finish,
    keep,
    async keepItem(live, target, change) {
      let key: string | null = null;
      const sceneUuid = target.sceneUuid ?? live.state().scenes.find((s) => s.name === target.sceneName)?.uuid;
      // Looked up only when something waits in that scene.
      if (sceneUuid && [...waiting.keys()].some((k) => k.startsWith(`item ${sceneUuid}#`))) {
        const id = target.sceneItemId ?? (await live.getSceneItems({ sceneUuid })).find((i) => i.sourceName === target.sourceName)?.sceneItemId;
        if (id !== undefined) key = itemKey(sceneUuid, id);
      }
      return keep(key, change);
    },
    async flush(limitMs = 2_000) {
      if (waiting.size === 0) return;
      // Kept first, as closing may not be given the time for more. What was put back is forgotten after it.
      await remember(true);
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([Promise.all([...waiting.values()].map(retry)), new Promise<void>((resolve) => (timer = setTimeout(resolve, limitMs)))]);
      clearTimeout(timer);
      await remember(true);
    },
  };
}
