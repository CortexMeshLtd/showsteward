/**
 * Plays an animation document in an element (architecture section 5, roadmap 7.1).
 *
 * The stage is the document's size, scaled to fit the element and centred. Layers move by Web
 * Animations (render.ts); particles are drawn on a canvas that exists only while the particle layer
 * is on show; video and sound follow the player's clock.
 *
 * Deterministic: the player's time is the only clock. seek(t) puts every Web Animation at t,
 * every video at its frame for t, and every particle layer at its state for t (particles.ts steps
 * a fixed 60 Hz simulation from the layer's start), so the same t always gives the same frame,
 * in OBS, in previews and frame-stepped in tests.
 *
 * Idle cost: animation frames are asked for only while a particle layer is on show and playing
 * (the compositor runs the Web Animations by itself). Between cues the player waits on one timer.
 * When the animation finishes or is stopped, nothing is left running: timers, frames, media and
 * the particle canvas are all released; stop() also takes the stage out of the element.
 *
 * Theme colours (S-A05) are read once, when the play starts, from the page's --ss-* properties on
 * the container (or given as an option). Font files (a streamer's own, or a built-in font whose
 * file ships) are loaded with the FontFace API before the stage is first shown: the stage stays
 * hidden until they load (or FONT_WAIT_MS passes), then text is measured and playing starts. A
 * font that will not load is reported and the next font in the list is used. Text in a font from
 * the computer loads the fallback font's file too, so a computer without that font shows Nunito.
 */
import { DUCK_DEFAULTS, type AudioGraph, type DuckHandle } from "../audio/audio-graph.js";
import { plainVolume, releaseMedia, routeMedia, startMedia, type MediaRoute } from "../audio/media-route.js";
import type { FrameCallback } from "../frames/frame-loop.js";
import type { Timers } from "../ports.js";
import {
  builtInFont,
  fontHasItalic,
  resolveColour,
  FALLBACK_FONT,
  MARQUEE_THEME_COLOURS,
  THEME_COLOUR_INFO,
  type AnimationDocument,
  type AnimationLayer,
  type FontFaceRef,
  type ParticleLayer,
  type SoundLayer,
  type ThemeColours,
} from "@showsteward/protocol";
import { isCardGroup } from "./card-look.js";
import { layoutReport, verticalSafeArea, type LayoutReport } from "./layout-report.js";
import { createParticleSystem, type Canvas2D, type ParticleSystem } from "./particles.js";
import {
  domAnimate,
  FONT_FALLBACK,
  pageAssets,
  renderAnimation,
  type Animate,
  type AnimationLike,
  type AssetResolver,
  type Measured,
  type MediaCue,
  type Rect,
  type RenderOptions,
} from "./render.js";
import type { LayerWindow } from "./sample.js";
import { shownText } from "./shown-text.js";
import type { Variables } from "./text.js";
import { createThemeCard, type CardSaid, type ThemeCard, type ThemeCardOptions } from "./theme-card.js";

