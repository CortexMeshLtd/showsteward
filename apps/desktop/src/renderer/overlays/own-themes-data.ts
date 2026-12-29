/**
 * The overlay theme settings and the streamer's own themes as the Core has them, followed through
 * `settings.changed` so a change made elsewhere (the other window, a restore, a profile import)
 * shows at once. Used by S-O01, the pages inside a theme (S-O06, S-O07) and S-O03's preview.
 */
import { useCallback, useEffect, useState } from "react";
import { overlayThemeSettingsSchema, ownThemesSettingsSchema, type OverlayThemeSettings, type OwnTheme } from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";

export interface ThemeData {
  settings: OverlayThemeSettings | null;
  /** Their own themes, as saved (null until read). */
  own: readonly OwnTheme[] | null;
  /** Why it could not be read, in plain words. */
  problem: string | null;
  setSettings: (settings: OverlayThemeSettings) => void;
  setOwn: (own: readonly OwnTheme[]) => void;
  reload: () => Promise<void>;
}

export function useThemeData(connection: ConnectionState | null): ThemeData {
  const bridge = useBridge();
  const [settings, setSettings] = useState<OverlayThemeSettings | null>(null);
  const [own, setOwn] = useState<readonly OwnTheme[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    try {
      const [theme, mine] = await Promise.all([bridge.request("overlayTheme.get", {}), bridge.request("overlayThemes.list", {})]);
      setSettings(theme);
      setOwn(mine.themes);
      setProblem(null);
    } catch (err) {
      setProblem(failureText(err, "change"));
    }
  }, [bridge]);

  useEffect(() => {
    if (connection === "connected") void reload();
  }, [connection, reload]);

  useEffect(
    () =>
      bridge.subscribe("settings.changed", ({ area, value }) => {
        if (area === "overlay-theme") {
          const parsed = overlayThemeSettingsSchema.safeParse(value);
          if (parsed.success) setSettings(parsed.data);
        } else if (area === "overlay-own-themes") {
          const parsed = ownThemesSettingsSchema.safeParse(value);
          if (parsed.success) setOwn(parsed.data.themes);
        }
      }),
    [bridge],
  );

  return { settings, own, problem, setSettings, setOwn, reload };
}

/** UX-138: the "Saved" toasts of a theme's HTML, put away when S-O10 opens, so an export is confirmed once. */
const savedToasts = new Set<number>();
export const keepSavedToast = (id: number): void => {
  savedToasts.add(id);
};
/** The toasts kept, once: none when there are none. */
export const takeSavedToasts = (): number[] => {
  const ids = [...savedToasts];
  savedToasts.clear();
  return ids;
};
