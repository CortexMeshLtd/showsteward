/**
 * Plays an animation document in an element (architecture section 5, decision 92).
 *
 * The stage is the document's size, scaled to fit the element and centred. Its HTML moves by its own CSS, told where it is by
 * this player (html-page.ts); effects are drawn for as long as they are on show (effects.ts); video and sound follow the
 * player's clock.
 *
 * Deterministic: the player's time is the only clock. seek(t) puts every CSS animation, every video and every effect where it
 * is at t, so the same t always gives the same picture, in OBS, in previews and stepped through in tests.
 *
 * Idle cost: animation frames are asked for only while an effect is on show and playing. Between cues the player waits on one
 * timer. When the animation finishes or is stopped, nothing is left running: timers, frames, media and effects are all
 * released; stop() also takes the stage out of the element.
 *
 * The page's colours are read once, when the play starts, from its --ss-* properties on the container (or given as an
 * option). Fonts its words are in are loaded before the stage is first shown: it stays hidden until they are here (or
 * FONT_WAIT_MS passes), then its words are measured and it starts.
 */
import {
  MARQUEE_THEME_COLOURS,
  readAnimationTags,
  THEME_COLOUR_INFO,
  type AnimationDocument,
  type EffectTag,
  type SoundTag,
  type TagBox,
  type ThemeColours,
  type VideoTag,
} from "@showsteward/protocol";
import { DUCK_DEFAULTS, type AudioGraph, type DuckHandle } from "../audio/audio-graph.js";
import { plainVolume, releaseMedia, routeMedia, startMedia, type MediaRoute } from "../audio/media-route.js";
import type { FrameCallback } from "../frames/frame-loop.js";
import type { CardPlace } from "../looks/alert-cards.js";
import type { Timers } from "../ports.js";
import { pageAssets, type AssetResolver } from "./assets.js";
import { drawEffect, type EffectDrawing } from "./effects.js";
import { drawHtml, type CardSaid, type HtmlPage, type HtmlPageOptions } from "./html-page.js";
import { layoutReport, verticalSafeArea, type LayoutReport } from "./layout-report.js";
import type { Variables } from "./text.js";

export interface PlayAnimationOptions {
  /** Values for the {name}s in its words. A missing one is left blank. */
  readonly variables?: Variables;
  /** New words for its lines, by their names (an alert's main and second line). */
  readonly text?: Readonly<Record<string, string>>;
  readonly timers: Timers;
  /** Ask for animation frames until the returned function is called (WidgetContext.frames). */
  readonly frames: (onFrame: FrameCallback) => () => void;
  /** Default: the overlay page's /assets/ address. */
  readonly assetUrl?: AssetResolver;
  /** Sound is routed through the page's audio graph when there is one. */
  readonly audio?: AudioGraph | null;
  /** The bus its sounds and videos play on where they name none. Default "alerts". */
  readonly bus?: "alerts" | "effects";
  /** Alert sounds are muted: sounds set to "silent when muted" and videos' own sound are silent. Change it later with setMuted. */
  readonly muted?: boolean;
  /** Its own sounds aren't heard, muted or not: something else plays one for it. */
  readonly silent?: boolean;
  /** Start playing at once (default). False: paused at 0, for previews and frame-stepping. */
  readonly autoplay?: boolean;
  /** Called once when the animation reaches its end (not when it is stopped). */
  readonly onFinish?: () => void;
  /** A problem that does not stop the animation, such as a media file that will not play. */
  readonly report?: (message: string) => void;
  /** Colours for theme roles. Default: the container's --ss-* properties (player.css), else the Marquee theme. */
  readonly theme?: ThemeColours;
  /** The area layoutReport() checks its lines against. Default: the stage's vertical (9:16) safe area (S-A12); null: no check. */
  readonly safeArea?: TagBox | null;
  /** What its HTML is drawn with: the page's theme, what its alert says, and how long the play is. */
  readonly page?: HtmlPageOptions | undefined;
  /** Decision 72: the layer of an alert's own look, in the place of its card. `still`: the look has a way in and out of its own. */
  readonly look?: { readonly place: CardPlace; readonly still: boolean };
  /** S-A06: while paused, each seek plays a short snippet of the sound under the playhead (the Studio's scrubbing). */
  readonly scrubSound?: boolean;
}

export type PlaybackState = "playing" | "paused" | "finished" | "stopped";

