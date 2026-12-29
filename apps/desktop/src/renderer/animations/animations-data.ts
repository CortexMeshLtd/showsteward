/**
 * The animations and the themes they are kept with, as the Core has them: asked for once for the whole window however many
 * pages and dialogs show them, and followed while any does. A load that is asked for while one is on its way is one more after it.
 */
import { useSyncExternalStore } from "react";
import {
  BASE_FOLDER,
  isBuiltInOverlayTheme,
  resolveOverlayTheme,
  type AnimationEntry,
  type OverlayThemeSettings,
  type OwnTheme,
  type PlayerTheme,
} from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";

type Asks = Pick<ShowStewardBridge, "request" | "subscribe" | "onConnectionChange">;

export interface Animations {
  /** Null until they are known. */
  readonly entries: readonly AnimationEntry[] | null;
  readonly settings: OverlayThemeSettings | null;
  readonly own: readonly OwnTheme[];
  /** Why they couldn't be read, while there are none to show. */
  readonly problem: string | null;
}
const NOTHING: Animations = { entries: null, settings: null, own: [], problem: null };

export interface AnimationsStore {
  readonly subscribe: (listener: () => void) => () => void;
  readonly now: () => Animations;
  /** Reads them again. Done when they are as they are now. */
  readonly load: () => Promise<void>;
}

/** What a rule, a theme or an animation change can change here: what uses each, and where it is kept. */
const AREAS: ReadonlySet<string> = new Set(["rules", "commands", "overlay-theme", "overlay-own-themes"]);

/** Exported for its tests. */
export function createAnimationsStore(bridge: Asks): AnimationsStore {
  const listeners = new Set<() => void>();
  let now = NOTHING;
  let loading: Promise<void> | null = null;
  let again = false;
  let stops: (() => void)[] = [];

  const say = (next: Animations): void => {
    now = next;
    listeners.forEach((listener) => listener());
  };
  const load = (): Promise<void> => {
    if (loading) {
      again = true;
      return loading;
    }
    loading = (async () => {
      do {
        again = false;
        try {
          const [{ animations }, settings, { themes }] = await Promise.all([
            bridge.request("animations.list", {}),
            bridge.request("overlayTheme.get", {}),
            bridge.request("overlayThemes.list", {}),
          ]);
          say({ entries: animations, settings, own: themes, problem: null });
        } catch (err) {
          // The Core is away: what is on the screen stays, and it is asked again when it is back.
          if (!now.entries) say({ ...now, problem: failureText(err, "change") });
        }
      } while (again);
    })().finally(() => (loading = null));
    return loading;
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        stops = [
          bridge.subscribe("animations.changed", () => void load()),
          bridge.subscribe("themeAlerts.changed", () => void load()),
          bridge.subscribe("settings.changed", ({ area }) => {
            if (AREAS.has(area)) void load();
          }),
          bridge.onConnectionChange((state) => {
            if (state === "connected") void load();
          }),
        ];
        void load();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) stops.forEach((stop) => stop());
      };
    },
    now: () => now,
    load,
  };
}

const stores = new WeakMap<Asks, AnimationsStore>();
export function useAnimations(): Animations & Pick<AnimationsStore, "load"> {
  const bridge = useBridge();
  let store = stores.get(bridge);
  if (!store) stores.set(bridge, (store = createAnimationsStore(bridge)));
  const now = useSyncExternalStore(store.subscribe, store.now);
  return { ...now, load: store.load };
}

/** The theme a folder's animations are drawn in: Base's in the one on stream. Null until it is known. */
export function folderTheme(folder: string, { settings, own }: Pick<Animations, "settings" | "own">): PlayerTheme | null {
  if (!settings) return null;
  const theme = folder !== BASE_FOLDER && (isBuiltInOverlayTheme(folder) || own.some((t) => t.id === folder)) ? folder : settings.theme;
  return resolveOverlayTheme({ ...settings, theme }, own);
}
