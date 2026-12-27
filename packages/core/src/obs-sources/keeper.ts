/**
 * Looks after ShowSteward's overlay source between visits to S-05 (X-05 and X-13). Each time OBS
 * connects, and when OBS says a scene or source changed, it reads OBS once (ObsSources.plan) and:
 *
 * - remembers the scenes that show the source (whoever put it there), so that when it later goes
 *   missing from one of them the streamer can be told which, and "Put it back" adds it again (X-05);
 * - when the source still shows ShowSteward's overlay page but at an old port (the overlay server
 *   moved because another program had taken its address), points it at the new address by itself
 *   and says so (X-13). Nothing else is changed without the streamer asking: a size that drifted is
 *   left for S-05's Repair, and a source in a scene is never added or removed here.
 *
 * The result is published (the `obs.sources` topic). Reads are put off a moment so a burst of OBS
 * events costs one read.
 *
 * obs-websocket v5 events used (protocol.md): SceneItemCreated, SceneItemRemoved and
 * SceneItemEnableStateChanged (SceneItems category), InputCreated, InputRemoved and InputNameChanged (Inputs), SceneNameChanged,
 * SceneCreated and SceneRemoved (Scenes), CurrentSceneCollectionChanged (Config). All are in the default subscription.
 */
import { PAGE_KEY_PARAM, withoutPageKey, type ObsSourceCheck } from "@showsteward/protocol";
import type { Obs } from "../obs/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { SceneMemory } from "./area.js";
import type { ObsSources, ObsSourcesPlan } from "./sources.js";

const RECHECK_ON: ReadonlySet<string> = new Set([
  "CurrentSceneCollectionChanged",
  "SceneCreated",
  "SceneRemoved",
  "SceneNameChanged",
  "SceneItemCreated",
  "SceneItemRemoved",
  "SceneItemEnableStateChanged",
  "InputCreated",
  "InputRemoved",
  "InputNameChanged",
]);

export interface SourceKeeperDeps {
  obs: Pick<Obs, "state" | "subscribe" | "onEvent">;
  sources: Pick<ObsSources, "plan" | "ensure">;
  scenes: SceneMemory;
  clock: Clock;
  logger: Logger;
  /** Called with every new check. */
  publish: (check: ObsSourceCheck) => void;
  schedule?: Schedule;
  /** What the log calls the source. Default "overlay". */
  noun?: string;
  /** How long a burst of events is waited out. Default 400 ms. */
  settleMs?: number;
  /** The views' sources (S-O05, views.ts): X-13's address repair for them too, on each check. */
  views?: { repairMoved(): Promise<unknown> };
}

export interface SourceKeeper {
  start(): void;
  stop(): void;
  /** The last check. */
  state(): ObsSourceCheck;
  /** Reads OBS now and returns the new check (S-05 "Check again"). */
  checkNow(): Promise<ObsSourceCheck>;
  /** Reads OBS again soon (after the overlay server starts, or after ShowSteward changed OBS). */
  recheck(): void;
  /** Forgets the remembered scenes (after "Remove from OBS"), then checks again. */
  forget(): void;
}

/**
 * True when `seen` shows ShowSteward's own page (same host and path as `current`) by an address from before: at another port, or without
 * the page key it has now (one from before there was a key, or typed by hand). X-13 puts both right by itself.
 */
export function oldAddress(seen: string, current: string): boolean {
  try {
    const a = new URL(seen);
    const b = new URL(current);
    if (a.protocol !== "http:" || a.hostname !== b.hostname || a.pathname !== b.pathname) return false;
    return a.port !== b.port || a.searchParams.get(PAGE_KEY_PARAM) !== b.searchParams.get(PAGE_KEY_PARAM);
  } catch {
    return false;
  }
}

