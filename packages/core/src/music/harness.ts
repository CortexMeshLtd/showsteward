/**
 * Test harness for the music module's own unit tests: one ShowSteward install with a memory
 * settings disk, a fake clock, a seeded shuffle, a fake provider and fake playback clients.
 * Not exported from index.ts.
 */
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem, type Settings } from "../settings/index.js";
import { MUSIC_DEFAULTS, musicArea, musicSessionArea, type MusicSettings } from "./area.js";
import { createFakePlaybackClient, createFakeProvider, createFakeTime, type FakePlaybackClient, type FakeProvider, type FakeTime } from "./fakes.js";
import { createMusic, REASONS, type Music } from "./player.js";
import { seededRandom } from "./shuffle.js";
import type { MusicEvent, PlaybackClientKind, PlaybackCommand, PlaybackConnection, PlaybackReport, RightsLabel, TrackRef } from "./types.js";

export interface Player {
  client: FakePlaybackClient;
  connection: PlaybackConnection;
  /** The seq of the last command this client got that carried one. */
  seq(): number;
  /** Sends a report about what this client is playing now. */
  report(type: "started" | "ended" | "error" | "position", extra?: { positionSec?: number; durationSec?: number }): void;
}

export interface Harness {
  music: Music;
  settings: Settings;
  fs: MemoryFileSystem;
  time: FakeTime;
  provider: FakeProvider;
  events: MusicEvent[];
  /** Excludes tracks, or puts them back, as the button does. */
  exclude(ids: string | readonly string[], on?: boolean): Promise<void>;
  /** Labels a track, or a source, as the library does, and says so. */
  label(idOrSource: string, label: RightsLabel): void;
  attach(id: string, kind: PlaybackClientKind): Player;
  /** Track ids: now playing, the queue, and the played list. */
  nowId(): string | null;
  queueIds(): string[];
  /** Ends the current track through `player` and lets the player move on. */
  finish(player: Player): Promise<void>;
  /** A new music module on the same disk and clock, as after a restart of ShowSteward. */
  restart(): Promise<Harness>;
}

export interface HarnessOptions {
  /** Applied over V1's defaults. Tests usually turn shuffle off and set what happens after the queue. */
  music?: Partial<MusicSettings>;
  seed?: number;
  provider?: FakeProvider;
  fs?: MemoryFileSystem;
  time?: FakeTime;
  expiresInMs?: number;
  labels?: Map<string, RightsLabel>;
  excluded?: Set<string>;
}

export async function createHarness(options: HarnessOptions = {}): Promise<Harness> {
  const time = options.time ?? createFakeTime();
  const fs = options.fs ?? createMemoryFileSystem();
  const provider = options.provider ?? createFakeProvider({ clock: time.clock, expiresInMs: options.expiresInMs });
  const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [musicArea, musicSessionArea], fs });
  await settings.open();
  if (options.music) await settings.set(musicArea, { ...MUSIC_DEFAULTS, ...options.music });
  const labels = options.labels ?? new Map<string, RightsLabel>();
  const labelOf = (t: TrackRef): RightsLabel => labels.get(t.id) ?? (t.source === null ? undefined : labels.get(t.source)) ?? "stream";
  const excluded = options.excluded ?? new Set<string>();
  let ids = 0;
  const music = createMusic({
    settings,
    providers: [provider],
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
    random: seededRandom(options.seed ?? 7),
    newId: () => `id-${(ids += 1)}`,
    label: labelOf,
    excluded: (t) => excluded.has(t.id),
    library: () => provider.library(),
    standing: () =>
      provider.library().map((t) => ({
        provider: t.provider,
        id: t.id,
        label: labelOf(t),
        why: provider.available?.(t) === false ? REASONS.gone : null,
        excluded: excluded.has(t.id),
      })),
  });
  music.start();
  const events: MusicEvent[] = [];
  music.onEvent((e) => events.push(e));

  const seqOf = (c: PlaybackCommand): number | null => ("seq" in c ? c.seq : null);

  const harness: Harness = {
    music,
    settings,
    fs,
    time,
    provider,
    events,
    async exclude(which, on = true) {
      for (const id of [which].flat()) {
        if (on) excluded.add(id);
        else excluded.delete(id);
        await music.exclusionChanged({ provider: provider.id, id });
      }
      await time.settle();
    },
    label(key, value) {
      labels.set(key, value);
      music.libraryChanged();
    },
    attach(id, kind) {
      const client = createFakePlaybackClient(id, kind);
      const connection = music.attachClient(client);
      const seq = (): number => {
        for (let i = client.commands.length - 1; i >= 0; i--) {
          const s = seqOf(client.commands[i] as PlaybackCommand);
          if (s !== null) return s;
        }
        return -1;
      };
      return {
        client,
        connection,
        seq,
        report(type, extra = {}) {
          const s = seq();
          const report: PlaybackReport =
            type === "position"
              ? { type, seq: s, positionSec: extra.positionSec ?? 0, durationSec: extra.durationSec }
              : type === "started"
                ? { type, seq: s, positionSec: extra.positionSec ?? 0 }
                : { type, seq: s };
          connection.report(report);
        },
      };
    },
    nowId: () => music.state().nowPlaying.track?.id ?? null,
    queueIds: () => music.state().queue.map((q) => q.track.id),
    async finish(player) {
      player.report("ended");
      await time.settle();
    },
    async restart() {
      await music.close();
      return createHarness({ fs, time, provider, labels, excluded, seed: (options.seed ?? 7) + 1 });
    },
  };
  return harness;
}
