/**
 * Read aloud on the overlay (decision record 40): "overlay.read_aloud.play" brings a reading the
 * Core made (served by ShowSteward at /assets/tts-<id>, a one-off id like an instant replay) and
 * this plays it once, with nothing on screen, at the play's volume (the Read aloud volume times
 * the step's) on the page's voice bus, under its master volume. The Core gives readings their turn on the Alerts
 * lane, after the alert they belong to, so only the alerts stage plays them, one at a time.
 * "overlay.read_aloud.stop" (Skip on the dashboard) ends one at once; it also ends on its own when
 * the file does, or at its length if the file never plays.
 */
import { parseReadAloudPlay, parseReadAloudStop, READ_ALOUD_FEED_EVENTS, type ReadAloudPlayPayload } from "@showsteward/protocol";
import { releaseMedia, soundThrough, startMedia } from "../audio/media-route.js";
import type { WidgetContext } from "../widgets/types.js";

/** Grace after the reading's length before it is ended anyway (a slow start or a slow file). */
export const READ_ALOUD_GRACE_MS = 2000;

export interface ReadAloudStageOptions {
  /** The URL of /assets/<id> on the overlay server. */
  readonly assetUrl: (asset: string) => string;
  /** Whether this stage plays readings now (the alerts stage). */
  readonly takes: () => boolean;
}

export interface ReadAloudStage {
  /** A reading plays. */
  busy(): boolean;
  unmount(): void;
}

interface Reading {
  play: ReadAloudPlayPayload;
  audio: HTMLAudioElement;
  cancels: (() => void)[];
}

export function mountReadAloudStage(ctx: WidgetContext, options: ReadAloudStageOptions): ReadAloudStage {
  const doc = ctx.element.ownerDocument;
  let reading: Reading | null = null;

  function end(current: Reading): void {
    for (const cancel of current.cancels.splice(0)) cancel();
    releaseMedia(current.audio);
    if (reading === current) reading = null;
  }

  const stopPlay = ctx.on(READ_ALOUD_FEED_EVENTS.play, (event) => {
    if (!options.takes()) return;
    const parsed = parseReadAloudPlay(event.payload);
    if (!parsed.ok) return;
    // The Core sends one reading at a time; a new one replaces any still going.
    if (reading) end(reading);
    const play = parsed.value;
    const audio = doc.createElement("audio");
    audio.preload = "auto";
    audio.src = options.assetUrl(play.asset);
    // Decision 61: carried on from another layout's page when the scene changed, from where it was.
    const startAt = play.startAtMs ?? 0;
    if (startAt > 0) audio.currentTime = startAt / 1000;
    const current: Reading = { play, audio, cancels: [soundThrough(ctx.audio, audio, "voice", play.volume)] };
    reading = current;
    const ended = (): void => end(current);
    audio.addEventListener("ended", ended);
    current.cancels.push(() => audio.removeEventListener("ended", ended), ctx.later(ended, Math.max(0, play.durationMs - startAt) + READ_ALOUD_GRACE_MS));
    // Not playable here: it ends at its time.
    startMedia(audio, () => ctx.report("Something read aloud could not play."));
  });

  const stopStop = ctx.on(READ_ALOUD_FEED_EVENTS.stop, (event) => {
    const id = parseReadAloudStop(event.payload);
    if (id.ok && reading?.play.id === id.value) end(reading);
  });

  return {
    busy: () => reading !== null,
    unmount() {
      stopPlay();
      stopStop();
      if (reading) end(reading);
    },
  };
}
