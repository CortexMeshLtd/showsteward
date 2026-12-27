/**
 * Sounds on the page (O-30, O-31; decision record 66): who shows what while a sound plays. One board for each
 * page (the widget host makes it), which three kinds of widget meet at:
 *
 * - the stage that plays sounds (sounds-player.ts: the unseen alerts stage a layout page always has, else the
 *   first alerts stage), which plays the file and asks the board where its small alert and video go;
 * - the Alerts element (an alerts stage that shows animations), which shows the small alert in its corner;
 * - the Sounds widget (widgets/sounds.ts), which shows a video's picture.
 *
 * A widget's places on the board end with the widget (the host ties them to its life), so a layout that loses
 * its Sounds widget plays the next video as a sound only.
 */
import type { SoundsPlayPayload } from "@showsteward/protocol";

/** An Alerts element that can show the small alert (O-30). */
export interface SoundAlertSpot {
  /** Whether it shows small alerts now: an alerts stage that shows animations, not the page's unseen one. */
  takes(): boolean;
  /** Shows the play's small alert; the returned function takes it away. */
  show(play: SoundsPlayPayload): () => void;
}

/** The Sounds widget (O-31): where a video's picture shows. */
export interface SoundScreen {
  /** Puts the video in the widget's box. The player owns the element: it plays it, and its sound is the sound's. */
  show(video: HTMLVideoElement, play: SoundsPlayPayload): SoundOnScreen;
}

export interface SoundOnScreen {
  /** It has started playing, this far into the part that plays (ms): the bar along the bottom runs from there. */
  playing(atMs: number): void;
  /** Takes the video and its line away. */
  remove(): void;
}

export interface SoundsBoard {
  /** Adds an Alerts element; the returned function takes it off. */
  addAlertSpot(spot: SoundAlertSpot): () => void;
  /** Adds a Sounds widget; the returned function takes it off. */
  addScreen(screen: SoundScreen): () => void;
  /** The first Alerts element that shows small alerts now, or null. */
  alertSpot(): SoundAlertSpot | null;
  /** The first Sounds widget, or null. There is one at most in a layout. */
  screen(): SoundScreen | null;
}

export function createSoundsBoard(): SoundsBoard {
  const spots: SoundAlertSpot[] = [];
  const screens: SoundScreen[] = [];
  const add =
    <T>(list: T[]) =>
    (item: T): (() => void) => {
      list.push(item);
      return () => {
        const at = list.indexOf(item);
        if (at >= 0) list.splice(at, 1);
      };
    };
  return {
    addAlertSpot: add(spots),
    addScreen: add(screens),
    alertSpot: () => spots.find((s) => s.takes()) ?? null,
    screen: () => screens[0] ?? null,
  };
}
