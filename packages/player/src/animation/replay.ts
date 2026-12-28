/**
 * Instant replay on the full-screen effects stage (decision record 38, mock-up O-14).
 *
 * "overlay.replay.play" brings the clip OBS just saved (served by ShowSteward at /assets/<id>)
 * full screen: it wipes in from the left behind a line in the accent colour (0.5 s), plays once
 * with the theme's Replay tag, how far it has got ("0:12 / 0:20") and a thin progress line, then
 * wipes off to the right and the live game is back. "overlay.replay.stop" (Skip on the dashboard)
 * wipes it off at once. The Core gives it its turn on the effects lane, so it never plays over
 * another effect; alerts have their own stage and still play in front of it: while it shows, the
 * host keeps the alerts stage above this one. A clip this browser cannot play goes at once, and the
 * page says so in its status report.
 *
 * The clip's sound is off unless the play says otherwise (the live game sound carries on
 * underneath); with sound, it plays on the page's Effect sounds volume. The theme's HTML draws all of it (kind "replay"),
 * the wipes too, with the clip in its slot.
 */
import { parseReplayPlay, parseReplayStop, REPLAY_FEED_EVENTS, REPLAY_WIPE_MS, type AlertMoment, type ReplayPlayPayload } from "@showsteward/protocol";
import { releaseMedia, soundThrough } from "../audio/media-route.js";
import type { Drawing } from "../looks/drawings.js";
import type { WidgetContext } from "../widgets/types.js";

/** "0:12". */
export function replayClock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export interface ReplayStageOptions {
  /** The URL of /assets/<id> on the overlay server. */
  readonly assetUrl: (asset: string) => string;
  /** Whether this stage plays replays now (the effects stage). */
  readonly takes: () => boolean;
}

export interface ReplayStage {
  /** Something shows. */
  busy(): boolean;
  unmount(): void;
}

interface Showing {
  play: ReplayPlayPayload;
  root: HTMLElement;
  drawing: Drawing | null;
  video: HTMLVideoElement;
  cancels: (() => void)[];
  moment: AlertMoment;
}

/** What the status report says when the clip's file will not play. */
export const REPLAY_UNPLAYABLE = "The replay could not be shown: OBS's browser cannot play this video file.";

/** The stages that play alerts, which stay in front of a replay. */
const isAlertsStage = (container: HTMLElement): boolean => container.classList.contains("ss-anim-stage") && container.dataset.lane === "alerts";

export function mountReplayStage(ctx: WidgetContext, options: ReplayStageOptions): ReplayStage {
  const doc = ctx.element.ownerDocument;
  let showing: Showing | null = null;

  function build(play: ReplayPlayPayload): Showing {
    const root = doc.createElement("div");
    root.className = "ss-replay";
    root.dataset.play = play.id;
    if (play.test) root.dataset.test = "true";
    const video = doc.createElement("video");
    video.muted = !play.sound;
    video.playsInline = true;
    video.preload = "auto";
    video.src = options.assetUrl(play.asset);
    ctx.element.append(root);
    const drawing = ctx.draw?.(root, "replay") ?? null;
    drawing?.slot("video", video);
    const current: Showing = { play, root, drawing, video, cancels: [], moment: "coming-in" };
    say(current);
    const progress = (): void => say(current);
    for (const type of ["timeupdate", "loadedmetadata"]) {
      video.addEventListener(type, progress);
      current.cancels.push(() => video.removeEventListener(type, progress));
    }
    return current;
  }

  function say({ play, drawing, video, moment, root }: Showing): void {
    root.dataset.state = moment;
    const length = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : play.durationMs / 1000;
    const at = Math.min(video.currentTime, length);
    drawing?.say({
      texts: { at: replayClock(at), length: replayClock(length) },
      vars: { "--share": Math.round((at / length) * 10_000) / 10_000, "--wipe": REPLAY_WIPE_MS / 1000 },
      classes: [moment],
      newness: null,
      size: null,
      align: "left",
      part: "tags",
    });
  }

  function remove(current: Showing): void {
    for (const cancel of current.cancels.splice(0)) cancel();
    releaseMedia(current.video);
    current.drawing?.remove();
    current.root.remove();
    if (showing === current) showing = null;
  }

  /** Wipes off to the right, then goes. */
  function leave(current: Showing): void {
    if (current.moment === "going-out") return;
    current.moment = "going-out";
    say(current);
    current.cancels.push(ctx.later(() => remove(current), REPLAY_WIPE_MS));
  }

  const stopPlay = ctx.on(REPLAY_FEED_EVENTS.play, (event) => {
    if (!options.takes()) return;
    const parsed = parseReplayPlay(event.payload);
    if (!parsed.ok) return;
    // The Core gives the effects lane one turn at a time; a new one replaces any still leaving.
    if (showing) remove(showing);
    const current = build(parsed.value);
    showing = current;
    current.cancels.push(ctx.keepInFront(isAlertsStage));
    if (current.play.sound) current.cancels.push(soundThrough(ctx.audio, current.video, "effects", 1));
    // Not playable here (a format this browser cannot decode, a file that is gone): nothing is left
    // over the game. A play() cut short by the replay ending is not that.
    const failed = (): void => {
      if (showing !== current) return;
      ctx.report(REPLAY_UNPLAYABLE);
      remove(current);
    };
    current.video.addEventListener("error", failed);
    current.cancels.push(() => current.video.removeEventListener("error", failed));
    void current.video.play().catch((error: unknown) => {
      if ((error as { name?: unknown } | null)?.name !== "AbortError") failed();
    });
    current.cancels.push(
      ctx.later(() => {
        if (showing !== current || current.moment === "going-out") return;
        current.moment = "on-show";
        say(current);
      }, REPLAY_WIPE_MS),
      // It ends on its own when the clip does, or at its time (a clip that never loads).
      ctx.later(() => leave(current), REPLAY_WIPE_MS + current.play.durationMs),
    );
    const ended = (): void => leave(current);
    current.video.addEventListener("ended", ended);
    current.cancels.push(() => current.video.removeEventListener("ended", ended));
  });

  const stopStop = ctx.on(REPLAY_FEED_EVENTS.stop, (event) => {
    const id = parseReplayStop(event.payload);
    if (id.ok && showing?.play.id === id.value) leave(showing);
  });

  return {
    busy: () => showing !== null,
    unmount() {
      stopPlay();
      stopStop();
      if (showing) remove(showing);
    },
  };
}
