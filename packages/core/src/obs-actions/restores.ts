/**
 * Things to put back in OBS later: a source shown "for 60 seconds", a filter with "Turn it back
 * after". One place for both, so that:
 *
 * - only the latest timed change to a thing puts it back, to how it was before all of them;
 * - a change that is meant to stay (no time given) cancels what was waiting;
 * - with OBS closed, or changing its scene collection, when the time is up, it is put back when OBS is there again;
 * - when ShowSteward closes, everything still waiting is put back first.
 *
 * Kept in memory only: what is waiting when the PC loses power stays as it is.
 */
import { ObsError, type Obs, type SceneItemTarget } from "../obs/index.js";
import type { Logger } from "../ports/index.js";

/** One thing to put back. Compared by identity: a later timed change replaces it. */
export interface Restore {
  /** On (true) or off, as it was before the first of the overlapping changes. */
  readonly to: boolean;
  readonly put: (on: boolean) => Promise<unknown>;
  /** Its time is up but OBS could not be reached. */
  due: boolean;
  /** The earlier timed change it took over from, put back in place by undo(). */
  readonly before: Restore | null;
}

/** "later": OBS is closed, busy or did not answer; it is put back when OBS is there again. "replaced": a newer change decides now. */
export type RestoreEnd = "done" | "later" | "replaced";

export interface ObsRestores {
  /** A timed change to `key`, which is `current` now: what to put back afterwards, or null when it is already `wanted` and nothing waits. */
  begin(key: string, current: boolean, wanted: boolean, put: Restore["put"]): Restore | null;
  /** The timed change did not work: as if it had never begun. */
  undo(key: string, restore: Restore | null): void;
  /** Its time is up. Throws when OBS refuses for a reason waiting will not cure (the source is gone). */
  finish(key: string, restore: Restore): Promise<RestoreEnd>;
  /** Runs a change that is meant to stay; what was waiting for `key` is forgotten once it has worked. */
  keep<T>(key: string, change: () => Promise<T>): Promise<T>;
  /** The same for a scene item named by the streamer (or a window). */
  keepItem<T>(obs: Obs, target: SceneItemTarget, change: () => Promise<T>): Promise<T>;
  /** Puts everything waiting back now (ShowSteward is closing), for at most `limitMs`. */
  flush(limitMs?: number): Promise<void>;
}

export const itemKey = (sceneUuid: string, sceneItemId: number): string => `item ${sceneUuid}#${sceneItemId}`;
export const filterKey = (source: string, filter: string): string => `filter ${source}#${filter}`;

/** OBS is away for now, rather than saying no. */
const isAway = (err: unknown): boolean => err instanceof ObsError && (err.code === "not-connected" || err.code === "timeout" || err.code === "busy");

export function createObsRestores(obs: Pick<Obs, "state" | "subscribe" | "onEvent"> | null, logger: Logger): ObsRestores {
  const log = logger.child("obs-restores");
  const waiting = new Map<string, Restore>();

  async function finish(key: string, restore: Restore): Promise<RestoreEnd> {
    if (waiting.get(key) !== restore) return "replaced";
    try {
      await restore.put(restore.to);
    } catch (err) {
      if (isAway(err)) {
        restore.due = true;
        return "later";
      }
      if (waiting.get(key) === restore) waiting.delete(key);
      throw err;
    }
    if (waiting.get(key) === restore) waiting.delete(key);
    return "done";
  }

  const retry = (key: string, restore: Restore): Promise<unknown> =>
    finish(key, restore).catch((err: unknown) => log.warn("could not put something back in OBS", { what: key, error: err }));

  const retryDue = (): void => {
    for (const [key, restore] of [...waiting]) if (restore.due) void retry(key, restore);
  };

  let connected = obs?.state().status === "connected";
  obs?.subscribe((state) => {
    const now = state.status === "connected";
    if (now === connected) return;
    connected = now;
    if (now) retryDue();
  });
  obs?.onEvent((eventType) => {
    if (eventType === "CurrentSceneCollectionChanged") retryDue();
  });

  async function keep<T>(key: string | null, change: () => Promise<T>): Promise<T> {
    const earlier = key === null ? undefined : waiting.get(key);
    const result = await change();
    if (key !== null && earlier && waiting.get(key) === earlier) waiting.delete(key);
    return result;
  }

  return {
    begin(key, current, wanted, put) {
      const earlier = waiting.get(key);
      if (!earlier && current === wanted) return null;
      const restore: Restore = { to: earlier ? earlier.to : current, put, due: false, before: earlier ?? null };
      waiting.set(key, restore);
      return restore;
    },
    undo(key, restore) {
      if (!restore || waiting.get(key) !== restore) return;
      if (restore.before) waiting.set(key, restore.before);
      else waiting.delete(key);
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
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.all([...waiting].map(([key, restore]) => retry(key, restore))),
        new Promise<void>((resolve) => (timer = setTimeout(resolve, limitMs))),
      ]);
      clearTimeout(timer);
      waiting.clear();
    },
  };
}
