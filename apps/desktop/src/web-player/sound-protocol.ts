/**
 * What the window process and its hidden sound page (renderer/web-player-sound.ts) say to each other.
 * The page has no preload and no bridge: the window process calls it, and asks it for what happened
 * next. Types only.
 */
import type { WebSoundLink } from "@showsteward/protocol";

export type SoundEvent =
  /** An offer for a link; null: that connection failed. */
  | { type: "offer"; id: string; key: string; sdp: string | null }
  /** The panel's sound no longer arrives here: it must be taken again. */
  | { type: "lost" };

export interface SoundPage {
  /** Takes the panel's sound, from now on. "" when it worked, or why not. */
  capture(): Promise<string>;
  /** Which connections there should be now. */
  links(list: readonly WebSoundLink[]): void;
  /** The next thing that happened; waits for it. */
  next(): Promise<SoundEvent>;
}

/** The name it has on the page's window. */
export const SOUND_PAGE_GLOBAL = "webPlayerSound";
