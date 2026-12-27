/**
 * A media element's sound through the page's audio graph: the element, its own gain, then a bus,
 * so the volume sliders reach it while it plays. Everything that sounds on the page goes this way
 * (sound and video layers, replays, readings). Nothing sets an element's own `volume` except
 * where there is no graph that can take one.
 */
import type { AudioGraph } from "./audio-graph.js";

export interface MediaRoute {
  /** The element's own gain, on the context's clock. */
  readonly gain: { setValueAtTime(value: number, time: number): unknown; linearRampToValueAtTime(value: number, time: number): unknown };
  /** The context's time now, seconds. */
  readonly now: number;
  /** Takes it off the bus. An element can be routed only once, so this is for the end of its life. */
  readonly release: () => void;
}

interface RoutingContext {
  readonly currentTime: number;
  createMediaElementSource?: (element: HTMLMediaElement) => { connect(node: object): unknown; disconnect(): void };
  createGain?: () => { gain: MediaRoute["gain"]; connect(node: object): unknown; disconnect(): void };
}

/** Connects an element to a bus through a gain of its own; null where there is no graph that can take one. */
export function routeMedia(audio: AudioGraph | null, element: HTMLMediaElement, bus: string): MediaRoute | null {
  if (!audio) return null;
  try {
    const context = audio.context() as unknown as RoutingContext;
    if (!context.createMediaElementSource || !context.createGain) return null;
    const source = context.createMediaElementSource(element);
    const gain = context.createGain();
    source.connect(gain);
    gain.connect(audio.input(bus));
    return {
      gain: gain.gain,
      now: context.currentTime,
      release: () => {
        source.disconnect();
        gain.disconnect();
      },
    };
  } catch {
    return null;
  }
}

/** The element volume to use without a route: the level under the bus's and the master volume as they are now. */
export const plainVolume = (audio: AudioGraph | null, bus: string, level: number): number =>
  Math.max(0, Math.min(1, level * (audio ? audio.volume(bus) * audio.volume("master") : 1)));

/** Plays an element's sound at `level` on a bus until the returned function is called. Call it before play(). */
export function soundThrough(audio: AudioGraph | null, element: HTMLMediaElement, bus: string, level: number): () => void {
  const route = routeMedia(audio, element, bus);
  if (!audio || !route) {
    element.volume = plainVolume(audio, bus, level);
    return () => undefined;
  }
  route.gain.setValueAtTime(level, route.now);
  const unhold = audio.hold();
  return () => {
    unhold();
    route.release();
  };
}

/** Lets a media element's file go now, rather than when the element is collected. */
export function releaseMedia(element: HTMLMediaElement): void {
  element.pause();
  element.removeAttribute("src");
  element.load();
}

/**
 * Starts a sound or a video, and says so when it will not play (a file that has gone, or one the page can't read).
 * One stopped before it had started (a skip, or the page going) is not a failure.
 */
export function startMedia(media: HTMLMediaElement, failed: () => void): void {
  const started = media.play() as Promise<void> | undefined;
  started?.catch?.((error: unknown) => {
    if ((error as { name?: unknown } | null)?.name !== "AbortError") failed();
  });
}
