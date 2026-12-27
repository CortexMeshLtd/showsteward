/**
 * The now-playing widget (O-04, S-M11; milestone M9), Core side: what its card shows, put into the
 * widget's props just before the overlay state is published, as polls and counters are.
 *
 * - ShowSteward's own music comes first. It shows only while it plays and viewers hear it (`onStream`):
 *   "Do not stream" music is never shown, and while it plays no other app's track is shown either.
 * - While none of its own plays, an app the streamer follows (other-apps) shows its title and artist.
 * - A new track starts the card's time again; the same one carries on where it was, so pausing and
 *   playing does not bring a card back that had already tucked away.
 * - While the next track loads, the last one stays for up to LOADING_MS, so a card that is always
 *   there does not blink between tracks.
 * - Once its time is up the track comes off the feed: it carries only what is on stream (decision 24).
 * - "Show it now" starts the time again for what is playing, or shows a sample marked "Test".
 */
import {
  NOW_PLAYING_SAMPLE,
  NOW_PLAYING_WIDGET,
  nowPlayingTheme,
  requestWords,
  withLive,
  type MusicOutcome,
  type MusicSettingsView,
  type MusicStateView,
  type NowPlayingOnStream,
  type OtherAppsState,
  type OverlayThemeSettings,
  type OwnTheme,
  type PlayerState,
} from "@showsteward/protocol";
import type { Clock, Logger, Schedule } from "../ports/index.js";

/** How long a card outlives its track while the next one loads. */
export const LOADING_MS = 3_000;

/** What is playing in ShowSteward: the part of `music.state` this needs. */
export type OwnMusic = Pick<MusicStateView, "status" | "onStream" | "requestedBy"> & {
  readonly track: { readonly provider: string; readonly id: string; readonly title: string; readonly artist: string; readonly artwork: string | null } | null;
};

