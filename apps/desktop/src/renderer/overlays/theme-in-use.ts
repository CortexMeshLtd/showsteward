/**
 * The theme on stream, for the small pictures of alerts all over the window (alerts/alert-art.tsx): asked for once for all of
 * them, and followed while any is there.
 */
import { useSyncExternalStore } from "react";
import { resolveOverlayTheme, type PlayerTheme } from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";

type Asks = Pick<ShowStewardBridge, "request" | "subscribe" | "onConnectionChange">;
interface ThemeInUse {
  readonly subscribe: (listener: () => void) => () => void;
  /** Null until it is known. */
  readonly now: () => PlayerTheme | null;
}

/** Exported for its tests. */
export function createThemeInUse(bridge: Asks): ThemeInUse {
  const listeners = new Set<() => void>();
  let theme: PlayerTheme | null = null;
  let asked = 0;
  let stops: (() => void)[] = [];

  const read = async (): Promise<void> => {
    const mine = ++asked;
    try {
      const [settings, { themes }] = await Promise.all([bridge.request("overlayTheme.get", {}), bridge.request("overlayThemes.list", {})]);
      if (mine !== asked) return;
      const next = resolveOverlayTheme(settings, themes);
      if (JSON.stringify(next) === JSON.stringify(theme)) return;
      theme = next;
      listeners.forEach((listener) => listener());
    } catch {
      // The Core is away: the pictures stay as they are, and it is asked again when it is back.
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        stops = [
          bridge.subscribe("settings.changed", ({ area }) => {
            if (area === "overlay-theme" || area === "overlay-own-themes") void read();
          }),
          bridge.onConnectionChange((state) => {
            if (state === "connected") void read();
          }),
        ];
        void read();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        stops.forEach((stop) => stop());
        asked++;
      };
    },
    now: () => theme,
  };
}

const known = new WeakMap<Asks, ThemeInUse>();
export function useThemeInUse(): PlayerTheme | null {
  const bridge = useBridge();
  let it = known.get(bridge);
  if (!it) known.set(bridge, (it = createThemeInUse(bridge)));
  return useSyncExternalStore(it.subscribe, it.now);
}
