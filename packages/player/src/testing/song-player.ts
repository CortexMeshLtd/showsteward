/**
 * The music page's own player for one song (music/graph.ts), for a test with no browser: only the <audio> element is made up. It loads
 * the song from its real address, plays by the test's clock, and can't be skipped in when the song came without its end.
 */
import { createMusicGraph } from "../music/graph.js";

export interface SongPlayer {
  play(): void;
  pause(): void;
  seek(positionSec: number): void;
  position(): number;
  /** False too while it waits for sound that isn't here yet. */
  sounds(): boolean;
  dispose(): void;
}
export interface SongPlayerEvents {
  ready(): void;
  failed(detail: string): void;
  /** It is somewhere else in the song, or stands still, or goes on. */
  moved(): void;
}

function audioElement(seconds: number, now: () => number, moved: () => void) {
  let loading = new AbortController();
  let src = "";
  let end = 0;
  let [from, at] = [0, 0];
  /** It was sent to a place that isn't here yet, where a browser falls silent. */
  let beyond = false;
  const events = new EventTarget();
  const still = (): boolean => media.paused || beyond;
  const place = (): number => (still() ? from : Math.min(seconds, from + (now() - at) / 1000));
  const go = (to: number, paused: boolean): void => {
    if (to > place() + 1) beyond = end === Infinity;
    [from, at] = [to, now()];
    media.paused = paused;
    moved();
  };
  async function load(): Promise<void> {
    loading.abort();
    loading = new AbortController();
    const { signal } = loading;
    media.readyState = 0;
    beyond = false;
    go(0, true);
    if (src === "") return;
    const answer = await fetch(src, { headers: { Range: "bytes=0-" }, signal });
    // The beginning is enough to play from. The rest may be a long while coming.
    const reader = answer.body?.getReader();
    await reader?.read();
    void reader?.cancel().catch(() => undefined);
    if (signal.aborted) return;
    end = answer.headers.get("accept-ranges") === "none" ? Infinity : seconds;
    media.readyState = 4;
    for (const type of ["loadedmetadata", "canplay"]) events.dispatchEvent(new Event(type));
  }
  const media = {
    sounds: () => !still(),
    paused: true,
    readyState: 0,
    error: null as { code: number; message: string } | null,
    seekable: { length: 1, start: () => 0, end: () => end },
    addEventListener: (type: string, run: () => void) => events.addEventListener(type, run),
    get duration() {
      return end;
    },
    get currentTime() {
      return place();
    },
    set currentTime(to: number) {
      go(to, media.paused);
    },
    get src() {
      return src;
    },
    set src(url: string) {
      src = url;
      load().catch((err: unknown) => {
        if (loading.signal.aborted) return;
        media.error = { code: 2, message: String(err) };
        events.dispatchEvent(new Event("error"));
      });
    },
    removeAttribute: () => void (src = ""),
    load: () => void load(),
    play() {
      if (media.paused) go(from, false);
      return Promise.resolve();
    },
    pause() {
      if (!media.paused) go(place(), true);
    },
  };
  return media;
}

/** `now`: the test's clock, in ms. */
export function songPlayer(url: string, positionSec: number, seconds: number, now: () => number, events: SongPlayerEvents): SongPlayer {
  const param = { cancelScheduledValues: () => 0, setValueAtTime: () => 0, linearRampToValueAtTime: () => 0 };
  const node = (): unknown =>
    new Proxy(
      {},
      {
        get: (own: Record<string, unknown>, name: string) =>
          (own[name] ??= name === "connect" ? (to: unknown) => to : name === "disconnect" ? () => undefined : { ...param }),
      },
    );
  const parts = ["createGain", "createWaveShaper", "createBiquadFilter", "createChannelSplitter", "createAnalyser", "createMediaElementSource"];
  const context = Object.assign(new EventTarget(), { state: "running", currentTime: 0 }, Object.fromEntries(parts.map((name) => [name, node])));
  const audio = audioElement(seconds, now, () => events.moved());
  const doc = { createElement: () => audio };
  const deck = createMusicGraph(context as unknown as AudioContext, { doc: doc as unknown as Document }).deck(url, positionSec, {
    ...events,
    ended: () => undefined,
  });
  return {
    play: () => void deck.play(),
    pause: () => deck.pause(),
    seek: (to) => deck.seek(to),
    position: () => deck.position(),
    sounds: () => audio.sounds(),
    dispose: () => deck.dispose(),
  };
}
