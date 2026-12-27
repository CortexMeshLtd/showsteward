/**
 * S-02's Language: each window follows the Core's setting (area "app", `language`) with
 * useLanguageSetting at its root. It sets the language dates and times are written in (language.ts)
 * and the shared parts' spelling (packages/ui's spelling.ts); the root draws again when it changes, so
 * every word and date on screen follows at once. The last value seen is kept in this window's storage
 * too, so a window that opens before the Core answers starts in the streamer's English rather than
 * changing a moment later.
 */
import { useEffect, useState } from "react";
import { DEFAULT_APP_LANGUAGE, isAppLanguage, type AppLanguage } from "@showsteward/protocol";
import { setSpelling } from "@showsteward/ui";
import type { ConnectionState, ShowStewardBridge } from "../bridge/api.js";
import { language, setDateLanguage } from "./language.js";

const STORE_KEY = "showsteward.language";

/** Sets this window's language everywhere it is read. */
export function applyLanguage(next: AppLanguage): void {
  setDateLanguage(next);
  setSpelling(next);
}

function remembered(): AppLanguage | null {
  try {
    const value = localStorage.getItem(STORE_KEY);
    return isAppLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

function remember(value: AppLanguage): void {
  try {
    localStorage.setItem(STORE_KEY, value);
  } catch {
    // Storage is only a head start; the Core's value is applied as soon as it answers.
  }
}

/**
 * Follows the Core's language in this window. Call once at the window's root, before anything that
 * writes words: the root renders again when it changes. Gives back the language in use.
 */
export function useLanguageSetting(bridge: ShowStewardBridge, connection: ConnectionState | null): AppLanguage {
  const [current, setCurrent] = useState<AppLanguage>(() => {
    const start = remembered() ?? DEFAULT_APP_LANGUAGE;
    applyLanguage(start);
    return start;
  });
  useEffect(() => {
    const take = (value: unknown): void => {
      const next = (value as { language?: unknown } | null)?.language;
      // A Core from before the choice sends none: that is English (United Kingdom), as a new copy is.
      const chosen = next === undefined ? DEFAULT_APP_LANGUAGE : next;
      if (!isAppLanguage(chosen)) return;
      remember(chosen);
      if (chosen === language()) return;
      applyLanguage(chosen);
      setCurrent(chosen);
    };
    const stop = bridge.subscribe("settings.changed", ({ area, value }) => {
      if (area === "app") take(value);
    });
    if (connection === "connected")
      void bridge.request("settings.get", { area: "app" }).then(
        (doc) => take(doc.value),
        () => undefined,
      );
    return stop;
  }, [bridge, connection]);
  return current;
}
