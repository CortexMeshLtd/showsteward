/**
 * The deck's link to the PC: its layouts (`GET /deck`), the state feed (a WebSocket), presses,
 * and what happened when the link breaks. A browser can't see why a WebSocket closed, so on any
 * close but "revoked" (4001) the deck asks `GET /whoami`: 401 means the device was removed (K-05),
 * a network failure means the PC can't be reached (K-05, retried every few seconds).
 *
 * A feed can also die without closing (a phone that slept, a router that forgot it): the PC says
 * something every few seconds, so a silent feed is a lost one and is opened again. It is checked every
 * few seconds, and at once when the page is looked at again or the phone is back online.
 * A deck layout that could not be read again is only tried again: the feed is fine.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  REMOTE_LATE_WORDS,
  type DeckForm,
  type DeckInfo,
  type DeckPanic,
  type DeckPress,
  type RemoteFeedMessage,
  type RemoteScope,
  type RemoteState,
} from "@showsteward/protocol";
import { api, ApiError, forgetKey, Late, openFeed, storeName, Unreachable } from "./deck-api.js";
import { feedIsDead } from "./deck-format.js";

/** How often a deck that can't reach the PC tries again. */
export const RETRY_MS = 3000;
/** How long the deck keeps trying quietly before it says it can't reach the PC. */
export const LOST_GRACE_MS = 2000;
/** How often the feed is checked for silence. */
const CHECK_MS = 5000;
/** The close code the Core sends after `{type:"revoked"}`. */
const CLOSE_REVOKED = 4001;

export type LinkStatus = "connecting" | "live" | "lost" | "removed";

export interface FeedState {
  state: RemoteState;
  /** This device's clock when the state arrived; with `state.at` it gives the PC's clock (`pcNow`). */
  receivedAt: number;
}

export type PressOutcome =
  | { kind: "done"; done: string }
  | { kind: "confirm"; reason: string }
  | { kind: "failed"; reason: string; /** The key's small line, when the reason alone doesn't give it. */ note?: string };

export interface DeckLink {
  status: LinkStatus;
  /** When the link first failed in this run of failures; null while it works. */
  lostSince: number | null;
  info: DeckInfo | null;
  feed: FeedState | null;
  scopes: readonly RemoteScope[] | null;
  /** Goes up by one each time the feed says chat or events changed (K-03's strip). */
  recentTick: number;
  retrying: boolean;
  retry: () => void;
  press: (form: DeckForm, press: Omit<DeckPress, "form">) => Promise<PressOutcome>;
  /** The pinned panic key (K-06). */
  panic: (what: DeckPanic) => Promise<PressOutcome>;
}

