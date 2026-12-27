/**
 * "Tell Plex what you played": while a Plex track plays, the server is told what and where, so
 * ShowSteward shows on its dashboard, and a track played to the end is counted.
 *
 * Both calls are documented; the trial made neither. Whether the first alone also adds to the play
 * count is not written down, and counting twice would be wrong, so the count is looked at: only when
 * the server has not counted the track itself is it told to.
 */
import type { MusicEvent, MusicState } from "../music/index.js";
import type { Logger, Schedule } from "../ports/index.js";
import { numberOf, type CallOptions, type Row } from "./api.js";
import { parseTrackId } from "./tracks.js";

export const TIMELINE_EVERY_MS = 10_000;
/** How long the server has to count a track by itself before it is looked at. */
export const COUNT_WAIT_MS = 3_000;

/** The parts of the player this listens to. */
export interface PlayerFeed {
  subscribe(listener: (state: MusicState) => void): () => void;
  onEvent(listener: (event: MusicEvent) => void): () => void;
}

export interface ReporterDeps {
  /** The setting is on, and the server in use is this one and can be reached. */
  enabled(server: string): boolean;
  send(path: string, options: CallOptions): Promise<void>;
  metadata(ratingKey: string): Promise<Row>;
  now(): number;
  schedule: Schedule;
  logger: Logger;
}

type TimelineState = "playing" | "paused" | "stopped";
interface Playing {
  trackId: string;
  server: string;
  ratingKey: string;
  state: TimelineState;
  sentAt: number;
  positionMs: number;
  durationMs: number;
  /** The count before it played; null when it could not be read, and then it is not counted here. */
  before: Promise<number | null>;
}

const countOf = (row: Row): number => numberOf(row.viewCount) ?? 0;

export function createReporter(deps: ReporterDeps): { watch(player: PlayerFeed): () => void } {
  let now: Playing | null = null;
  // In order, one at a time: "stopped" must not overtake "playing".
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = (what: string, run: () => Promise<void>): void => {
    last = last.then(run).catch((err: unknown) => deps.logger.debug("Plex was not told", { what, reason: String(err) }));
  };

  function tell(p: Playing, state: TimelineState): void {
    p.state = state;
    p.sentAt = deps.now();
    if (!deps.enabled(p.server)) return;
    const query = {
      ratingKey: p.ratingKey,
      key: `/library/metadata/${p.ratingKey}`,
      state,
      time: Math.round(p.positionMs),
      duration: Math.round(p.durationMs),
    };
    inTurn(state, () => deps.send("/:/timeline", { query }));
  }

  function leave(): void {
    if (now && now.state !== "stopped") tell(now, "stopped");
    now = null;
  }

  function count(p: Playing): void {
    if (!deps.enabled(p.server)) return;
    deps.schedule(
      () =>
        inTurn("count", async () => {
          const before = await p.before;
          if (before === null || !deps.enabled(p.server)) return;
          if (countOf(await deps.metadata(p.ratingKey)) > before) return;
          await deps.send("/:/scrobble", { query: { identifier: "com.plexapp.plugins.library", key: p.ratingKey } });
        }),
      COUNT_WAIT_MS,
    );
  }

  function seen({ nowPlaying }: MusicState): void {
    const { track, status } = nowPlaying;
    const parts = track?.provider === "plex" ? parseTrackId(track.id) : null;
    const state = status === "playing" || status === "paused" ? status : null;
    if (!track || !parts || (state === null && status !== "loading")) return leave();
    if (state === null) return; // loading: not heard yet
    if (now?.trackId !== track.id) {
      leave();
      if (state !== "playing") return;
      now = {
        trackId: track.id,
        server: parts.server,
        ratingKey: parts.ratingKey,
        state: "stopped",
        sentAt: 0,
        positionMs: 0,
        durationMs: track.metadata.durationMs,
        before: deps.enabled(parts.server) ? deps.metadata(parts.ratingKey).then(countOf, () => null) : Promise.resolve(null),
      };
    }
    now.positionMs = nowPlaying.positionSec * 1000;
    if (nowPlaying.durationSec > 0) now.durationMs = nowPlaying.durationSec * 1000;
    if (now.state !== state || (state === "playing" && deps.now() - now.sentAt >= TIMELINE_EVERY_MS)) tell(now, state);
  }

  return {
    watch(player) {
      const stop = [
        player.subscribe(seen),
        player.onEvent((event) => {
          if (event.type !== "track-ended" || !now || event.track.provider !== "plex" || event.track.id !== now.trackId) return;
          const ended = now;
          if (event.how === "finished") ended.positionMs = ended.durationMs;
          leave();
          if (event.how === "finished") count(ended);
        }),
      ];
      return () => {
        for (const end of stop) end();
        leave();
      };
    },
  };
}
