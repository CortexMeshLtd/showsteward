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
 * the wipes too, with the clip at its {video}; or the streamer's own HTML for it (decision 96), in a closed frame over that. It is
 * the same <video> in either, played and muted from here.
 */
import {
  parseReplayPlay,
  parseReplayStop,
  REPLAY_FEED_EVENTS,
  REPLAY_WIPE_MS,
  type AlertMoment,
  type LookFrame,
  type ReplayPlayPayload,
} from "@showsteward/protocol";
import { releaseMedia, soundThrough } from "../audio/media-route.js";
import { SAMPLE_PICTURE, type Drawing } from "../looks/drawings.js";
import { createLivePlaces, type LivePlaces } from "../looks/live-places.js";
import type { LookNow } from "../looks/look-now.js";
import type { SmallCover, WidgetContext } from "../widgets/types.js";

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

/** The Studio previews' made-up one, a stage's `replaySample`: it stands where it has got to. The Core never sends it. */
export interface ReplaySample {
  /** Another one comes in from the start. */
  readonly id: string;
  /** In seconds. */
  readonly at: number;
  readonly length: number;
  /** It is on its way out. */
  readonly going?: boolean;
}

export function parseReplaySample(raw: unknown): ReplaySample | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, at, length, going } = raw as Record<string, unknown>;
  if (typeof id !== "string" || typeof at !== "number" || typeof length !== "number" || !(length > 0)) return null;
  return { id, at, length, going: going === true };
}

export interface ReplayProps {
  /** The streamer's own HTML for it (decision 96); null for the theme's. */
  readonly replayLook: LookFrame | null;
  readonly replaySample: ReplaySample | null;
}

export interface ReplayStage {
  set(props: ReplayProps): void;
  /** Something shows. */
  busy(): boolean;
  unmount(): void;
}

/** What is drawn of it: the real clip, or the previews' picture in its place. */
interface Drawn {
  readonly root: HTMLElement;
  readonly drawing: Drawing | null;
  readonly places: LivePlaces;
  moment: AlertMoment;
  /** In seconds. */
  readonly times: () => { readonly at: number; readonly length: number };
  readonly cancels: (() => void)[];
}

interface Showing extends Drawn {
  readonly play: ReplayPlayPayload;
  readonly video: HTMLVideoElement;
}

/** What the status report says when the clip's file will not play. */
export const REPLAY_UNPLAYABLE = "The replay could not be shown: OBS's browser cannot play this video file.";

const replayNow = ({ moment, times }: Pick<Drawn, "moment" | "times">): LookNow => {
  const { at, length } = times();
  return {
    texts: { at: replayClock(at), length: replayClock(length) },
    vars: { "--share": Math.round((at / length) * 10_000) / 10_000, "--wipe": REPLAY_WIPE_MS / 1000 },
    classes: [moment],
    newness: null,
    size: null,
    align: "left",
    part: "tags",
  };
};

export const replaySampleNow = (sample: ReplaySample): LookNow => replayNow({ moment: sample.going ? "going-out" : "on-show", times: () => sample });

/** The stages that play alerts, which stay in front of a replay. */
const isAlertsStage = (container: HTMLElement): boolean => container.classList.contains("ss-anim-stage") && container.dataset.lane === "alerts";

