/**
 * Twitch's chatters (Get Chatters, a few minutes behind): the Chat panel's Chatters count and list
 * (D-10) and the top bar's "in chat" (D-01). Asked for every two minutes while the channel account
 * is signed in, and again when the list is opened. Kept by the window, so both read the same answer.
 *
 * With extra windows open (D-61) the dashboard still does all the asking: it passes each answer on, and an extra
 * window that wants a fresh one asks the dashboard (shell/between-windows.ts). The dashboard is always open while
 * they are, so Twitch is asked as often as with one window.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatChattersResult, TwitchAuthState } from "@showsteward/protocol";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { hearWindows, tellWindows } from "../shell/between-windows.js";

const CHATTERS_EVERY_MS = 2 * 60_000;
/** An answer this new is given to another window that wants a fresh one: they open together. */
const FRESH_MS = 5_000;

export interface ChattersFeed {
  answer: ChatChattersResult | null;
  busy: boolean;
  /** Whether Twitch can be asked: connected, with the channel account signed in. */
  canAsk: boolean;
  load: () => Promise<void>;
}

const canAskTwitch = (connection: ConnectionState | null, auth: TwitchAuthState | null): boolean =>
  connection === "connected" && auth?.broadcaster.status === "signed-in";

/** The dashboard's: asks, and passes each answer on. */
export function useChattersFeed(bridge: ShowStewardBridge, connection: ConnectionState | null, auth: TwitchAuthState | null): ChattersFeed {
  const [now, setNow] = useState<{ answer: ChatChattersResult | null; busy: boolean }>({ answer: null, busy: false });
  const latest = useRef({ ...now, at: 0 });
  /** One question at a time: asked for again meanwhile, its answer is for both. */
  const asking = useRef<Promise<void> | null>(null);
  const canAsk = canAskTwitch(connection, auth);
  const ask = useCallback(async (): Promise<void> => {
    const say = (answer: ChatChattersResult | null, busy: boolean, at: number): void => {
      latest.current = { answer, busy, at };
      setNow({ answer, busy });
      tellWindows({ what: "chatters", answer, busy });
    };
    say(latest.current.answer, true, latest.current.at);
    let answer: ChatChattersResult;
    try {
      answer = await bridge.request("chat.getChatters", {});
    } catch {
      answer = { ok: false, reason: "ShowSteward's background service did not answer.", feature: null };
    }
    say(answer, false, Date.now());
  }, [bridge]);
  const load = useCallback((): Promise<void> => {
    asking.current ??= ask().finally(() => (asking.current = null));
    return asking.current;
  }, [ask]);
  useEffect(() => {
    if (!canAsk) return;
    void load();
    const timer = setInterval(() => void load(), CHATTERS_EVERY_MS);
    return () => clearInterval(timer);
  }, [canAsk, load]);
  useEffect(
    () =>
      hearWindows("chatters-wanted", ({ fresh }) => {
        const { answer, busy, at } = latest.current;
        if (canAsk && fresh && !busy && Date.now() - at > FRESH_MS) void load();
        else tellWindows({ what: "chatters", answer: canAsk ? answer : null, busy });
      }),
    [canAsk, load],
  );
  return { answer: canAsk ? now.answer : null, busy: now.busy, canAsk, load };
}

/** An extra window's: what the dashboard was told. */
export function useChattersFromDashboard(connection: ConnectionState | null, auth: TwitchAuthState | null): ChattersFeed {
  const [now, setNow] = useState<{ answer: ChatChattersResult | null; busy: boolean }>({ answer: null, busy: false });
  const canAsk = canAskTwitch(connection, auth);
  useEffect(() => hearWindows("chatters", ({ answer, busy }) => setNow({ answer, busy })), []);
  useEffect(() => {
    if (canAsk) tellWindows({ what: "chatters-wanted", fresh: false });
  }, [canAsk]);
  const load = useCallback((): Promise<void> => {
    tellWindows({ what: "chatters-wanted", fresh: true });
    return Promise.resolve();
  }, []);
  return { answer: canAsk ? now.answer : null, busy: now.busy, canAsk, load };
}