export interface NowPlayingDeps {
  /** ShowSteward's own music. */
  own: () => OwnMusic;
  /** What a followed app is playing, or null. */
  otherApp: () => OtherAppsState["now"];
  /** S-M11's settings (`musicSettingsSchema.card`). */
  card: () => MusicSettingsView["card"];
  /** Why "Show it now" could not be seen, in a sentence; null when it can. */
  cannotShow: () => string | null;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

export interface NowPlaying {
  /** Something it reads has changed: the music, another app's track, or the settings. */
  refresh(): void;
  /** What the card shows now; null for nothing. */
  current(): NowPlayingOnStream | null;
  /** Called after every change of what shows. */
  subscribe(listener: () => void): () => void;
  /** `nameOnStream`: how the name of whoever asked for the track goes on stream (O-23). */
  withNowPlaying(state: PlayerState, theme: OverlayThemeSettings, ownThemes: readonly OwnTheme[], nameOnStream?: (name: string) => string): PlayerState;
  /** S-M11 "Show it now". */
  showNow(): MusicOutcome;
  stop(): void;
}

interface Track {
  readonly key: string;
  /** It has no id of its own, as in the web player: its title is in the key, and its artist tells it from another with the same title. */
  readonly byName: boolean;
  readonly title: string;
  readonly artist: string;
  readonly artwork: string | null;
  readonly requestedBy: string | null;
}

/** What to do with the card: show this, show nothing, or nothing and forget the last track. */
type Wanted = Track | "hold" | "hide" | "forget";

/** An artist that is not known yet is not another artist: sites often give the title first. */
const sameTrack = (a: Track, b: Track): boolean => a.key === b.key && (!b.byName || !a.artist || !b.artist || a.artist === b.artist);

export function createNowPlaying(deps: NowPlayingDeps): NowPlaying {
  const log = deps.logger.child("now-playing");
  const listeners = new Set<() => void>();
  const now = (): number => deps.clock.now().getTime();
  /** The last track shown, and since when: the same one again is not a new card. */
  let last: { track: Track; id: string; since: number } | null = null;
  let loadingSince: number | null = null;
  let test: { id: string; until: number } | null = null;
  let shown: NowPlayingOnStream | null = null;
  /** The theme picked for the card when it was last told: a new one is drawn without a new track. null before the first time. */
  let toldTheme: ReturnType<NowPlayingDeps["card"]>["theme"] | null = null; // the settings may not be open yet
  let cancelWake: (() => void) | null = null;
  let serial = 0;
  const nextId = (): string => `${now()}-${++serial}`;

  function wanted(): Wanted {
    const own = deps.own();
    if (own.status !== "loading") loadingSince = null;
    if (own.status === "playing" && own.track) {
      const { provider, id, title, artist } = own.track;
      const byName = provider === "web";
      const artwork = own.track.artwork?.startsWith("/music-art/") ? own.track.artwork : null;
      const track = { key: JSON.stringify(byName ? [provider, id, title] : [provider, id]), byName, title, artist, artwork, requestedBy: own.requestedBy };
      if (!own.onStream) return last && sameTrack(last.track, track) ? "hide" : "forget";
      // The site has not said what it plays yet: its own name stands in for the title.
      return byName && title === id ? "hide" : track;
    }
    if (own.status === "loading") {
      loadingSince ??= now();
      return now() - loadingSince < LOADING_MS ? "hold" : "hide";
    }
    const other = deps.otherApp();
    if (other?.playing && other.title) {
      const { app, title, artist } = other;
      return { key: JSON.stringify(["app", app, title]), byName: true, title, artist, artwork: null, requestedBy: null };
    }
    return own.status === "paused" || other ? "hide" : "forget";
  }

  function next(): NowPlayingOnStream | null {
    const want = wanted();
    const t = now();
    const card = deps.card();
    if (test && t >= test.until) test = null;
    if (typeof want === "object") {
      test = null;
      if (last && sameTrack(last.track, want)) last.track = want;
      else last = { track: want, id: nextId(), since: t };
    } else if (want === "forget") last = null;
    const until = last && !card.always ? last.since + card.seconds * 1000 : null;
    if (last && want !== "hide" && want !== "forget" && (until === null || t < until)) {
      const { track, id } = last;
      return {
        id,
        title: track.title,
        artist: card.artist ? track.artist : "",
        art: card.artwork,
        artwork: card.artwork ? track.artwork : null,
        requested: requestWords(card.requestText, track.requestedBy),
        until,
      };
    }
    if (!test) return null;
    const { title, artist } = NOW_PLAYING_SAMPLE;
    return { id: test.id, title, artist: card.artist ? artist : "", art: card.artwork, artwork: null, requested: "", until: test.until, test: true };
  }

  function refresh(): void {
    cancelWake?.();
    cancelWake = null;
    const after = next();
    const changes = [after?.until ?? null, loadingSince === null ? null : loadingSince + LOADING_MS].filter((at) => at !== null && at > now()) as number[];
    if (changes.length > 0) {
      cancelWake = deps.schedule(
        () => {
          cancelWake = null;
          refresh();
        },
        Math.min(...changes) - now(),
      );
    }
    const { theme } = deps.card();
    if (JSON.stringify(after) === JSON.stringify(shown) && theme === toldTheme) return;
    shown = after;
    toldTheme = theme;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (err) {
        log.error("a now-playing listener failed", { error: err });
      }
    }
  }

  return {
    refresh,
    current: () => shown,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    withNowPlaying(state, theme, ownThemes, nameOnStream) {
      if (!state.layout.widgets.some((w) => w.type === NOW_PLAYING_WIDGET)) return state;
      const drawnIn = nowPlayingTheme(deps.card().theme, theme, ownThemes);
      const by = last?.track.requestedBy;
      const playing = shown && nameOnStream && by && shown.requested ? { ...shown, requested: requestWords(deps.card().requestText, nameOnStream(by)) } : shown;
      return withLive(state, NOW_PLAYING_WIDGET, () => ({ theme: drawnIn, ...(playing ? { playing } : {}) }));
    },
    showNow() {
      const why = deps.cannotShow();
      if (why) return { ok: false, message: why };
      const card = deps.card();
      refresh();
      const want = wanted();
      if (typeof want === "object" && last) {
        last.id = nextId();
        last.since = now();
        if (card.always) {
          refresh();
          return { ok: true, message: "The widget is on your overlay now" };
        }
      } else test = { id: nextId(), until: now() + card.seconds * 1000 };
      refresh();
      return { ok: true, message: `Showing the widget on your overlay for ${card.seconds} seconds` };
    },
    stop() {
      cancelWake?.();
      cancelWake = null;
    },
  };
}
