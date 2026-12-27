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
 * underneath); with sound, it plays on the page's Effect sounds volume. The frame and the tag take
 * the stage's look (Marquee, Clean, Neon or Cosy).
 */
import { parseReplayPlay, parseReplayStop, REPLAY_FEED_EVENTS, REPLAY_WIPE_MS, type ReplayPlayPayload } from "@showsteward/protocol";
import { releaseMedia, soundThrough } from "../audio/media-route.js";
import type { OverlayLook } from "../widgets/look.js";
import type { WidgetContext } from "../widgets/types.js";
import { ICON_STROKE, ICON_VIEWBOX } from "./icons.js";

/** The mock-ups' "film" icon, as one path. */
const FILM = "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5";

/** "0:12". */
export function replayClock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export interface ReplayStageOptions {
  /** The URL of /assets/<id> on the overlay server. */
  readonly assetUrl: (asset: string) => string;
  /** The stage's look, now. */
  readonly look: () => OverlayLook;
  /** Whether this stage plays replays now (the effects stage). */
  readonly takes: () => boolean;
}

export interface ReplayStage {
  /** Something shows. */
  busy(): boolean;
  /** The stage's look changed. */
  setLook(look: OverlayLook): void;
  unmount(): void;
}

interface Showing {
  play: ReplayPlayPayload;
  root: HTMLElement;
  video: HTMLVideoElement;
  cancels: (() => void)[];
  leaving: boolean;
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
    root.dataset.look = options.look();
    root.dataset.state = "in";
    root.dataset.play = play.id;
    if (play.test) root.dataset.test = "true";
    root.style.setProperty("--ss-replay-wipe", `${REPLAY_WIPE_MS}ms`);
    const clip = doc.createElement("div");
    clip.className = "ss-replay__clip";
    const video = doc.createElement("video");
    video.className = "ss-replay__video";
    video.muted = !play.sound;
    video.playsInline = true;
    video.preload = "auto";
    video.src = options.assetUrl(play.asset);
    const frame = doc.createElement("div");
    frame.className = "ss-replay__frame";
    const bar = doc.createElement("div");
    bar.className = "ss-replay__bar";
    const fill = doc.createElement("i");
    bar.append(fill);
    clip.append(video, frame, bar);
    const edge = doc.createElement("i");
    edge.className = "ss-replay__edge";
    // The tag: the theme's name tag, with the film icon, "Replay" and how far it has got.
    const tag = doc.createElement("div");
    tag.className = "ss-anim-tag ss-replay__tag";
    tag.dataset.look = options.look();
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "ss-anim-tag__icon");
    svg.setAttribute("viewBox", ICON_VIEWBOX);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("stroke-width", String(ICON_STROKE));
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", FILM);
    svg.append(path);
    const time = doc.createElement("span");
    time.className = "ss-replay__time";
    tag.append(svg, doc.createTextNode("Replay"), time);
    root.append(clip, edge, tag);
    const total = (): number => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : play.durationMs / 1000);
    const progress = (): void => {
      const at = Math.min(video.currentTime, total());
      time.textContent = `${replayClock(at)} / ${replayClock(total())}`;
      fill.style.width = `${Math.min(100, (at / total()) * 100).toFixed(2)}%`;
    };
    progress();
    video.addEventListener("timeupdate", progress);
    video.addEventListener("loadedmetadata", progress);
    return { play, root, video, cancels: [() => video.removeEventListener("timeupdate", progress)], leaving: false };
  }

  function remove(current: Showing): void {
    for (const cancel of current.cancels.splice(0)) cancel();
    releaseMedia(current.video);
    current.root.remove();
    if (showing === current) showing = null;
  }

  /** Wipes off to the right, then goes. */
  function leave(current: Showing): void {
    if (current.leaving) return;
    current.leaving = true;
    current.root.dataset.state = "out";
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
    ctx.element.append(current.root);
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
        if (showing === current && !current.leaving) current.root.dataset.state = "play";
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
    setLook(look) {
      if (!showing) return;
      showing.root.dataset.look = look;
      const tag = showing.root.querySelector<HTMLElement>(".ss-replay__tag");
      if (tag) tag.dataset.look = look;
    },
    unmount() {
      stopPlay();
      stopStop();
      if (showing) remove(showing);
    },
  };
}