export interface PlayAnimationOptions {
  /** Values for {name} tokens in text layers. A missing one is left blank. */
  readonly variables?: Variables;
  /** New words for text layers, by layer id (an alert's main and second line). */
  readonly text?: Readonly<Record<string, string>>;
  readonly timers: Timers;
  /** Ask for animation frames until the returned function is called (WidgetContext.frames). */
  readonly frames: (onFrame: FrameCallback) => () => void;
  /** Default: element.animate (the browser's Web Animations engine). */
  readonly animate?: Animate;
  /** Default: the overlay page's /assets/ address. */
  readonly assetUrl?: AssetResolver;
  /** Sound is routed through the page's audio graph when there is one. */
  readonly audio?: AudioGraph | null;
  /** The bus a video layer's sound plays on (a sound layer names its own). Default "alerts". */
  readonly videoBus?: string;
  /** Alert sounds are muted: sound layers set to "silent when muted" and videos' own sound are silent. Change it later with setMuted. */
  readonly muted?: boolean;
  /** Start playing at once (default). False: paused at 0, for previews and frame-stepping. */
  readonly autoplay?: boolean;
  /** Called once when the animation reaches its end (not when it is stopped). */
  readonly onFinish?: () => void;
  /** A problem that does not stop the animation, such as a media file that will not play. */
  readonly report?: (message: string) => void;
  /** Colours for theme roles. Default: the container's --ss-* properties (player.css), else the Marquee theme. */
  readonly theme?: ThemeColours;
  /** The area layoutReport() checks layers against. Default: the stage's vertical (9:16) safe area (S-A12); null: no check. */
  readonly safeArea?: Rect | null;
  /**
   * Decision 91: how the card of an alert from a built-in theme's set is drawn, by that theme's HTML (theme-card.ts). Null
   * draws the document's own layers, as for any other: the animation editor shows what it is made of.
   */
  readonly card?: ThemeCardOptions | null | undefined;
  /** Decision 72: an alert's own look in place of its card (render.ts). */
  readonly look?: RenderOptions["look"];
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
   * Stay at `ms` until play() (an alert at its exit marker). Unlike pause, sounds already playing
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
  /** Settles when the fonts are loaded (or given up on), the text is measured and the stage is shown. */
  readonly ready: Promise<void>;
  /** Font files are still loading: the stage is hidden and play() waits for them. */
  loading(): boolean;
  /** What laying out found, layer by layer (S-A10 "Shrunk to 62%", S-A12's checks). Null until ready. */
  layoutReport(): LayoutReport | null;
  /** The words of a text layer, or of the card's line of that name, and how much of them can be seen (shown-text.ts). */
  words(layer: string): { readonly text: string; readonly shown: string | null } | null;
  /** The theme's card, at `at` ms into the alert: for a time line, as the animation itself waits at its exit marker. */
  seekCard(at: number, held: boolean): void;
  /**
   * Alert sounds were muted or unmuted while it plays (D-20): sounds set to "Stay silent too" stop
   * and videos' own sound stop at once, or come in where they would be; "Play anyway" sounds carry on.
   */
  setMuted(muted: boolean): void;
  /** New values for some of its text's variables, shown at once (a countdown's next second), and what its card says now. */
  setVariables(values: Variables, card?: CardSaid | null): void;
  /** Shows the theme's card in the place of the alert's own look, at the moment the alert has got to. */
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

/** A font file the page loads, and the name it is loaded under. */
interface FontFile {
  readonly alias: string;
  readonly asset: string;
  readonly label: string;
  /**
   * FontFace descriptors: the weights and style the file is for. A built-in variable font declares
   * its whole weight range, so the browser picks the weight from the file instead of making it.
   */
  readonly descriptors: { readonly weight?: string; readonly style?: string };
}

/** The file for a face; for an italic layer, a built-in font's italic file where it has one. */
function fontFileOf(face: FontFaceRef, italic = false): FontFile | null {
  if (face.kind === "asset") return { alias: `ss-font-${face.asset}`, asset: face.asset, label: face.family, descriptors: {} };
  if (face.kind === "built-in") {
    const font = builtInFont(face.id);
    if (!font?.asset) return null;
    const useItalic = italic && font.italicAsset !== null;
    const [low, high] = font.weightRange;
    return {
      alias: `ss-builtin-${font.id}`,
      asset: useItalic && font.italicAsset ? font.italicAsset : font.asset,
      label: font.family,
      descriptors: { weight: low === high ? String(low) : `${low} ${high}`, style: useItalic ? "italic" : "normal" },
    };
  }
  return null;
}

/** S-A13: what is shown when a face is missing: Nunito when its file ships, then the system face. */
function fallbackFamilies(): string {
  const nunito = builtInFont(FALLBACK_FONT);
  return nunito?.asset ? `"ss-builtin-${nunito.id}", "${nunito.family}", ${FONT_FALLBACK}` : FONT_FALLBACK;
}

/** The CSS family list for a face: its loaded file (if any), its name, then the fallbacks. */
export function fontFamilies(face: FontFaceRef): string {
  const file = fontFileOf(face);
  const name = face.kind === "built-in" ? (builtInFont(face.id)?.family ?? face.id) : face.family;
  // Nunito's own layers need not name it twice as their fallback.
  const fallback = face.kind === "built-in" && face.id === FALLBACK_FONT ? FONT_FALLBACK : fallbackFamilies();
  return [file ? `"${file.alias}"` : null, `"${name}"`, fallback].filter(Boolean).join(", ");
}

function facesIn(layers: readonly AnimationLayer[]): { face: FontFaceRef; italic: boolean }[] {
  return layers.flatMap((layer) =>
    layer.type === "text"
      ? // A font with no italic of its own is shown upright (render.ts), so it needs no italic file.
        [{ face: layer.font.face, italic: layer.font.italic && fontHasItalic(layer.font.face) !== false }]
      : layer.type === "group"
        ? facesIn(layer.children)
        : [],
  );
}

/**
 * Font files already asked for, per page, so a font loads once however many plays use it. One that
 * failed is forgotten, so the next play asks again (the file may be back, or the Core).
 */
const fontLoads = new WeakMap<Document, Map<string, Promise<boolean>>>();

interface FontFaceLike {
  load(): Promise<unknown>;
}
type FontFaceConstructor = new (family: string, source: string, descriptors?: FontFile["descriptors"]) => FontFaceLike;

function loadFont(dom: Document, file: FontFile, url: string): Promise<boolean> | null {
  const view = dom.defaultView as (Window & { FontFace?: FontFaceConstructor }) | null;
  const fonts = (dom as Document & { fonts?: { add(face: FontFaceLike): unknown; delete?(face: FontFaceLike): unknown } }).fonts;
  if (!view?.FontFace || !fonts) return null;
  let loads = fontLoads.get(dom);
  if (!loads) {
    loads = new Map<string, Promise<boolean>>();
    fontLoads.set(dom, loads);
  }
  const key = `${file.alias} ${url}`;
  const known = loads.get(key);
  if (known) return known;
  const face = new view.FontFace(file.alias, `url("${url.replace(/["\\]/g, "")}")`, file.descriptors);
  fonts.add(face);
  const loading = face.load().then(
    () => true,
    () => {
      loads.delete(key);
      fonts.delete?.(face);
      return false;
    },
  );
  loads.set(key, loading);
  return loading;
}

/** S-A09 "Music dip": how far music drops while a sound layer plays. */
export const DUCK_LEVELS = { little: 0.7, half: 0.5, lot: 0.25 } as const;

interface ParticleRun {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: Canvas2D | null;
  readonly system: ParticleSystem;
  readonly pxScale: number;
}

interface SoundRun {
  readonly element: HTMLAudioElement;
  readonly window: LayerWindow;
  readonly release: () => void;
  /** It outlasts a hold: ends it where it would have ended. */
  ending: ReturnType<Timers["set"]> | null;
}

const inWindow = (w: LayerWindow, t: number) => t >= w.start && t < w.end;

/** Where a sound layer starts: its marker if it has one, otherwise its own start. */
function soundWindow(cue: MediaCue & { kind: "sound" }, doc: AnimationDocument): LayerWindow {
  const marker = cue.layer.startMarker === null ? undefined : doc.markers.find((m) => m.name === cue.layer.startMarker);
  const start = marker ? marker.t : cue.window.start;
  return { start, end: Math.max(start, cue.window.end) };
}

export function playAnimation(container: HTMLElement, doc: AnimationDocument, options: PlayAnimationOptions): AnimationPlayback {
  const { timers } = options;
  const clock = (): number => timers.steady?.() ?? timers.now();
  const report = options.report ?? (() => {});
  const audio = options.audio ?? null;
  const duration = doc.durationMs;
  const dom = container.ownerDocument;
  const assetUrl = options.assetUrl ?? pageAssets;
  const theme = options.theme ?? readTheme(container);
  const card: ThemeCard | null =
    options.card === null ? null : createThemeCard(doc, options.text ?? {}, options.variables ?? {}, { timers, assetUrl }, options.card ?? {});
  const rendered = renderAnimation({
    doc: dom,
    animation: doc,
    variables: options.variables ?? {},
    ...(options.text ? { text: options.text } : {}),
    assetUrl,
    animate: options.animate ?? domAnimate,
    theme,
    fontFamily: fontFamilies,
    card,
    ...(options.look ? { look: options.look } : {}),
  });
  const { root, animations, media } = rendered;
  const cues = media.map((cue) => (cue.kind === "sound" ? { cue, window: soundWindow(cue, doc) } : { cue, window: cue.window }));

  let state: PlaybackState = "paused";
  /** Player time at `startedAt` (the steady clock); while paused, the time shown. */
  let offset = 0;
  let startedAt = 0;
  let timer: ReturnType<Timers["set"]> | null = null;
  let stopFrames: (() => void) | null = null;
  const particles = new Map<ParticleLayer, ParticleRun>();
  const sounds = new Map<SoundLayer, SoundRun>();
  /** Videos whose sound goes through the audio graph, and the hold on it while each plays. */
  const videoRoutes = new Map<HTMLVideoElement, MediaRoute>();
  const videoHolds = new Map<HTMLVideoElement, () => void>();
  /** Where it stops and waits (holdAt). */
  let stopAt: { readonly t: number; readonly onHold: ((lateMs: number) => void) | undefined } | null = null;
  /** Waiting at a hold, not paused: sounds may still be playing out. */
  let held = false;
  /** Sounds that started before the hold it came from: they have been heard, so they do not start again. */
  const heard = new Set<SoundLayer>();
  /** Alert sounds are muted (options.muted, then setMuted). */
  let muted = options.muted ?? false;
  const snippets = new Map<SoundLayer, { element: HTMLAudioElement; startedAt: number; timer: ReturnType<Timers["set"]> | null }>();
  let measured: Measured | null = null;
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

  // ---- particles --------------------------------------------------------------------------
  const particleOn = (cue: MediaCue & { kind: "particles" }) => {
    const existing = particles.get(cue.layer);
    if (existing) return existing;
    const canvas = dom.createElement("canvas");
    canvas.className = "ss-anim__canvas";
    // Drawn at stage pixels (1080p documents draw at 1080p); the stage's scale fits it to the page.
    const pxScale = 1;
    canvas.width = Math.max(1, Math.round(cue.size.width * pxScale));
    canvas.height = Math.max(1, Math.round(cue.size.height * pxScale));
    cue.host.append(canvas);
    const ctx = canvas.getContext("2d") as Canvas2D | null;
    const system = createParticleSystem(
      { ...cue.layer, colours: cue.layer.colours.map((c) => resolveColour(c, theme)) },
      cue.size,
      cue.window.end - cue.window.start,
    );
    const run: ParticleRun = { canvas, ctx, system, pxScale };
    particles.set(cue.layer, run);
    return run;
  };
  const particleOff = (layer: ParticleLayer) => {
    const run = particles.get(layer);
    if (!run) return;
    run.canvas.remove();
    particles.delete(layer);
  };
  const drawParticles = (t: number) => {
    if (waiting) return;
    for (const { cue, window } of cues) {
      if (cue.kind !== "particles") continue;
      if (!inWindow(window, t)) {
        particleOff(cue.layer);
        continue;
      }
      const run = particleOn(cue);
      run.system.stepTo(t - window.start);
      if (run.ctx) run.system.draw(run.ctx, run.pxScale);
    }
  };

  // ---- video ------------------------------------------------------------------------------
  /** A video's own sound: silent while alert sounds are muted, otherwise on its bus as a sound layer's is. */
  const syncVideoSound = (cue: MediaCue & { kind: "video" }, sounding: boolean) => {
    const v = cue.element;
    v.muted = muted || cue.layer.volume === 0;
    if (sounding && !v.muted && !videoRoutes.has(v)) {
      const bus = options.videoBus ?? "alerts";
      const route = routeMedia(audio, v, bus);
      if (route) {
        v.volume = 1;
        route.gain.setValueAtTime(cue.layer.volume, route.now);
        videoRoutes.set(v, route);
      } else v.volume = plainVolume(audio, bus, cue.layer.volume);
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
  const syncVideo = (t: number, playing: boolean) => {
    for (const { cue, window } of cues) {
      if (cue.kind !== "video") continue;
      const v = cue.element;
      const local = t - window.start + cue.layer.clipStartMs;
      const on = inWindow(window, t);
      const length = Number.isFinite(v.duration) && v.duration > 0 ? v.duration * 1000 : null;
      const at = cue.layer.loop && length ? local % length : length ? Math.min(local, length) : local;
      try {
        if (Math.abs(v.currentTime * 1000 - Math.max(0, at)) > 40) v.currentTime = Math.max(0, at) / 1000;
      } catch {
        // Not loaded yet: it starts from its own beginning.
      }
      syncVideoSound(cue, playing && on);
      if (playing && on) {
        startMedia(v, () => report(`A video in "${doc.name}" could not play.`));
      } else v.pause();
    }
  };

  // ---- sound ------------------------------------------------------------------------------
  const soundOn = (cue: MediaCue & { kind: "sound" }, window: LayerWindow, t: number) => {
    const layer = cue.layer;
    if (sounds.has(layer) || heard.has(layer)) return;
    if (muted && layer.whenMuted === "silent") return;
    const element = dom.createElement("audio");
    element.preload = "auto";
    element.src = cue.src;
    const local = t - window.start;
    const end = layer.trimEndMs ?? Infinity;
    const lengthMs = Math.min(window.end - window.start, end - layer.trimStartMs);
    const releases: (() => void)[] = [];
    const route = routeMedia(audio, element, layer.bus);
    if (route && audio) {
      const { gain, now: c } = route;
      const fadeIn = Math.max(0, layer.fadeInMs - local);
      const startLevel = layer.fadeInMs > 0 ? layer.volume * Math.min(1, local / layer.fadeInMs) : layer.volume;
      gain.setValueAtTime(startLevel, c);
      if (fadeIn > 0) gain.linearRampToValueAtTime(layer.volume, c + fadeIn / 1000);
      if (layer.fadeOutMs > 0 && Number.isFinite(lengthMs)) {
        const fadeStart = Math.max(local, lengthMs - layer.fadeOutMs);
        gain.setValueAtTime(layer.volume, c + (fadeStart - local) / 1000);
        gain.linearRampToValueAtTime(0, c + (lengthMs - local) / 1000);
      }
      releases.push(audio.hold(), route.release);
    } else element.volume = plainVolume(audio, layer.bus, layer.volume);
    if (audio) {
      if (layer.duck !== "off") {
        const duck: DuckHandle = audio.duck({
          buses: ["music"],
          level: DUCK_LEVELS[layer.duck],
          durationMs: Math.max(0, lengthMs - local),
          attackMs: DUCK_DEFAULTS.attackMs,
          releaseMs: DUCK_DEFAULTS.releaseMs,
        });
        releases.push(() => duck.release());
      }
    }
    try {
      element.currentTime = (layer.trimStartMs + local) / 1000;
    } catch {
      // Set again once the file has loaded enough; a sound starting a moment late is acceptable.
    }
    startMedia(element, () => report(`A sound in "${doc.name}" could not play.`));
    sounds.set(layer, {
      element,
      window,
      ending: null,
      release: () => {
        releaseMedia(element);
        for (const release of releases.splice(0)) release();
      },
    });
  };
  const soundOff = (layer: SoundLayer) => {
    const run = sounds.get(layer);
    if (!run) return;
    if (run.ending !== null) timers.clear(run.ending);
    run.release();
    sounds.delete(layer);
  };
  const soundEnd = (layer: SoundLayer, window: LayerWindow) =>
    layer.trimEndMs === null ? window.end : Math.min(window.end, window.start + layer.trimEndMs - layer.trimStartMs);
  const syncSound = (t: number, playing: boolean) => {
    for (const { cue, window } of cues) {
      if (cue.kind !== "sound") continue;
      const end = soundEnd(cue.layer, window);
      if (playing && t >= window.start && t < end) soundOn(cue, window, t);
      else soundOff(cue.layer);
    }
  };

  // ---- S-A06: sound while scrubbing ---------------------------------------------------------
  const snippetOff = (layer: SoundLayer) => {
    const run = snippets.get(layer);
    if (!run) return;
    if (run.timer !== null) timers.clear(run.timer);
    releaseMedia(run.element);
    snippets.delete(layer);
  };
  const scrub = (t: number) => {
    if (!options.scrubSound) return;
    for (const { cue, window } of cues) {
      if (cue.kind !== "sound") continue;
      const layer = cue.layer;
      const end = soundEnd(layer, window);
      if (t < window.start || t >= end || (muted && layer.whenMuted === "silent")) continue;
      const at = clock();
      let run = snippets.get(layer);
      if (run && at - run.startedAt < SCRUB_GAP_MS) continue;
      if (!run) {
        const element = dom.createElement("audio");
        element.preload = "auto";
        element.src = cue.src;
        run = { element, startedAt: at, timer: null };
        snippets.set(layer, run);
      }
      const { element } = run;
      run.startedAt = at;
      element.volume = layer.volume;
      try {
        element.currentTime = (layer.trimStartMs + t - window.start) / 1000;
      } catch {
        // Not loaded yet: the snippet plays from wherever the file is.
      }
      const started = element.play() as Promise<void> | undefined;
      started?.catch?.(() => {});
      if (run.timer !== null) timers.clear(run.timer);
      run.timer = timers.set(() => {
        const current = snippets.get(layer);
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
  const needsFrames = (t: number) => cues.some(({ cue, window }) => cue.kind === "particles" && inWindow(window, t));
  /** The next time after t at which something has to start or stop. */
  const nextCue = (t: number) => {
    let next = Math.min(duration, stopAt?.t ?? duration);
    for (const { cue, window } of cues) {
      for (const edge of [
        window.start,
        window.end,
        cue.kind === "sound" && cue.layer.trimEndMs !== null ? window.start + cue.layer.trimEndMs - cue.layer.trimStartMs : duration,
      ]) {
        if (edge > t && edge < next) next = edge;
      }
    }
    return next;
  };

  const releaseAll = () => {
    clearTimer();
    framesOff();
    for (const layer of [...particles.keys()]) particleOff(layer);
    for (const layer of [...sounds.keys()]) soundOff(layer);
    for (const layer of [...snippets.keys()]) snippetOff(layer);
    for (const { cue } of cues) {
      if (cue.kind !== "video") continue;
      cue.element.pause();
      videoOff(cue.element);
    }
  };

  const finish = () => {
    for (const a of animations) {
      a.pause();
      a.currentTime = duration;
    }
    card?.follow(duration, false);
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
    if (needsFrames(t)) {
      if (!stopFrames) stopFrames = options.frames(() => drawParticles(now()));
      drawParticles(t);
    } else {
      framesOff();
      drawParticles(t); // takes away a canvas whose window has ended
    }
    timer = timers.set(tick, Math.max(1, nextCue(t) - t));
  };

  const setAnimations = (t: number, playing: boolean) => {
    for (const a of animations) {
      a.currentTime = t;
      if (playing) a.play();
      else a.pause();
    }
    card?.follow(t, playing);
  };

  const playback: AnimationPlayback = {
    setVariables(values, now) {
      rendered.setVariables(values);
      card?.say(values, now);
    },
    seekCard: (at, held) => card?.seek(at, held),
    uncover: (atOnce) => rendered.uncover(atOnce),
    element: root,
    durationMs: duration,
    play() {
      if (state === "playing" || state === "stopped") return;
      if (waiting) {
        playWhenReady = true;
        return;
      }
      for (const layer of [...snippets.keys()]) snippetOff(layer);
      if (state === "finished") {
        offset = 0;
        heard.clear();
      }
      state = "playing";
      held = false;
      startedAt = clock();
      setAnimations(offset, true);
      tick();
    },
    pause() {
      playWhenReady = false;
      if (held) syncSound(offset, false);
      held = false;
      if (state !== "playing") return;
      offset = now();
      state = "paused";
      setAnimations(offset, false);
      clearTimer();
      framesOff();
      syncSound(offset, false);
      syncVideo(offset, false);
    },
    hold(ms) {
      if (state === "stopped") return;
      const t = Math.min(duration, Math.max(0, Number.isFinite(ms) ? ms : 0));
      // How far its sounds have really played: past t when the timer came late.
      const played = state === "playing" ? Math.max(t, reached()) : t;
      playWhenReady = false;
      stopAt = null;
      offset = t;
      state = "paused";
      held = true;
      for (const a of animations) {
        a.currentTime = t;
        a.pause();
      }
      // The alert goes on while its animation waits, and so does its card.
      card?.wait(t);
      clearTimer();
      framesOff();
      for (const [layer, run] of [...sounds]) {
        const left = soundEnd(layer, run.window) - played;
        if (run.window.start >= t || left <= 0) soundOff(layer);
        else run.ending ??= timers.set(() => soundOff(layer), left);
      }
      for (const { cue, window } of cues) if (cue.kind === "sound" && window.start < t) heard.add(cue.layer);
      syncVideo(t, false);
      drawParticles(t);
    },
    holdAt(ms, onHold) {
      const stop = { t: Math.min(duration, Math.max(0, Number.isFinite(ms) ? ms : 0)), onHold };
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
      const t = Math.min(duration, Math.max(0, Number.isFinite(ms) ? ms : 0));
      const playing = state === "playing" && t < duration;
      if (state === "finished") state = "paused";
      held = false;
      heard.clear();
      offset = t;
      startedAt = clock();
      setAnimations(t, playing);
      if (playing) {
        clearTimer();
        framesOff();
        for (const layer of [...sounds.keys()]) soundOff(layer); // restart at the new place
        tick();
      } else {
        if (state === "playing") state = "paused";
        syncSound(t, false);
        syncVideo(t, false);
        drawParticles(t);
        scrub(t);
      }
    },
    stop() {
      if (state === "stopped") return;
      state = "stopped";
      releaseAll();
      for (const a of animations.splice(0)) a.cancel();
      for (const { cue } of cues) if (cue.kind === "video") releaseMedia(cue.element);
      for (const route of videoRoutes.values()) route.release();
      videoRoutes.clear();
      observer?.disconnect();
      observer = null;
      card?.remove();
      root.remove();
    },
    time: () => now(),
    state: () => state,
    fit,
    get ready() {
      return ready;
    },
    loading: () => waiting,
    layoutReport() {
      if (!measured) return null;
      const lines = card?.lines() ?? [];
      if (lines.length > 0)
        measured = {
          boxes: new Map([...measured.boxes, ...lines.map((l) => [l.id, l.box] as const)]),
          texts: new Map([...measured.texts, ...lines.map((l) => [l.id, l.fit] as const)]),
        };
      return layoutReport(doc, measured, options.safeArea === undefined ? verticalSafeArea(doc.stage) : options.safeArea);
    },
    words(layer) {
      const line = card?.lines().find((l) => l.id === layer);
      const element =
        line?.element ??
        [...root.querySelectorAll<HTMLElement>(".ss-anim__layer")].find((l) => l.dataset.layer === layer)?.querySelector<HTMLElement>(".ss-anim__words");
      const node = line?.node ?? element?.firstChild;
      if (!element || node?.nodeType !== 3) return null;
      return { text: (node as Text).data, shown: shownText(element, node as Text) };
    },
    setMuted(value) {
      if (muted === value) return;
      muted = value;
      const t = now();
      const playing = state === "playing";
      for (const { cue, window } of cues) if (cue.kind === "video") syncVideoSound(cue, playing && inWindow(window, t));
      if (muted) {
        for (const layer of [...sounds.keys()]) if (layer.whenMuted === "silent") soundOff(layer);
      } else if (playing) syncSound(t, true);
    },
  };

  container.append(root);
  fit();
  const showStage = () => {
    if (state === "stopped") return;
    measured = rendered.layout();
    card?.fit();
  };
  // Font files to load before the text is measured and the stage is shown.
  // A built-in font's upright and italic files load under one name, each for its own style.
  // Text in any other font also loads the fallback font's file (S-A13: people without a font "will
  // see Nunito instead"): a font from the computer that is not installed, or a font file that is
  // gone or will not load, then shows Nunito, not the browser's default. It is not reported when
  // it cannot load.
  const files = new Map<string, { file: FontFile; loading: Promise<boolean>; quiet: boolean }>();
  const seen = new Set<string>();
  const used = facesIn(card ? doc.layers.filter((l) => !isCardGroup(l)) : doc.layers);
  const isFallback = (face: FontFaceRef) => face.kind === "built-in" && face.id === FALLBACK_FONT;
  const fallbacks = used
    .filter(({ face }) => !isFallback(face))
    .map(({ italic }) => ({ face: { kind: "built-in", id: FALLBACK_FONT } as const, italic, quiet: true }));
  for (const { face, italic, quiet } of [...used.map((u) => ({ ...u, quiet: false })), ...fallbacks]) {
    const file = fontFileOf(face, italic);
    const key = file ? `${file.alias} ${file.asset}` : "";
    if (!file || seen.has(key)) continue;
    seen.add(key);
    const url = assetUrl(file.asset);
    if (url === null) {
      if (!quiet) report(`The font "${file.label}" in "${doc.name}" is not available, so another font is shown.`);
      continue;
    }
    const loading = loadFont(dom, file, url);
    if (loading) files.set(key, { file, loading, quiet });
  }
  const cardFonts = card?.fonts() ?? null;
  if (files.size === 0 && !cardFonts) showStage();
  else {
    waiting = true;
    root.style.setProperty("visibility", "hidden");
    const all: Promise<unknown>[] = [...files.values()].map(({ file, loading, quiet }) =>
      loading.then((ok) => {
        if (!ok && !quiet) report(`The font "${file.label}" in "${doc.name}" could not be loaded, so another font is shown.`);
      }),
    );
    if (cardFonts) all.push(cardFonts);
    ready = new Promise<void>((resolve) => {
      let done = false;
      const timer = timers.set(() => finishWaiting(true), FONT_WAIT_MS);
      function finishWaiting(timedOut: boolean) {
        if (done) return;
        done = true;
        timers.clear(timer);
        if (timedOut) report(`The fonts in "${doc.name}" took too long to load, so other fonts are shown until they do.`);
        waiting = false;
        root.style.removeProperty("visibility");
        showStage();
        // Attached particle layers learn their size in layout(), so particles are drawn only from here.
        drawParticles(offset);
        if (playWhenReady && state !== "stopped") playback.play();
        resolve();
      }
      void Promise.all(all).then(() => finishWaiting(false));
    });
  }
  const Observer = (dom.defaultView as (Window & { ResizeObserver?: typeof ResizeObserver }) | null)?.ResizeObserver;
  if (Observer) {
    const watcher = new Observer(() => fit());
    watcher.observe(container);
    observer = watcher;
  }
  setAnimations(0, false);
  if (!waiting) drawParticles(0);
  if (options.autoplay ?? true) playback.play();
  return playback;
}

export type { AnimationLike };
