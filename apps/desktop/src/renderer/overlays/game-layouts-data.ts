/** The groups of layouts and the games (decision 77), for Overlay layouts, Game layouts and the Dashboard's drop-down. */
import { useCallback, useEffect, useState } from "react";
import type { GameLayoutsState } from "@showsteward/protocol";
import { useBridge } from "../bridge.js";

export interface GameLayoutsData {
  /** Null until the Core has said it. */
  state: GameLayoutsState | null;
  /** Waits for a change made here and shows its answer, which is never older than what the topic said before it. */
  settle: <T extends { state: GameLayoutsState }>(asked: Promise<T>) => Promise<T>;
}

/** Followed through the topic, which says how things are as soon as it is subscribed to. */
export function useGameLayouts(): GameLayoutsData {
  const bridge = useBridge();
  const [state, setState] = useState<GameLayoutsState | null>(null);
  useEffect(() => bridge.subscribe("gameLayouts.state", setState), [bridge]);
  const settle = useCallback<GameLayoutsData["settle"]>(async (asked) => {
    const result = await asked;
    setState(result.state);
    return result;
  }, []);
  return { state, settle };
}
