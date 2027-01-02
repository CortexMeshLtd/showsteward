/** What the web player needs from the rest of music. Each is as small as its use, and tests pass fakes. */
import type { MusicLabel } from "@showsteward/protocol";
import type { NoMediaSessions } from "../other-apps/index.js";

// ---- The player (music/player.ts): whose turn it is ----

export type WebControl = "play" | "pause" | "toggle" | "stop" | "next" | "previous";

export interface WebSound {
  playing: boolean;
  /** What the site says it is playing; null when it doesn't say. */
  title: string | null;
  artist: string | null;
  /** The site's name. */
  name: string;
  label: MusicLabel;
}

/** The web player, as the music player sees it. */
export interface WebSource {
  readonly id: "web";
  /** null when done or sent; otherwise why it can't be, in words for the streamer (a skip with no way to the site). */
  control(action: WebControl): string | null;
  state(): WebSound;
}

/** The music player's side (`Music.takeOver` and friends). */
export interface TurnTaking {
  /** The web player makes sound: the queue waits, and the controls go to `source`. Twice is the same as once. */
  takeOver(source: WebSource): void;
  /** It has finished: the queue may carry on. `quiet`: it was paused, so nothing starts by itself. */
  giveBack(options?: { quiet?: boolean }): void;
  /** Something `source.state()` says has changed. */
  outsideChanged(): void;
}

// ---- The library (music-library/store.ts): the labels ----

/** Where each site's label is kept, under "web/<site id>". `MusicLibrary` has these. */
export interface SiteLabels {
  /** Adds the site if it is new, with this label; a site already there keeps the label it has. */
  registerSource(source: { id: string; provider: "web"; name: string; label: MusicLabel }): void;
  storedSource(id: string): { label: MusicLabel } | null;
  removeSource(id: string): void;
  /** Called after a label may have changed. */
  onSources(listener: () => void): () => void;
}

// ---- The system's media controls (other-apps): play, pause, skip and the title ----

export interface WebMediaSession {
  /** Good until it closes. The window process has one for all its pages, so an id does not say whose it is. */
  id: string;
  app: string;
  /** The app's name in words. */
  name: string;
  playing: boolean;
  title: string;
  artist: string;
}

/** `otherApps.sessions` (other-apps, part G). */
export interface WebMediaSessions {
  /** The listener gets every session of those apps after each change; an empty list when it can't be told. */
  watch(match: { readonly apps: readonly string[] }, listener: (sessions: readonly WebMediaSession[]) => void): () => void;
  /** false when that is not a session being watched. true: it was sent, not that it was obeyed. */
  control(sessionId: string, action: "play" | "pause" | "next" | "previous"): boolean;
  /** Why this computer will give no sessions at all (a Mac, Linux, no tray helper); null when it may. */
  unavailable(): NoMediaSessions | null;
}