export function mountReplayStage(ctx: WidgetContext, first: ReplayProps, options: ReplayStageOptions): ReplayStage {
  const doc = ctx.element.ownerDocument;
  let props = first;
  let showing: Showing | null = null;
  let sample: (Drawn & { readonly id: string }) | null = null;
  /** What it is drawn in, for good: a frame can't be moved in the page without starting again, and has to be ready before a replay. */
  let box: HTMLElement | null = null;
  let cover: SmallCover | null = null;
  /** The one that is drawn. */
  let on: Drawn | null = null;

  const theBox = (): HTMLElement => {
    if (!box) {
      box = doc.createElement("div");
      box.className = "ss-replay-box";
      ctx.element.append(box);
    }
    return box;
  };
  const ready = (): void => {
    if (props.replayLook)
      cover ??=
        ctx.cover?.(
          theBox(),
          "replay",
          () => on && replayNow(on),
          () => on?.places.again(),
        ) ?? null;
    cover?.look(props.replayLook);
  };

  function draw(id: string, inside: HTMLElement, times: Drawn["times"]): Drawn {
    const root = doc.createElement("div");
    root.className = "ss-replay";
    root.dataset.play = id;
    theBox().append(root);
    const drawing = ctx.draw?.(root, "replay") ?? null;
    const drawn: Drawn = {
      root,
      drawing,
      places: createLivePlaces(
        () => drawing,
        () => cover,
      ),
      moment: "coming-in",
      times,
      cancels: [],
    };
    on = drawn;
    say(drawn);
    drawn.places.set("video", inside);
    return drawn;
  }
  function erase(drawn: Drawn): void {
    for (const cancel of drawn.cancels.splice(0)) cancel();
    drawn.places.set("video", null);
    drawn.drawing?.remove();
    drawn.root.remove();
    if (on === drawn) on = null;
    cover?.changed();
  }
  const show = (drawn: Drawn, moment: AlertMoment): void => {
    drawn.moment = moment;
    say(drawn);
  };

  /** The previews' stands there while no real one plays. */
  function drawSample(): void {
    const { replaySample: next } = props;
    if (sample && (showing || sample.id !== next?.id)) {
      erase(sample);
      sample = null;
    }
    if (!next || showing) return;
    if (!sample) {
      const picture = doc.createElement("img");
      picture.alt = "";
      picture.src = SAMPLE_PICTURE;
      const drawn = draw(next.id, picture, () => ({ at: next.at, length: next.length }));
      sample = Object.assign(drawn, { id: next.id });
      drawn.root.dataset.sample = "true";
      drawn.cancels.push(ctx.later(() => drawn.moment === "coming-in" && show(drawn, "on-show"), REPLAY_WIPE_MS));
    }
    if (next.going && sample.moment !== "going-out") show(sample, "going-out");
  }

  function build(play: ReplayPlayPayload): Showing {
    const video = doc.createElement("video");
    video.muted = !play.sound;
    video.playsInline = true;
    video.preload = "auto";
    video.src = options.assetUrl(play.asset);
    const drawn = draw(play.id, video, () => {
      const length = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : play.durationMs / 1000;
      return { at: Math.min(video.currentTime, length), length };
    });
    if (play.test) drawn.root.dataset.test = "true";
    const current: Showing = Object.assign(drawn, { play, video });
    const progress = (): void => say(current);
    for (const type of ["timeupdate", "loadedmetadata"]) {
      video.addEventListener(type, progress);
      current.cancels.push(() => video.removeEventListener(type, progress));
    }
    return current;
  }

  function say(drawn: Drawn): void {
    drawn.root.dataset.state = drawn.moment;
    drawn.drawing?.say(replayNow(drawn));
    if (on === drawn) cover?.changed();
  }

  function remove(current: Showing): void {
    erase(current);
    releaseMedia(current.video);
    if (showing === current) showing = null;
    drawSample();
  }

  /** Wipes off to the right, then goes. */
  function leave(current: Showing): void {
    if (current.moment === "going-out") return;
    show(current, "going-out");
    current.cancels.push(ctx.later(() => remove(current), REPLAY_WIPE_MS));
  }

  const stopPlay = ctx.on(REPLAY_FEED_EVENTS.play, (event) => {
    if (!options.takes()) return;
    const parsed = parseReplayPlay(event.payload);
    if (!parsed.ok) return;
    // The Core gives the effects lane one turn at a time; a new one replaces any still leaving.
    if (showing) remove(showing);
    if (sample) erase(sample);
    sample = null;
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
        show(current, "on-show");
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

  ready();
  drawSample();
  return {
    set(next) {
      props = next;
      ready();
      drawSample();
    },
    busy: () => showing !== null,
    unmount() {
      stopPlay();
      stopStop();
      if (showing) remove(showing);
    },
  };
}