export interface AnimationPlayback {
  /** The stage element inside the container. */
  readonly element: HTMLElement;
  readonly durationMs: number;
  play(): void;
  pause(): void;
  /**
   * Stay at `ms` until play() (an alert that waits where it leaves). Unlike pause, sounds already playing
   * play out to their end, and play() does not start them again.
   */
  hold(ms: number): void;
  /**
   * Hold at `ms` when it gets there, whatever the timers do: its time never goes past. `onHold` is
   * told how late it was, ms. Returns a function that takes the stop away again.
   */
  holdAt(ms: number, onHold?: (lateMs: number) => void): () => void;
  /** Show the frame for `ms` (clamped to the document). Keeps playing if it was playing. */
  seek(ms: number): void;
  /** End now and take everything out of the container. Safe to call twice. */
  stop(): void;
  time(): number;
  state(): PlaybackState;
  /** Re-fit the stage to the container (after the container changes size). */
  fit(): void;
  /** Settles when the fonts are loaded (or given up on), the words are measured and the stage is shown. */
  readonly ready: Promise<void>;
  /** Fonts are still loading: the stage is hidden and play() waits for them. */
  loading(): boolean;
  /** How its lines fit (S-A10 "Shrunk to 62%", S-A12's checks), as they are shown now. Null until ready, and for a video. */
  layoutReport(): LayoutReport | null;
  /** Some of its words are cut off, as it is shown now. Null until ready, and for a video. */
  wordsCut(): boolean | null;
  /** Its HTML at `at` ms into the play: for a time line, as the animation itself waits where it leaves. */
  seekPlay(at: number, held: boolean): void;
  /**
   * Alert sounds were muted or unmuted while it plays (D-20): sounds set to "Stay silent too" stop
   * and videos' own sound stop at once, or come in where they would be; "Play anyway" sounds carry on.
   */
  setMuted(muted: boolean): void;
  /** New values for some of its words, shown at once (a countdown's next second), and what its card says now. */
  setVariables(values: Variables, card?: CardSaid | null): void;
  /** Shows its card in the place of the alert's own look, at the moment the alert has got to. */
  uncover(atOnce: boolean): void;
}

/** How long the stage waits for a font file before showing with the next font in its list. */
export const FONT_WAIT_MS = 3000;
/** S-A06: how long a scrubbing snippet plays, and how often a new one can start. */
export const SCRUB_SNIPPET_MS = 180;
const SCRUB_GAP_MS = 90;

