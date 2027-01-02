/**
 * Run in every page: a sound or a video it plays lasts as long as it does by the scenario's clock, and nothing of it is heard. What is
 * playing now, by where its file is, is in `showstewardPlays`.
 */
export function playsInPage(): void {
  interface Media {
    readonly duration: number;
    readonly currentTime: number;
    readonly src: string;
    dispatchEvent(event: unknown): void;
    addEventListener(what: string, heard: () => void, options: { once: true }): void;
  }
  const page = globalThis as unknown as {
    HTMLMediaElement: { prototype: { play: (this: Media) => Promise<void>; pause: (this: Media) => void } };
    Event: new (what: string) => unknown;
    showstewardPlays: () => string[];
    setTimeout: (run: () => void, ms: number) => number;
    clearTimeout: (id: number | undefined) => void;
  };
  const { prototype } = page.HTMLMediaElement;
  const playing = new Map<Media, number | undefined>();
  const stops = (media: Media): boolean => {
    page.clearTimeout(playing.get(media));
    return playing.delete(media);
  };
  page.showstewardPlays = () => [...playing.keys()].map(({ src }) => src);
  Object.defineProperty(prototype, "paused", {
    configurable: true,
    get(this: Media) {
      return !playing.has(this);
    },
  });
  prototype.play = function () {
    if (playing.has(this)) return Promise.resolve();
    const lasts = (): void => {
      const left = (this.duration - this.currentTime) * 1_000;
      const over = (): void => void (stops(this) && this.dispatchEvent(new page.Event("ended")));
      playing.set(this, Number.isFinite(left) ? page.setTimeout(over, Math.max(0, left)) : undefined);
    };
    lasts();
    // How long it is comes with its file.
    if (!Number.isFinite(this.duration)) this.addEventListener("loadedmetadata", () => playing.has(this) && lasts(), { once: true });
    this.dispatchEvent(new page.Event("playing"));
    return Promise.resolve();
  };
  prototype.pause = function () {
    if (stops(this)) this.dispatchEvent(new page.Event("pause"));
  };
}
