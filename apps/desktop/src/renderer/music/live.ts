/**
 * The music topics for the set-up screens and the dashboard (and the donation services', which work the
 * same way: donations/use-donations.ts): what the Core last said, whether that
 * can be relied on now, and why it could not be read. `useTopic` (bridge.tsx) is enough for a screen that
 * doesn't say why: this one also asks, so it can say what went wrong and be asked to try again.
 *
 * A method that answers with the new state, or a read after a change, is put in with `put`: it shows
 * until the topic next says something.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppContract, TopicPayload } from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { musicFailure } from "./failure.js";
import { MUSIC_GETTERS } from "./getters.js";

export type MusicTopic = keyof typeof MUSIC_GETTERS;
export type MusicPayload<T extends MusicTopic> = TopicPayload<AppContract, T>;

export interface Live<T> {
  /** What was last heard; null before anything was. It may be old while `connected` is false. */
  value: T | null;
  connected: boolean;
  /** Why nothing could be read, in plain words; null when all is well. */
  problem: string | null;
  put: (value: T) => void;
  /** Asks the Core again. Resolves when it has answered, or could not. */
  refresh: () => Promise<void>;
}

export function useMusicLive<T extends MusicTopic>(topic: T, connection: ConnectionState | null): Live<MusicPayload<T>> {
  const bridge = useBridge();
  const connected = connection === "connected";
  const [value, setValue] = useState<MusicPayload<T> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Counts what has been heard, so an answer that was on its way before something newer is dropped.
  const heard = useRef(0);

  const put = useCallback((next: MusicPayload<T>): void => {
    heard.current += 1;
    setValue(next);
    setProblem(null);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const at = heard.current;
    // Every getter here takes no params.
    const get = bridge.request.bind(bridge) as (method: string, params: Record<string, never>) => Promise<unknown>;
    try {
      const current = (await get(MUSIC_GETTERS[topic], {})) as MusicPayload<T>;
      if (heard.current === at) put(current);
    } catch (err) {
      if (heard.current === at) setProblem(musicFailure(err, "Nothing could be read"));
    }
  }, [bridge, topic, put]);

  useEffect(() => bridge.subscribe(topic, (next) => put(next)), [bridge, topic, put]);
  useEffect(() => {
    if (connected) void refresh();
  }, [connected, refresh]);
  // Nothing is said about a screen that has gone.
  useEffect(
    () => () => {
      heard.current += 1;
    },
    [],
  );

  return { value, connected, problem, put, refresh };
}
