/**
 * S-19 Appearance in every window that uses packages/ui (the dashboard with its compact strip and the setup
 * wizard; the Studio with Animation Studio and the music library). The setting is the Core's (area
 * "appearance"); each window follows it with useAppearance at its root, which marks <html> for the design
 * system's CSS:
 *
 *   data-theme      "dark" or "light" (Match Windows is worked out here, and follows Windows as it changes)
 *   data-density    "comfortable" or "compact"
 *   data-accent     "pink", "cyan", "violet", "green" or "amber" (tokens.css)
 *   data-motion     absent: Windows decides; "reduce": On; "full": Off (base.css and every reduced-motion rule)
 *   data-chat-text  "same", "larger" or "largest" (app.css .chat-line)
 *   data-dot-names  "on" or absent (status.css .dot)
 *
 * and sets the page's text size through the bridge. The overlay page is never touched: what viewers see
 * is not part of it. The last value seen is kept in this window's storage too, so a window that opens
 * before the Core answers starts in the streamer's look rather than flashing the default one.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { APPEARANCE_DEFAULTS, readAppearance, TEXT_SIZE, type Appearance } from "@showsteward/protocol";
import type { ConnectionState, ShowStewardBridge } from "../bridge/api.js";

const STORE_KEY = "showsteward.appearance";

/** The marks on <html> for a value; `systemDark` is whether Windows is in its dark mode now. Pure. */
export function appearanceMarks(
  value: Appearance,
  systemDark: boolean,
): Record<"theme" | "density" | "accent" | "motion" | "chatText" | "dotNames", string | null> {
  return {
    theme: value.theme === "system" ? (systemDark ? "dark" : "light") : value.theme,
    density: value.density,
    accent: value.accent,
    motion: value.reduceMotion === "on" ? "reduce" : value.reduceMotion === "off" ? "full" : null,
    chatText: value.chatText,
    dotNames: value.dotNames ? "on" : null,
  };
}

const systemDark = (): boolean => typeof matchMedia !== "function" || matchMedia("(prefers-color-scheme: dark)").matches;

/** The text size this page was last set to; Chromium's own is 100. Only a change is sent, so nothing else's zoom is undone. */
let textPercent: number = TEXT_SIZE.usual;

const themeListeners = new Set<() => void>();
/** The panels' colour in this window's theme now. */
function panelColour(): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--bg-2").trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : "#1d1a22";
}
/** The panels' colour, for text whose own colour has to read on it (names in chat). It follows the theme as it changes. */
export const usePanelColour = (): string =>
  useSyncExternalStore((listener) => {
    themeListeners.add(listener);
    return () => void themeListeners.delete(listener);
  }, panelColour);

/** Marks this window's <html> for `value`, and sets its text size when that changed. */
export function applyAppearance(value: Appearance, bridge?: Pick<ShowStewardBridge, "windows"> | null): void {
  const root = document.documentElement;
  for (const [key, mark] of Object.entries(appearanceMarks(value, systemDark()))) {
    if (mark === null) delete root.dataset[key];
    else root.dataset[key] = mark;
  }
  for (const listener of [...themeListeners]) listener();
  if (bridge && value.textPercent !== textPercent) {
    textPercent = value.textPercent;
    bridge.windows.setTextSize(value.textPercent);
  }
}

function remembered(): Appearance | null {
  try {
    const text = localStorage.getItem(STORE_KEY);
    return text ? readAppearance(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

function remember(value: Appearance): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(value));
  } catch {
    // Storage is only a head start; the Core's value is applied as soon as it answers.
  }
}

/** Before the first drawing: the look this window last had, so it doesn't flash the default one. */
export function applyRememberedAppearance(bridge: Pick<ShowStewardBridge, "windows">): void {
  const value = remembered();
  if (value) applyAppearance(value, bridge);
}

/** Follows the Core's appearance in this window. Call once at the window's root. Gives back the value in use. */
export function useAppearance(bridge: ShowStewardBridge, connection: ConnectionState | null): Appearance {
  const [value, setValue] = useState<Appearance>(() => remembered() ?? APPEARANCE_DEFAULTS);
  useEffect(() => {
    const take = (raw: unknown): void => {
      const next = readAppearance(raw);
      remember(next);
      // The same value read again (a reconnect) changes nothing on the page.
      setValue((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    const stop = bridge.subscribe("settings.changed", ({ area, value: raw }) => {
      if (area === "appearance") take(raw);
    });
    if (connection === "connected")
      void bridge.request("settings.get", { area: "appearance" }).then(
        (doc) => take(doc.value),
        () => undefined,
      );
    return stop;
  }, [bridge, connection]);
  useEffect(() => {
    applyAppearance(value, bridge);
    if (value.theme !== "system" || typeof matchMedia !== "function") return;
    // Match Windows: Windows changing between light and dark changes this window too.
    const media = matchMedia("(prefers-color-scheme: dark)");
    const follow = (): void => applyAppearance(value, bridge);
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [bridge, value]);
  return value;
}
