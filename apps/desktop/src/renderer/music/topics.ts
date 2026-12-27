/**
 * The music topics, followed once for the whole window however many rows and panels read them: a long
 * list has a "..." menu on every row, and each menu needs the playlists and the sources. The current state
 * comes with the subscription, as it does for `useTopic` (bridge.tsx).
 */
import { useSyncExternalStore } from "react";
import type { AppContract, TopicPayload } from "@showsteward/protocol";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";

export type MusicTopic =
  "music.state" | "music.queue" | "music.playlists" | "music.settings" | "music.routing" | "music.sources" | "plex.state" | "stream.live";

/** How long a topic is still followed after the last reader goes: going from page to page asks for nothing again. */
const KEEP_MS = 5_000;

class TopicStore {
  private value: unknown = null;
  private readonly listeners = new Set<() => void>();
  private stop: (() => void) | null = null;
  private leaving: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly bridge: ShowStewardBridge,
    private readonly topic: MusicTopic,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    clearTimeout(this.leaving);
    this.listeners.add(listener);
    if (!this.stop) this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size > 0) return;
      this.leaving = setTimeout(() => {
        this.stop?.();
        this.stop = null;
        this.value = null;
      }, KEEP_MS);
    };
  };

  readonly read = (): unknown => this.value;

  private start(): void {
    this.stop = this.bridge.subscribe(this.topic, (next) => {
      this.value = next;
      for (const listener of [...this.listeners]) listener();
    });
  }
}

const stores = new WeakMap<ShowStewardBridge, Map<MusicTopic, TopicStore>>();

function storeOf(bridge: ShowStewardBridge, topic: MusicTopic): TopicStore {
  let all = stores.get(bridge);
  if (!all) stores.set(bridge, (all = new Map<MusicTopic, TopicStore>()));
  let store = all.get(topic);
  if (!store) all.set(topic, (store = new TopicStore(bridge, topic)));
  return store;
}

/** A music topic's latest payload; null before the first. While `useMusicConnected` is false it is how things were, not how they are. */
export function useMusicTopic<T extends MusicTopic>(topic: T): TopicPayload<AppContract, T> | null {
  const store = storeOf(useBridge(), topic);
  return useSyncExternalStore(store.subscribe, store.read) as TopicPayload<AppContract, T> | null;
}

/** The connection to the background service, followed once for the whole window. null: not known yet. */
class ConnectionStore {
  private state: ConnectionState | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(bridge: ShowStewardBridge) {
    const set = (next: ConnectionState): void => {
      this.state = next;
      for (const listener of [...this.listeners]) listener();
    };
    bridge.onConnectionChange(set);
    void bridge.connectionState().then((now) => {
      if (this.state === null) set(now);
    });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  readonly read = (): boolean => this.state === null || this.state === "connected";
}

const connections = new WeakMap<ShowStewardBridge, ConnectionStore>();

/** Whether the background service is there now. Until that is known it counts as there, so nothing flickers as a page opens. */
export function useMusicConnected(): boolean {
  const bridge = useBridge();
  let store = connections.get(bridge);
  if (!store) connections.set(bridge, (store = new ConnectionStore(bridge)));
  return useSyncExternalStore(store.subscribe, store.read);
}
