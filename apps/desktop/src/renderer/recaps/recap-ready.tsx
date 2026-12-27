/**
 * "Your recap is ready" in the dashboard (S-45): once for each end of a stream (a stream back on air that ends again
 * is said again). Open it shows the recap in the Studio, which lets it go. Gone after its time, the recap is still
 * ready: Studio Home (S-01) keeps its "Your recap is ready" card until it is opened or dismissed. Each end is said
 * once, here and after a restart (the window remembers which it has said). The Core sends the same as a Windows message.
 */
import { useEffect } from "react";
import { useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { readyKey, readyLine, recapRoute } from "./recaps-format.js";

/** Long enough to be seen after ending a stream; the recap stays in the Studio either way. */
const READY_MS = 30_000;
/** The ends already said, newest last; a few is plenty. */
const TOLD_KEY = "showsteward.recapsTold";
const TOLD_KEPT = 20;

function told(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(TOLD_KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function remember(key: string): void {
  try {
    localStorage.setItem(TOLD_KEY, JSON.stringify([...told().filter((k) => k !== key), key].slice(-TOLD_KEPT)));
  } catch {
    // Not kept: it may be said again after a restart, which does no harm.
  }
}

export function RecapReady(): null {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("recaps.state");
  const ready = state?.ready ?? null;

  useEffect(() => {
    if (!ready || told().includes(readyKey(ready))) return;
    remember(readyKey(ready));
    toaster.show({
      kind: "info",
      icon: "history",
      title: "Your recap is ready",
      text: readyLine(ready),
      lifetimeMs: READY_MS,
      action: {
        label: "Open it",
        run: () => void bridge.windows.open("studio", recapRoute(ready.id)),
      },
    });
  }, [bridge, toaster, ready]);
  return null;
}