export function createSourceKeeper(deps: SourceKeeperDeps): SourceKeeper {
  const log = deps.logger.child("obs-sources");
  const schedule = deps.schedule ?? systemSchedule;
  const settleMs = deps.settleMs ?? 400;
  const noun = deps.noun ?? "overlay";
  const now = (): number => deps.clock.now().getTime();
  let running = false;
  let generation = 0;
  let cancelTimer: (() => void) | null = null;
  let wasConnected = false;
  const off: (() => void)[] = [];
  let repaired: ObsSourceCheck["repaired"] = null;
  let current: ObsSourceCheck = { checkedAt: null, connected: false, overlay: null, inScenes: [], hidden: [], missing: [], repaired: null, error: null };

  const connected = (): boolean => deps.obs.state().status === "connected";

  function set(next: ObsSourceCheck): void {
    const changed = JSON.stringify({ ...next, checkedAt: 0 }) !== JSON.stringify({ ...current, checkedAt: 0 });
    current = next;
    if (changed) deps.publish(next);
  }

  function disconnected(): ObsSourceCheck {
    return { checkedAt: now(), connected: false, overlay: null, inScenes: [], hidden: [], missing: [], repaired, error: null };
  }

  /** X-13: the source shows the overlay page by an old address. Repair only the address case; anything else waits for the streamer. */
  async function repairMoved(plan: ObsSourcesPlan): Promise<boolean> {
    const seen = plan.source?.seen?.url;
    const url = plan.overlayUrl;
    if (plan.source?.status !== "needs-repair" || !seen || !url || !oldAddress(seen, url)) return false;
    const result = await deps.sources.ensure({ scenes: [], addressOnly: true });
    if (result.source?.outcome !== "repaired") {
      log.warn(`could not point the ${noun} source at its new address`, { message: result.error ?? result.source?.message ?? null });
      return false;
    }
    // Both hold a key: neither the log nor the windows get it. And only a move is news to the streamer.
    const [from, to] = [withoutPageKey(seen), withoutPageKey(url)];
    if (from !== to) repaired = { at: now(), fromUrl: from, toUrl: to };
    log.info(`pointed the OBS ${noun} source at its new address`, { from, to });
    return true;
  }

  async function read(recent: boolean): Promise<ObsSourceCheck> {
    if (!connected()) return disconnected();
    let plan = await deps.sources.plan({ recent });
    if (plan.ok && (await repairMoved(plan))) plan = await deps.sources.plan();
    // A plan that saw every overlay source, and none with an old address, has nothing to repair: OBS is not read again.
    if (plan.ok && plan.moved !== false) await deps.views?.repairMoved();
    if (!plan.ok || !plan.source) {
      return { checkedAt: now(), connected: connected(), overlay: null, inScenes: [], hidden: [], missing: [], repaired, error: plan.error };
    }
    const named = ({ sceneName, sceneUuid }: { sceneName: string; sceneUuid: string }) => ({ sceneName, sceneUuid });
    const inScenes = plan.scenes.filter((s) => s.contains).map(named);
    const shown = new Set(inScenes.map((s) => s.sceneUuid));
    const known = deps.scenes.get();
    const remembered = new Set(known);
    const here = new Set(plan.scenes.map((s) => s.sceneUuid));
    // Scenes that are still in OBS and were remembered, but no longer show the source.
    const missing = plan.scenes.filter((s) => remembered.has(s.sceneUuid) && !shown.has(s.sceneUuid)).map(named);
    // Remembered from now on: the scenes that show it, those it went missing from, and those OBS does
    // not have now, which belong to the streamer's other scene collections (the oldest drop off the end).
    deps.scenes.set([...[...inScenes, ...missing].map((s) => s.sceneUuid), ...known.filter((uuid) => !here.has(uuid))]);
    return {
      checkedAt: now(),
      connected: true,
      overlay: { status: plan.source.status, name: plan.source.name, changes: plan.source.changes, message: plan.source.message },
      inScenes,
      hidden: plan.scenes.filter((s) => s.contains && s.hidden).map(named),
      missing,
      repaired,
      error: null,
    };
  }

  /** `recent`: the overlay's other checks may have read OBS after the same event; asked for by a person, it is always read. */
  async function run(recent = false): Promise<ObsSourceCheck> {
    const mine = ++generation;
    let next: ObsSourceCheck;
    try {
      next = await read(recent);
    } catch (err) {
      log.warn("could not check ShowSteward's source in OBS", { error: err });
      next = { ...disconnected(), connected: connected(), error: "ShowSteward could not check its source in OBS. The details are in ShowSteward's log." };
    }
    if (mine === generation) set(next);
    return next;
  }

  function later(ms: number): void {
    if (!running) return;
    cancelTimer?.();
    cancelTimer = schedule(() => {
      cancelTimer = null;
      if (running) void run(true);
    }, ms);
  }

  return {
    start() {
      if (running) return;
      running = true;
      wasConnected = connected();
      off.push(
        deps.obs.onEvent((eventType) => {
          if (!RECHECK_ON.has(eventType)) return;
          // Rules may show and hide sources all the time, and a check reads every scene: those wait longer, and never put off one already due.
          if (eventType !== "SceneItemEnableStateChanged") later(settleMs);
          else if (!cancelTimer) later(settleMs * 5);
        }),
        deps.obs.subscribe(() => {
          const is = connected();
          if (is === wasConnected) return;
          wasConnected = is;
          if (is) later(settleMs);
          else {
            generation++;
            cancelTimer?.();
            cancelTimer = null;
            set(disconnected());
          }
        }),
      );
      if (wasConnected) later(0);
    },
    stop() {
      running = false;
      generation++;
      cancelTimer?.();
      cancelTimer = null;
      for (const stop of off.splice(0)) stop();
    },
    state: () => current,
    checkNow: () => run(),
    recheck() {
      if (connected()) later(settleMs);
    },
    forget() {
      // This scene collection's only: the overlay is still in the others.
      const here = new Set([...current.inScenes, ...current.missing].map((s) => s.sceneUuid));
      deps.scenes.set(deps.scenes.get().filter((uuid) => !here.has(uuid)));
      if (connected()) later(settleMs);
    },
  };
}