export function useDeckLink(key: string): DeckLink {
  const [status, setStatus] = useState<LinkStatus>("connecting");
  const [lostSince, setLostSince] = useState<number | null>(null);
  const [info, setInfo] = useState<DeckInfo | null>(null);
  const [feed, setFeed] = useState<FeedState | null>(null);
  const [scopes, setScopes] = useState<readonly RemoteScope[] | null>(null);
  const [recentTick, setRecentTick] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const control = useRef<{ retry: () => void; removed: () => void; reload: () => void }>({
    retry: () => undefined,
    removed: () => undefined,
    reload: () => undefined,
  });

  useEffect(() => {
    let stopped = false;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let revoked = false;
    let connecting = false;
    /** When the feed was opened or last said anything. */
    let heardAt = 0;
    let deckTimer: ReturnType<typeof setTimeout> | null = null;
    let deckAsked = 0;

    const schedule = (ms: number): void => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void connect(), ms);
    };
    const removed = (): void => {
      if (stopped) return;
      stopped = true;
      if (timer) clearTimeout(timer);
      if (deckTimer) clearTimeout(deckTimer);
      ws?.close();
      forgetKey();
      setStatus("removed");
    };
    const lost = (): void => {
      if (stopped) return;
      setStatus((s) => (s === "removed" ? s : "lost"));
      setLostSince((since) => since ?? Date.now());
      schedule(RETRY_MS);
    };
    const failed = (err: unknown): void => {
      if (err instanceof ApiError && err.status === 401) removed();
      else lost();
    };

    async function loadDeck(): Promise<void> {
      if (deckTimer) clearTimeout(deckTimer);
      deckTimer = null;
      const asked = ++deckAsked;
      const next = await api<DeckInfo>("/deck", { key });
      // A later read has the newer layout.
      if (stopped || asked !== deckAsked) return;
      setInfo(next);
      storeName(next.device);
    }

    /** The layout changed: read it again, and again in a moment if that fails. The feed says when the PC is gone, not this. */
    const reloadDeck = (): void => {
      const asked = deckAsked + 1;
      loadDeck().catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) return removed();
        if (!stopped && asked === deckAsked) deckTimer = setTimeout(reloadDeck, RETRY_MS);
      });
    };

    /** Forgets a feed that has gone quiet, without waiting for it to close. */
    const dropFeed = (): void => {
      const old = ws;
      ws = null;
      if (!old) return;
      old.onmessage = null;
      old.onclose = null;
      old.close();
    };
    const checkFeed = (waking: boolean): void => {
      if (stopped || connecting) return;
      if (ws && !feedIsDead(ws.readyState === WebSocket.OPEN, Date.now() - heardAt, waking)) return;
      if (ws) {
        dropFeed();
        setStatus("connecting");
        setLostSince((since) => since ?? Date.now());
      } else if (!waking) return; // Already being tried again.
      void connect();
    };

    async function connect(): Promise<void> {
      if (stopped || connecting) return;
      if (ws && ws.readyState <= WebSocket.OPEN) return;
      connecting = true;
      if (timer) clearTimeout(timer);
      try {
        const [, who] = await Promise.all([loadDeck(), api<{ client: { scopes: RemoteScope[] } }>("/whoami", { key })]);
        if (stopped) return;
        setScopes(who.client.scopes);
      } catch (err) {
        failed(err);
        return;
      } finally {
        connecting = false;
        setRetrying(false);
      }
      const socket = openFeed(key);
      ws = socket;
      heardAt = Date.now();
      socket.onmessage = (event: MessageEvent) => {
        heardAt = Date.now();
        let message: RemoteFeedMessage;
        try {
          message = JSON.parse(String(event.data)) as RemoteFeedMessage;
        } catch {
          return;
        }
        switch (message.type) {
          case "hello":
            setStatus("live");
            setLostSince(null);
            return;
          case "state":
            setFeed({ state: message.state as RemoteState, receivedAt: Date.now() });
            return;
          case "deck":
            reloadDeck();
            return;
          case "recent":
            setRecentTick((n) => n + 1);
            return;
          case "revoked":
            revoked = true;
            return;
        }
      };
      socket.onclose = (event: CloseEvent) => {
        if (ws === socket) ws = null;
        if (stopped) return;
        if (revoked || event.code === CLOSE_REVOKED) return removed();
        // Why it closed, the browser won't say: ask.
        api("/whoami", { key }).then(
          () => {
            setStatus("connecting");
            schedule(1000);
          },
          (err: unknown) => {
            if (err instanceof Unreachable || err instanceof ApiError) failed(err);
            else lost();
          },
        );
      };
    }

    control.current = {
      retry: () => {
        setRetrying(true);
        dropFeed();
        void connect();
      },
      removed,
      reload: reloadDeck,
    };
    void connect();

    // A phone that slept, or changed network, may have a dead feed: check as soon as it is back.
    const onVisible = (): void => {
      if (document.visibilityState === "visible") checkFeed(true);
    };
    const onOnline = (): void => checkFeed(true);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    const checking = setInterval(() => checkFeed(false), CHECK_MS);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (deckTimer) clearTimeout(deckTimer);
      clearInterval(checking);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      ws?.close();
    };
  }, [key]);

  const retry = useCallback(() => control.current.retry(), []);
  const send = useCallback(
    async (path: string, body: unknown): Promise<PressOutcome> => {
      try {
        const result = await api<{ ok: true; done: string }>(path, { key, body });
        return { kind: "done", done: result.done };
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 401) {
            control.current.removed();
            return { kind: "failed", reason: "This device was removed." };
          }
          // Refused: perhaps the deck on show is not the PC's any more, so read it again.
          control.current.reload();
          if (err.code === "needs-confirm") return { kind: "confirm", reason: err.message };
          return { kind: "failed", reason: err.message };
        }
        if (err instanceof Late) return { kind: "failed", reason: REMOTE_LATE_WORDS, note: "No answer yet" };
        return { kind: "failed", reason: "ShowSteward could not be reached. Check the PC is awake and on the same Wi-Fi." };
      }
    },
    [key],
  );
  const press = useCallback((form: DeckForm, body: Omit<DeckPress, "form">) => send("/deck/press", { form, ...body }), [send]);
  const panic = useCallback((what: DeckPanic) => send("/deck/panic", what), [send]);

  return { status, lostSince, info, feed, scopes, recentTick, retrying, retry, press, panic };
}
