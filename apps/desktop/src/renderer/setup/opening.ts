/**
 * Which page the dashboard window opens on. One opened with no page of its own opens on setup while that
 * is new or under way. It waits a moment for the Core to say, so the dashboard is not drawn first and
 * then taken away; if the Core is slow the dashboard shows, and a late answer still moves the window
 * only while nobody has touched it. Nobody is ever moved out of a dashboard they are using.
 */
import { useEffect, useState } from "react";
import type { SetupState } from "@showsteward/protocol";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";

/** How long the window waits for the Core before it shows the dashboard. */
export const HOLD_MS = 1_500;

export interface OpeningFacts {
  /** The window's page as it is now ("" when it was opened with none). */
  hash: string;
  setup: SetupState | null;
  /** null until the window process has said. */
  compact: boolean | null;
  /** X-06: whether the Core has said how it started, and whether something is left to choose. */
  startup: { known: boolean; asks: boolean };
}

/** "setup": go there. "dashboard": nothing more to wait for. "wait": not known yet. */
export function openingOf({ hash, setup, compact, startup }: OpeningFacts): "setup" | "dashboard" | "wait" {
  if (hash !== "" || compact === true) return "dashboard";
  if (setup && setup.status !== "new" && setup.status !== "open") return "dashboard";
  // What happened at start-up is settled first.
  if (!setup || compact === null || !startup.known || startup.asks) return "wait";
  return "setup";
}

/** Moves the window to setup when it should open there. True while the window is still waiting to hear. */
export function useOpening(
  bridge: ShowStewardBridge,
  hash: string,
  setup: SetupState | null,
  connection: ConnectionState | null,
  startup: OpeningFacts["startup"],
): boolean {
  const [phase, setPhase] = useState<"hold" | "late" | "over">(() => (location.hash === "" ? "hold" : "over"));
  const [compact, setCompact] = useState<boolean | null>(null);
  const over = phase === "over";
  useEffect(() => {
    if (over) return;
    let current = true;
    void bridge.windows.compact().then(
      (on) => current && setCompact(on),
      () => current && setCompact(false),
    );
    return () => {
      current = false;
    };
  }, [bridge, over]);

  const to = over ? "dashboard" : openingOf({ hash, setup, compact, startup });
  useEffect(() => {
    if (over || to === "wait") return;
    if (to === "setup") location.replace("#setup");
    setPhase("over");
  }, [over, to]);

  const away = connection === "closed" || connection === "incompatible";
  useEffect(() => {
    if (phase !== "hold") return;
    if (away) return setPhase("late");
    const timer = setTimeout(() => setPhase("late"), HOLD_MS);
    return () => clearTimeout(timer);
  }, [phase, away]);

  // The dashboard is showing: whoever touches it keeps it. X-06's own buttons are not the dashboard.
  const asks = startup.asks;
  useEffect(() => {
    if (phase !== "late" || asks) return;
    const touched = (): void => setPhase("over");
    window.addEventListener("pointerdown", touched, true);
    window.addEventListener("keydown", touched, true);
    return () => {
      window.removeEventListener("pointerdown", touched, true);
      window.removeEventListener("keydown", touched, true);
    };
  }, [phase, asks]);

  return phase === "hold" || (!over && to === "setup");
}
