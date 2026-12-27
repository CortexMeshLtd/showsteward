/**
 * Which pages are in the Studio's menu (decision 85), and which are in use. A page whose first thing is set up, connected
 * or brought across goes into the menu by itself; one taken out while it is in use stays out.
 */
import { FEATURES, FEATURES_TO_START, type AppMethodHandlers, type FeatureId, type FeaturesState } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { featuresArea } from "./area.js";

/** What says a feature is in use: the settings areas to look at again when they change, and the answer now. */
export interface FeatureUse {
  areas: readonly string[];
  used: () => boolean;
}

export interface FeaturesDeps {
  settings: Pick<Settings, "get" | "update" | "subscribe" | "onReplaced">;
  uses: Readonly<Record<FeatureId, FeatureUse>>;
  logger: Logger;
}

export interface Features {
  /** `isNew`: nobody has used this copy yet, so its menu starts short. */
  start(isNew: boolean): Promise<void>;
  stop(): void;
  state(): FeaturesState;
  subscribe(listener: (state: FeaturesState) => void): () => void;
  readonly handlers: Pick<AppMethodHandlers, "features.get" | "features.set">;
}

export function createFeatures({ settings, uses, logger }: FeaturesDeps): Features {
  const log = logger.child("features");
  const listeners = new Set<(state: FeaturesState) => void>();
  const cleanups: (() => void)[] = [];
  let used: ReadonlySet<FeatureId> = new Set();

  const isUsed = (id: FeatureId): boolean => {
    try {
      return uses[id].used();
    } catch (err) {
      log.warn("could not tell whether a page is in use", { feature: id, error: err });
      return used.has(id);
    }
  };
  const state = (): FeaturesState => ({
    shown: settings.get(featuresArea).shown ?? [...FEATURES],
    inUse: FEATURES.filter((id) => used.has(id)),
  });
  const tell = (): void => {
    for (const listener of [...listeners]) listener(state());
  };
  /** Into the menu, and out of it. A copy whose menu was never chosen has everything, and taking a page out is choosing. */
  const change = (show: readonly FeatureId[], hide: readonly FeatureId[]): Promise<void> =>
    settings.update(featuresArea, ({ shown }) => ({
      shown: FEATURES.filter((id) => show.includes(id) || (!hide.includes(id) && (shown === null || shown.includes(id)))),
    }));
  const reveal = (ids: readonly FeatureId[]): void => {
    const { shown } = settings.get(featuresArea);
    if (shown === null || ids.every((id) => shown.includes(id))) return;
    void change(ids, []).catch((err: unknown) => log.warn("a page did not go into the menu", { features: ids, error: err }));
  };
  /** Looks at these again; those that have come into use go into the menu. */
  const look = (ids: readonly FeatureId[]): void => {
    const next = new Set(used);
    for (const id of ids)
      if (isUsed(id)) next.add(id);
      else next.delete(id);
    const fresh = [...next].filter((id) => !used.has(id));
    if (fresh.length === 0 && next.size === used.size) return;
    used = next;
    reveal(fresh);
    tell();
  };

  return {
    async start(isNew) {
      if (isNew && settings.get(featuresArea).shown === null) await settings.update(featuresArea, () => ({ shown: [...FEATURES_TO_START] }));
      used = new Set(FEATURES.filter(isUsed));
      const byArea = new Map<string, FeatureId[]>();
      for (const id of FEATURES) for (const area of uses[id].areas) byArea.set(area, [...(byArea.get(area) ?? []), id]);
      for (const [area, ids] of byArea) cleanups.push(settings.subscribe(area, () => look(ids)));
      cleanups.push(
        settings.subscribe(featuresArea, tell),
        // A set-up file can bring a menu with it: what this copy uses is in it all the same.
        settings.onReplaced((areas) => {
          if (areas.includes(featuresArea.name)) reveal([...used]);
        }),
      );
      tell();
    },
    stop() {
      for (const undo of cleanups.splice(0)) undo();
    },
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    handlers: {
      "features.get": () => state(),
      "features.set": async ({ show, hide }) => {
        await change(show, hide);
        return state();
      },
    },
  };
}
