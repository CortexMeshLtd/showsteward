/**
 * Fakes for tests of the music module and of modules that use it: an in-memory provider, a
 * playback client that records commands, and a fake clock with timers. Never used by the app.
 */
import type { HealthStatus } from "../diagnostics/index.js";
import type { Clock, Schedule } from "../ports/index.js";
import type { MusicProvider, MusicProviderCapabilities, Playable, PlaybackClient, PlaybackClientKind, PlaybackCommand, TrackRef } from "./types.js";

/** A track for tests. */
export function fakeTrack(id: string, options: { provider?: string; source?: string | null; durationMs?: number; title?: string } = {}): TrackRef {
  return {
    provider: options.provider ?? "fake",
    id,
    source: options.source ?? null,
    metadata: { title: options.title ?? `Track ${id}`, artist: "Test Artist", album: null, durationMs: options.durationMs ?? 180_000, artwork: null },
  };
}

export interface FakeProvider extends MusicProvider {
  /** Track ids in the order they were resolved. */
  readonly resolved: string[];
  /** Make resolving this id (or every id, with "*") fail with `message`. null clears it. */
  failResolve(id: string, message: string | null): void;
  setLibrary(tracks: TrackRef[]): void;
  library(): TrackRef[];
  setUnavailable(id: string, unavailable: boolean): void;
  setHealth(health: HealthStatus): void;
}

export interface FakeProviderOptions {
  id?: string;
  displayName?: string;
  capabilities?: Partial<MusicProviderCapabilities>;
  library?: TrackRef[];
  /** Resolved addresses run out after this long (needs `clock`). */
  expiresInMs?: number;
  clock?: Clock;
}

export function createFakeProvider(options: FakeProviderOptions = {}): FakeProvider {
  const id = options.id ?? "fake";
  const resolved: string[] = [];
  const failing = new Map<string, string>();
  const unavailable = new Set<string>();
  let library = options.library ?? [];
  let health: HealthStatus = { state: "ok" };
  const capabilities: MusicProviderCapabilities = {
    playback: "full",
    search: false,
    browse: false,
    playlists: "none",
    artwork: false,
    urlsExpire: options.expiresInMs !== undefined,
    ...options.capabilities,
  };
  return {
    id,
    displayName: options.displayName ?? "Test music",
    capabilities,
    resolved,
    resolve(track): Promise<Playable> {
      resolved.push(track.id);
      const message = failing.get(track.id) ?? failing.get("*");
      if (message !== undefined) return Promise.reject(new Error(message));
      const url = `fake://${id}/${track.id}?n=${resolved.length}`;
      if (options.expiresInMs === undefined) return Promise.resolve({ url });
      const now = (options.clock ?? { now: () => new Date() }).now().getTime();
      return Promise.resolve({ url, expiresAt: now + options.expiresInMs });
    },
    library: () => [...library],
    available: (track) => !unavailable.has(track.id),
    health: () => health,
    failResolve(trackId, message) {
      if (message === null) failing.delete(trackId);
      else failing.set(trackId, message);
    },
    setLibrary(tracks) {
      library = tracks;
    },
    setUnavailable(trackId, value) {
      if (value) unavailable.add(trackId);
      else unavailable.delete(trackId);
    },
    setHealth(value) {
      health = value;
    },
  };
}

export interface FakePlaybackClient extends PlaybackClient {
  readonly commands: PlaybackCommand[];
  /** The last command of a type, if any. */
  last<T extends PlaybackCommand["type"]>(type: T): Extract<PlaybackCommand, { type: T }> | undefined;
  clear(): void;
}

export function createFakePlaybackClient(id: string, kind: PlaybackClientKind): FakePlaybackClient {
  const commands: PlaybackCommand[] = [];
  return {
    id,
    kind,
    commands,
    send(command) {
      commands.push(command);
    },
    last<T extends PlaybackCommand["type"]>(type: T) {
      return commands.filter((c): c is Extract<PlaybackCommand, { type: T }> => c.type === type).at(-1);
    },
    clear() {
      commands.length = 0;
    },
  };
}

export interface FakeTime {
  clock: Clock;
  schedule: Schedule;
  /** Moves time on, running due timers in order and letting promises settle between them. */
  advance(ms: number): Promise<void>;
  /** Lets pending promises settle without moving time. */
  settle(): Promise<void>;
}

export function createFakeTime(start = Date.UTC(2026, 11, 17, 20)): FakeTime {
  let now = start;
  let order = 0;
  const timers: { at: number; order: number; run: () => void; live: boolean }[] = [];
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  return {
    clock: { now: () => new Date(now) },
    schedule(run, ms) {
      const timer = { at: now + ms, order: order++, run, live: true };
      timers.push(timer);
      return () => void (timer.live = false);
    },
    async advance(ms) {
      const end = now + ms;
      await settle();
      for (;;) {
        const due = timers.filter((t) => t.live && t.at <= end).sort((a, b) => a.at - b.at || a.order - b.order)[0];
        if (!due) break;
        due.live = false;
        now = due.at;
        due.run();
        await settle();
      }
      now = end;
      await settle();
    },
    settle,
  };
}
