/**
 * A sound from Sounds on the overlay page (O-30, O-31; decision record 66). "overlay.sounds.play" brings one
 * whose turn has come in the alert queue; the Core sends it only to the layout on air. Only one stage on a page
 * plays it (`takes`, the same stage as readings), so it is heard once:
 *
 * - The file's sound plays from `startMs` for `durationMs`, through the page's audio graph on the Alert sounds
 *   bus at the sound's own volume, and is silent while alert sounds are muted (D-20): muting mid-sound silences
 *   it at once, and unmuting brings it back where it has got to.
 * - Its small alert shows in the first Alerts element that shows alerts (board.ts), for `alert.showMs` from when
 *   it shows. In a layout without one, nothing shows and the sound still plays.
 * - A video plays in the Sounds widget, when the layout has one: the same element, so its sound is the sound
 *   and never plays twice. Without the widget the file plays as a sound only.
 *
 * It ends by itself when its part has played, or when the file ends; the time is counted from when it starts
 * playing, with a grace for a file that never does. "overlay.sounds.stop" ends its sound, small alert and video
 * together. A new sound ends one still going (the Core gives them turns; a test skips the queue).
 * `startAtMs` (decision 61): it was playing on another layout's page when the scene changed, and carries on
 * here from that far in; its small alert shows for what is left of its time.
 */
import { parseWith, SOUNDS_FEED_EVENTS, soundsPlayPayloadSchema, type SoundsPlayPayload } from "@showsteward/protocol";
import { plainVolume, releaseMedia, routeMedia, startMedia, type MediaRoute } from "../audio/media-route.js";
import type { WidgetContext } from "../widgets/types.js";
import type { SoundOnScreen } from "./board.js";

/** The Alert sounds volume's bus (decision 66: "A sound's volume follows Alert sounds"). */
export const SOUNDS_BUS = "alerts";
/** Grace after a sound's part before it is ended anyway, when its file never starts playing. */
export const SOUNDS_GRACE_MS = 2000;

export interface SoundsPlayerOptions {
  /** The URL of /assets/<id> on the overlay server. */
  readonly assetUrl: (asset: string) => string;
  /** Whether this stage plays sounds now. */
  readonly takes: () => boolean;
}

export interface SoundsPlayer {
  /** A sound plays, or its small alert shows. */
  busy(): boolean;
  unmount(): void;
}

interface Playing {
  readonly play: SoundsPlayPayload;
  /** Null once its sound has ended (its small alert may stay on for its own time). */
  media: HTMLMediaElement | null;
  route: MediaRoute | null;
  screen: SoundOnScreen | null;
  hideAlert: (() => void) | null;
  readonly cancels: (() => void)[];
}

export function mountSoundsPlayer(ctx: WidgetContext, options: SoundsPlayerOptions): SoundsPlayer {
  const doc = ctx.element.ownerDocument;
  let current: Playing | null = null;

  const level = (play: SoundsPlayPayload): number => (ctx.audio?.alertsMuted() ? 0 : play.volume);

  /** Its sound and video stop; the small alert keeps its own time. */
  function endSound(p: Playing): void {
    for (const cancel of p.cancels.splice(0)) cancel();
    p.screen?.remove();
    p.screen = null;
    p.route?.release();
    p.route = null;
    if (p.media) releaseMedia(p.media);
    p.media = null;
    if (!p.hideAlert && current === p) current = null;
  }

  function endAlert(p: Playing): void {
    p.hideAlert?.();
    p.hideAlert = null;
    if (!p.media && current === p) current = null;
  }

  /** Everything now: its sound, small alert and video together. */
  function endAll(p: Playing): void {
    endAlert(p);
    endSound(p);
    if (current === p) current = null;
  }

  function start(play: SoundsPlayPayload): void {
    const startAt = play.startAtMs ?? 0;
    const left = play.durationMs - startAt;
    const screen = play.kind === "video" ? ctx.sounds.screen() : null;
    const p: Playing = { play, media: null, route: null, screen: null, hideAlert: null, cancels: [] };
    current = p;

    const alertLeft = play.alert ? play.alert.showMs - startAt : 0;
    if (play.alert && alertLeft > 0) {
      const spot = ctx.sounds.alertSpot();
      if (spot) {
        p.hideAlert = spot.show(play);
        const stop = ctx.later(() => endAlert(p), alertLeft);
        const hide = p.hideAlert;
        p.hideAlert = () => {
          stop();
          hide();
        };
      }
    }
    if (left <= 0) {
      if (!p.hideAlert) current = null;
      return;
    }

    // A video with a Sounds widget to show it in plays as a video; anything else as a sound only.
    let media: HTMLMediaElement;
    if (screen) {
      const video = doc.createElement("video");
      video.playsInline = true;
      media = video;
    } else media = doc.createElement("audio");
    media.preload = "auto";
    media.src = options.assetUrl(play.asset);
    media.currentTime = (play.startMs + startAt) / 1000;
    p.media = media;
    const route = routeMedia(ctx.audio, media, SOUNDS_BUS);
    if (route) {
      route.gain.setValueAtTime(level(play), route.now);
      p.route = route;
      p.cancels.push(ctx.audio!.hold());
    } else {
      media.volume = plainVolume(ctx.audio, SOUNDS_BUS, play.volume);
      media.muted = ctx.audio?.alertsMuted() ?? false;
    }
    if (screen) p.screen = screen.show(media as HTMLVideoElement, play);

    // Timed from when it starts playing; a file that never does ends a little after its time.
    let stopLate = ctx.later(() => endSound(p), left + SOUNDS_GRACE_MS);
    let started = false;
    const playing = (): void => {
      if (started || p.media !== media) return;
      started = true;
      stopLate();
      stopLate = ctx.later(() => endSound(p), left);
      p.screen?.playing(startAt);
    };
    const ended = (): void => endSound(p);
    media.addEventListener("playing", playing);
    media.addEventListener("ended", ended);
    p.cancels.push(
      () => stopLate(),
      () => media.removeEventListener("playing", playing),
      () => media.removeEventListener("ended", ended),
    );
    // Not playable here: it ends at its time.
    startMedia(media, () => ctx.report(`The ${screen ? "video" : "sound"} "${play.name}" could not play.`));
  }

  ctx.on(SOUNDS_FEED_EVENTS.play, (event) => {
    if (!options.takes()) return;
    const parsed = parseWith(soundsPlayPayloadSchema, event.payload, "sound");
    if (!parsed.ok) return;
    const play = parsed.value;
    if (current?.play.id === play.id) return;
    if (current) endAll(current);
    start(play);
  });

  ctx.on(SOUNDS_FEED_EVENTS.stop, (event) => {
    const id = (event.payload as { id?: unknown } | null)?.id;
    if (current && typeof id === "string" && current.play.id === id) endAll(current);
  });

  // D-20: muting or unmuting alert sounds reaches a sound playing at once.
  const stopMuteWatch =
    ctx.audio?.onAlertsMuted((muted) => {
      const p = current;
      if (!p?.media) return;
      if (!p.route) {
        p.media.muted = muted;
        return;
      }
      p.route.gain.setValueAtTime(muted ? 0 : p.play.volume, ctx.audio?.context().currentTime ?? 0);
    }) ?? (() => {});

  return {
    busy: () => current !== null,
    unmount() {
      stopMuteWatch();
      if (current) endAll(current);
    },
  };
}
