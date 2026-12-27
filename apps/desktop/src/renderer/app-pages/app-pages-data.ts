/** Small hooks the App pages share: a value loaded through the bridge, kept fresh, and a copy helper. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectionState } from "../../bridge/api.js";

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : "ShowSteward could not do that.");

export type Loaded<T> = { kind: "loading" } | { kind: "ready"; value: T } | { kind: "failed"; reason: string };

/**
 * Loads `load()` when the page opens and when the Core connects again; `reload()` asks again.
 * Without the Core (`needsCore` and not connected) it waits.
 */
export function useLoaded<T>(load: () => Promise<T>, connection: ConnectionState | null, needsCore = true): [Loaded<T>, () => Promise<void>] {
  const [state, setState] = useState<Loaded<T>>({ kind: "loading" });
  const latest = useRef(load);
  latest.current = load;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const reload = useCallback(async () => {
    try {
      const value = await latest.current();
      if (alive.current) setState({ kind: "ready", value });
    } catch (err) {
      if (alive.current) setState({ kind: "failed", reason: errorText(err) });
    }
  }, []);
  const ready = !needsCore || connection === "connected";
  useEffect(() => {
    if (ready) void reload();
  }, [ready, reload]);
  return [state, reload];
}

/** Copies text from a click. The window may not use the async clipboard (window/policy.ts), so this falls back to a selection copy. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // While a dialog is open, nothing outside it can be selected.
    (focused?.closest("dialog") ?? document.body).append(area);
    area.select();
    let copied: boolean;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    area.remove();
    focused?.focus();
    return copied;
  }
}