/** The colours for theme roles: the container's --ss-* properties where they hold a colour. */
export function readTheme(container: HTMLElement): ThemeColours {
  const view = container.ownerDocument.defaultView;
  const style = view && typeof view.getComputedStyle === "function" ? view.getComputedStyle(container) : null;
  const out: Record<string, string> = { ...MARQUEE_THEME_COLOURS };
  for (const { role, property } of THEME_COLOUR_INFO) {
    const value = style?.getPropertyValue(property).trim().toLowerCase() ?? "";
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value);
    if (short) out[role] = `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
    else if (/^#[0-9a-f]{6}$/.test(value)) out[role] = value;
  }
  return out as ThemeColours;
}

/** S-A09 "Music dip": how far music drops while a sound plays. */
export const DUCK_LEVELS = { little: 0.7, half: 0.5, lot: 0.25 } as const;

/** When something is on show or heard, ms. */
interface Shown {
  readonly start: number;
  readonly end: number;
}
interface EffectCue extends Shown {
  readonly tag: EffectTag;
  readonly host: HTMLElement;
}
interface VideoCue extends Shown {
  readonly tag: VideoTag;
  readonly host: HTMLElement;
  readonly element: HTMLVideoElement;
}
interface SoundCue extends Shown {
  readonly tag: SoundTag;
  readonly src: string;
}
interface SoundRun {
  readonly element: HTMLAudioElement;
  readonly release: () => void;
  /** It outlasts a hold: ends it where it would have ended. */
  ending: ReturnType<Timers["set"]> | null;
}

const inWindow = (w: Shown, t: number) => t >= w.start && t < w.end;

/** Its HTML is nothing but sounds, so there is nothing to draw. */
const ONLY_HEARD = /^(?:\s|<ss-sound\b[^>]*>|<\/ss-sound\s*>)*$/i;

export function playAnimation(container: HTMLElement, doc: AnimationDocument, options: PlayAnimationOptions): AnimationPlayback {
  const { timers } = options;
  const clock = (): number => timers.steady?.() ?? timers.now();
  const report = options.report ?? (() => {});
  const audio = options.audio ?? null;
  const duration = doc.durationMs;
  const dom = container.ownerDocument;
  const assetUrl = options.assetUrl ?? pageAssets;
  const theme = options.theme ?? readTheme(container);
  const bus = options.bus ?? "alerts";

  const root = dom.createElement("div");
  root.className = "ss-anim";
  root.dataset.animation = doc.id;
  root.style.setProperty("width", `${doc.stage.width}px`);
  root.style.setProperty("height", `${doc.stage.height}px`);
  // On the page first: a closed frame's own page is only there once it is.
  container.append(root);

  const page: HtmlPage | null =
    doc.kind === "html" && !ONLY_HEARD.test(doc.html)
      ? drawHtml(root, doc, options.text ?? {}, options.variables ?? {}, { timers, address: assetUrl, colours: theme, look: options.look }, options.page ?? {})
      : null;

  const windowOf = ({ at, for: lasts }: { readonly at: number; readonly for: number | null }): Shown => {
    const start = Math.min(at, duration);
    return { start, end: lasts === null ? duration : Math.min(duration, start + lasts) };
  };
  const effects: EffectCue[] = [];
  const videos: VideoCue[] = [];
  /** Videos fading in and out, which go by the player's time as they do. */
  const fades: Animation[] = [];
  const addVideo = (tag: VideoTag, host: HTMLElement): void => {
    const address = assetUrl(tag.asset);
    if (address === null) return;
    const element = host.ownerDocument.createElement("video");
    // Its sound is the player's: on the page's volumes, and silent while alerts are muted.
    element.muted = true;
    element.loop = tag.loop;
    element.playsInline = true;
    element.preload = "auto";
    element.style.setProperty("object-fit", tag.fit);
    element.setAttribute("src", host.ownerDocument === dom ? address : new URL(address, dom.baseURI).href);
    host.append(element);
    const shown = windowOf(tag);
    const lasts = shown.end - shown.start;
    videos.push({ tag, host, element, ...shown });
    const { fadeIn, fadeOut } = tag;
    if (fadeIn + fadeOut <= 0 || lasts <= 0) return;
    const share = (ms: number): number => Math.min(1, Math.max(0, ms / lasts));
    const [seen, going] = [share(fadeIn), Math.max(share(fadeIn), share(lasts - fadeOut))];
    const frames = [
      { offset: 0, opacity: fadeIn > 0 ? 0 : 1 },
      { offset: seen, opacity: 1 },
      { offset: going, opacity: 1 },
      { offset: 1, opacity: fadeOut > 0 ? 0 : 1 },
    ];
    const fade = (element.animate as HTMLElement["animate"] | undefined)?.call(element, frames, { delay: shown.start, duration: lasts, fill: "both" });
    if (fade) fades.push(fade);
  };
  for (const drawn of page?.tags ?? []) {
    if (drawn.kind === "effect") effects.push({ tag: drawn.tag, host: drawn.host, ...windowOf(drawn.tag) });
    else addVideo(drawn.tag, drawn.host);
  }
  const heardOf = (tag: SoundTag): SoundCue[] => {
    const src = assetUrl(tag.asset);
    if (src === null) return [];
    const { start, end } = windowOf(tag);
    return [{ tag, src, start, end: tag.trimEnd === null ? end : Math.min(end, start + tag.trimEnd - tag.trimStart) }];
  };
  let sounds: readonly SoundCue[] = [];
  if (doc.kind === "html") {
    const { sounds: instead } = readAnimationTags(options.page?.tags ?? "");
    sounds = (instead.length > 0 ? instead : readAnimationTags(doc.html).sounds).flatMap(heardOf);
  } else {
    const { video, sound } = doc;
    const host = dom.createElement("div");
    host.className = "ss-anim__tag";
    const { x, y, width, height } = video.box ?? { x: 0, y: 0, ...doc.stage };
    for (const [name, value] of Object.entries({ left: x, top: y, width, height })) host.style.setProperty(name, `${value}px`);
    root.append(host);
    const { asset, volume, fit, loop, duck, fadeInMs: fadeIn, fadeOutMs: fadeOut } = video;
    addVideo({ asset, volume, fit, loop, duck, bus: video.bus, trimStart: video.trimStartMs, at: 0, for: null, fadeIn, fadeOut }, host);
    if (sound)
      sounds = heardOf({
        ...{ asset: sound.asset, name: null, volume: sound.volume, duck: sound.duck, whenMuted: sound.whenMuted, bus: sound.bus },
        ...{ trimStart: sound.trimStartMs, trimEnd: sound.trimEndMs, at: sound.startMs, for: null, fadeIn: sound.fadeInMs, fadeOut: sound.fadeOutMs },
      });
  }
  if (options.silent) sounds = [];

  let state: PlaybackState = "paused";
  /** Player time at `startedAt` (the steady clock); while paused, the time shown. */
  let offset = 0;
  let startedAt = 0;
  let timer: ReturnType<Timers["set"]> | null = null;
  let stopFrames: (() => void) | null = null;
  const drawn = new Map<EffectCue, EffectDrawing>();
  const playing = new Map<SoundCue, SoundRun>();
  /** Videos whose sound goes through the audio graph, and the hold on it while each plays. */
  const videoRoutes = new Map<HTMLVideoElement, MediaRoute>();
  const videoHolds = new Map<HTMLVideoElement, () => void>();
  /** Where it stops and waits (holdAt). */
  let stopAt: { readonly t: number; readonly onHold: ((lateMs: number) => void) | undefined } | null = null;
  /** Waiting at a hold, not paused: sounds may still be playing out. */
  let held = false;
  /** Sounds that started before the hold it came from: they have been heard, so they do not start again. */
  const heard = new Set<SoundCue>();
  /** Alert sounds are muted (options.muted, then setMuted). */
  let muted = options.muted ?? false;
  const snippets = new Map<SoundCue, { element: HTMLAudioElement; startedAt: number; timer: ReturnType<Timers["set"]> | null }>();
  /** Waiting for font files: the stage is hidden, and play() waits too. */
  let waiting = false;
  let playWhenReady = false;
  let ready: Promise<void> = Promise.resolve();
  let observer: { disconnect(): void } | null = null;

  /** Where the clock says it has got to, which a late timer may carry past a hold or the end. */
  const reached = () => (state === "playing" ? offset + (clock() - startedAt) : offset);
  const now = () => Math.min(duration, stopAt?.t ?? duration, reached());

  // ---- placing the stage ------------------------------------------------------------------
  const fit = () => {
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    const k = cw > 0 && ch > 0 ? Math.min(cw / doc.stage.width, ch / doc.stage.height) : 1;
    const x = cw > 0 ? (cw - doc.stage.width * k) / 2 : 0;
    const y = ch > 0 ? (ch - doc.stage.height * k) / 2 : 0;
    for (const element of options.look ? [root, options.look.place.root] : [root])
      element.style.setProperty(
        "transform",
        `translate(${Math.round(x * 100) / 100}px, ${Math.round(y * 100) / 100}px) scale(${Math.round(k * 10000) / 10000})`,
      );
  };

  // ---- effects ----------------------------------------------------------------------------
  /** Drawn while the stage was out of sight (a closed tab), where nothing has a size: drawn again once it has one. */
  const unmeasured = new Set<EffectCue>();
  const measureEffects = () => {
    if (unmeasured.size === 0) return;
    for (const cue of unmeasured) {
      drawn.get(cue)?.remove();
      drawn.delete(cue);
    }
    unmeasured.clear();
    drawEffects(now());
  };
  const drawEffects = (t: number) => {
    if (waiting) return;
    for (const cue of effects) {
      let drawing = drawn.get(cue);
      if (!inWindow(cue, t)) {
        drawing?.remove();
        drawn.delete(cue);
        continue;
      }
      if (!drawing) {
        drawing = drawEffect(cue.tag, {
          host: cue.host,
          theme,
          lengthMs: cue.end - cue.start,
          scripts: page?.closed !== true || cue.host.ownerDocument === dom,
        });
        drawn.set(cue, drawing);
        if (cue.host.offsetWidth > 0) unmeasured.delete(cue);
        else unmeasured.add(cue);
      }
      drawing.step(t - cue.start);
    }
  };

  // ---- video ------------------------------------------------------------------------------
  /** A video's own sound: silent while alert sounds are muted, otherwise on its bus as a sound's is. */
  const syncVideoSound = ({ tag, element: v }: VideoCue, sounding: boolean) => {
    v.muted = muted || tag.volume === 0;
    if (sounding && !v.muted && !videoRoutes.has(v)) {
      const on = tag.bus ?? bus;
      const route = routeMedia(audio, v, on);
      if (route) {
        v.volume = 1;
        route.gain.setValueAtTime(tag.volume, route.now);
        videoRoutes.set(v, route);
      } else v.volume = plainVolume(audio, on, tag.volume);
    }
    // A routed video needs the context running for as long as it plays, muted or not.
    if (sounding && audio && videoRoutes.has(v)) {
      if (!videoHolds.has(v)) videoHolds.set(v, audio.hold());
    } else videoOff(v);
  };
  const videoOff = (v: HTMLVideoElement) => {
    videoHolds.get(v)?.();
    videoHolds.delete(v);
  };
  const syncVideo = (t: number, going: boolean) => {
    for (const cue of videos) {
      const { tag, element: v } = cue;
      const local = t - cue.start + tag.trimStart;
      const on = inWindow(cue, t);
      v.style.setProperty("visibility", on ? "inherit" : "hidden");
      const length = Number.isFinite(v.duration) && v.duration > 0 ? v.duration * 1000 : null;
      const at = tag.loop && length ? local % length : length ? Math.min(local, length) : local;
      try {
        if (Math.abs(v.currentTime * 1000 - Math.max(0, at)) > 40) v.currentTime = Math.max(0, at) / 1000;
      } catch {
        // Not loaded yet: it starts from its own beginning.
      }
      syncVideoSound(cue, going && on);
      if (going && on) startMedia(v, () => report(`A video in "${doc.name}" could not play.`));
      else v.pause();
    }
  };

  // ---- sound ------------------------------------------------------------------------------
  const soundOn = (cue: SoundCue, t: number) => {
    const { tag } = cue;
    if (playing.has(cue) || heard.has(cue)) return;
    if (muted && tag.whenMuted === "silent") return;
    const element = dom.createElement("audio");
    element.preload = "auto";
    element.src = cue.src;
    const local = t - cue.start;
    const lengthMs = cue.end - cue.start;
    const releases: (() => void)[] = [];
    const route = routeMedia(audio, element, tag.bus ?? bus);
    if (route && audio) {
      const { gain, now: c } = route;
      const fadeIn = Math.max(0, tag.fadeIn - local);
      const startLevel = tag.fadeIn > 0 ? tag.volume * Math.min(1, local / tag.fadeIn) : tag.volume;
      gain.setValueAtTime(startLevel, c);
      if (fadeIn > 0) gain.linearRampToValueAtTime(tag.volume, c + fadeIn / 1000);
      if (tag.fadeOut > 0) {
        const fadeStart = Math.max(local, lengthMs - tag.fadeOut);
        gain.setValueAtTime(tag.volume, c + (fadeStart - local) / 1000);
        gain.linearRampToValueAtTime(0, c + (lengthMs - local) / 1000);
      }
      releases.push(audio.hold(), route.release);
    } else element.volume = plainVolume(audio, tag.bus ?? bus, tag.volume);
    if (audio && tag.duck !== "off") {
      const duck: DuckHandle = audio.duck({
        buses: ["music"],
        level: DUCK_LEVELS[tag.duck],
        durationMs: Math.max(0, lengthMs - local),
        attackMs: DUCK_DEFAULTS.attackMs,
        releaseMs: DUCK_DEFAULTS.releaseMs,
      });
      releases.push(() => duck.release());
    }
    try {
      element.currentTime = (tag.trimStart + local) / 1000;
    } catch {
      // Set again once the file has loaded enough; a sound starting a moment late is acceptable.
    }
    startMedia(element, () => report(`A sound in "${doc.name}" could not play.`));
    playing.set(cue, {
      element,
      ending: null,
      release: () => {
        releaseMedia(element);
        for (const release of releases.splice(0)) release();
      },
    });
  };
  const soundOff = (cue: SoundCue) => {
    const run = playing.get(cue);
    if (!run) return;
    if (run.ending !== null) timers.clear(run.ending);
    run.release();
    playing.delete(cue);
  };
  const syncSound = (t: number, going: boolean) => {
    for (const cue of sounds) {
      if (going && inWindow(cue, t)) soundOn(cue, t);
      else soundOff(cue);
    }
  };

  // ---- S-A06: sound while scrubbing ---------------------------------------------------------
  const snippetOff = (cue: SoundCue) => {
    const run = snippets.get(cue);
    if (!run) return;
    if (run.timer !== null) timers.clear(run.timer);
    releaseMedia(run.element);
    snippets.delete(cue);
  };
  const scrub = (t: number) => {
    if (!options.scrubSound) return;
    for (const cue of sounds) {
      const { tag } = cue;
      if (!inWindow(cue, t) || (muted && tag.whenMuted === "silent")) continue;
      const at = clock();
      let run = snippets.get(cue);
      if (run && at - run.startedAt < SCRUB_GAP_MS) continue;
      if (!run) {
        const element = dom.createElement("audio");
        element.preload = "auto";
        element.src = cue.src;
        run = { element, startedAt: at, timer: null };
        snippets.set(cue, run);
      }
      const { element } = run;
      run.startedAt = at;
      element.volume = tag.volume;
      try {
        element.currentTime = (tag.trimStart + t - cue.start) / 1000;
      } catch {
        // Not loaded yet: the snippet plays from wherever the file is.
      }
      const started = element.play() as Promise<void> | undefined;
      started?.catch?.(() => {});
      if (run.timer !== null) timers.clear(run.timer);
      run.timer = timers.set(() => {
        const current = snippets.get(cue);
        if (current) {
          current.timer = null;
          current.element.pause();
        }
      }, SCRUB_SNIPPET_MS);
    }
  };

  // ---- the clock --------------------------------------------------------------------------
  const clearTimer = () => {
    if (timer !== null) timers.clear(timer);
    timer = null;
  };
  const framesOff = () => {
    stopFrames?.();
    stopFrames = null;
  };
  /** The next time after t at which something has to start or stop. */
  const nextCue = (t: number) => {
    let next = Math.min(duration, stopAt?.t ?? duration);
    for (const { start, end } of [...effects, ...videos, ...sounds]) for (const edge of [start, end]) if (edge > t && edge < next) next = edge;
    return next;
  };

  const releaseAll = () => {
    clearTimer();
    framesOff();
    for (const drawing of drawn.values()) drawing.remove();
    drawn.clear();
    for (const cue of [...playing.keys()]) soundOff(cue);
    for (const cue of [...snippets.keys()]) snippetOff(cue);
    for (const { element } of videos) {
      element.pause();
      videoOff(element);
    }
  };

  const setFades = (t: number, going: boolean) => {
    for (const fade of fades) {
      fade.currentTime = t;
      if (going) fade.play();
      else fade.pause();
    }
  };
  const setPage = (t: number, going: boolean) => {
    setFades(t, going);
    page?.follow(t, going);
  };

  const finish = () => {
    setPage(duration, false);
    offset = duration;
    state = "finished";
    releaseAll();
    options.onFinish?.();
  };

  /** While playing: start or stop media for time t and wait for the next cue. */
  const tick = () => {
    timer = null;
    if (state !== "playing") return;
    const t = now();
    if (stopAt && t >= stopAt.t) {
      const { t: at, onHold } = stopAt;
      const late = Math.max(0, reached() - at);
      playback.hold(at);
      onHold?.(late);
      return;
    }
    if (t >= duration) return finish();
    syncSound(t, true);
    syncVideo(t, true);
    if (effects.some((cue) => inWindow(cue, t))) stopFrames ??= options.frames(() => drawEffects(now()));
    else framesOff();
    drawEffects(t); // and takes away one whose time has ended
    timer = timers.set(tick, Math.max(1, nextCue(t) - t));
  };

  const within = (ms: number): number => Math.min(duration, Math.max(0, Number.isFinite(ms) ? ms : 0));

  const playback: AnimationPlayback = {
    setVariables: (values, now) => page?.say(values, now),
    seekPlay: (at, held) => page?.seek(at, held),
    uncover: (atOnce) => page?.uncover(atOnce),
    element: root,
    durationMs: duration,
    play() {
      if (state === "playing" || state === "stopped") return;
      if (waiting) {
        playWhenReady = true;
        return;
      }
      for (const cue of [...snippets.keys()]) snippetOff(cue);
      if (state === "finished") {
        offset = 0;
        heard.clear();
      }
      state = "playing";
      held = false;
      startedAt = clock();
      setPage(offset, true);
      tick();
    },
    pause() {
      playWhenReady = false;
      if (held) syncSound(offset, false);
      held = false;
      if (state !== "playing") return;
      offset = now();
      state = "paused";
      setPage(offset, false);
      clearTimer();
      framesOff();
      syncSound(offset, false);
      syncVideo(offset, false);
    },
    hold(ms) {
      if (state === "stopped") return;
      const t = within(ms);
      // How far its sounds have really played: past t when the timer came late.
      const played = state === "playing" ? Math.max(t, reached()) : t;
      playWhenReady = false;
      stopAt = null;
      offset = t;
      state = "paused";
      held = true;
      setFades(t, false);
      // The play goes on while its animation waits, and so does what moves on its page.
      page?.wait(t);
      clearTimer();
      framesOff();
      for (const [cue, run] of [...playing]) {
        const left = cue.end - played;
        if (cue.start >= t || left <= 0) soundOff(cue);
        else run.ending ??= timers.set(() => soundOff(cue), left);
      }
      for (const cue of sounds) if (cue.start < t) heard.add(cue);
      syncVideo(t, false);
      drawEffects(t);
    },
    holdAt(ms, onHold) {
      const stop = { t: within(ms), onHold };
      stopAt = stop;
      const waitAgain = () => {
        if (state !== "playing") return;
        clearTimer();
        tick();
      };
      waitAgain();
      return () => {
        if (stopAt !== stop) return;
        stopAt = null;
        waitAgain();
      };
    },
    seek(ms) {
      if (state === "stopped") return;
      const t = within(ms);
      const going = state === "playing" && t < duration;
      if (state === "finished") state = "paused";
      held = false;
      heard.clear();
      offset = t;
      startedAt = clock();
      setPage(t, going);
      if (going) {
        clearTimer();
        framesOff();
        for (const cue of [...playing.keys()]) soundOff(cue); // restart at the new place
        tick();
      } else {
        if (state === "playing") state = "paused";
        syncSound(t, false);
        syncVideo(t, false);
        drawEffects(t);
        scrub(t);
      }
    },
    stop() {
      if (state === "stopped") return;
      state = "stopped";
      releaseAll();
      for (const fade of fades.splice(0)) fade.cancel();
      for (const { element } of videos) releaseMedia(element);
      for (const route of videoRoutes.values()) route.release();
      videoRoutes.clear();
      observer?.disconnect();
      observer = null;
      page?.remove();
      root.remove();
    },
    time: () => now(),
    state: () => state,
    fit,
    get ready() {
      return ready;
    },
    loading: () => waiting,
    layoutReport: () => (page && !waiting ? layoutReport(page.lines(), options.safeArea === undefined ? verticalSafeArea(doc.stage) : options.safeArea) : null),
    wordsCut: () => (page && !waiting ? page.wordsCut() : null),
    setMuted(value) {
      if (muted === value) return;
      muted = value;
      const t = now();
      const going = state === "playing";
      for (const cue of videos) syncVideoSound(cue, going && inWindow(cue, t));
      if (muted) {
        for (const cue of [...playing.keys()]) if (cue.tag.whenMuted === "silent") soundOff(cue);
      } else if (going) syncSound(t, true);
    },
  };

  fit();
  // The fonts its words are in, before they are measured and the stage is shown.
  const fonts = page?.fonts() ?? null;
  if (!fonts) page?.fit();
  else {
    waiting = true;
    root.style.setProperty("visibility", "hidden");
    ready = new Promise<void>((resolve) => {
      let done = false;
      const giveUp = timers.set(() => finishWaiting(`The fonts in "${doc.name}" took too long to load, so other fonts are shown until they do.`), FONT_WAIT_MS);
      function finishWaiting(problem: string | null) {
        if (done) return;
        done = true;
        timers.clear(giveUp);
        // One stopped meanwhile showed no other font.
        if (problem && state !== "stopped") report(problem);
        waiting = false;
        root.style.removeProperty("visibility");
        if (state !== "stopped") {
          page?.fit();
          drawEffects(offset);
          if (playWhenReady) playback.play();
        }
        resolve();
      }
      void fonts.then((loaded) => finishWaiting(loaded ? null : `A font in "${doc.name}" could not be loaded, so another font is shown.`));
    });
  }
  const Observer = (dom.defaultView as (Window & { ResizeObserver?: typeof ResizeObserver }) | null)?.ResizeObserver;
  if (Observer) {
    const watcher = new Observer(() => {
      fit();
      measureEffects();
    });
    watcher.observe(container);
    observer = watcher;
  }
  setPage(0, false);
  syncVideo(0, false);
  if (!waiting) drawEffects(0);
  if (options.autoplay ?? true) playback.play();
  return playback;
}
