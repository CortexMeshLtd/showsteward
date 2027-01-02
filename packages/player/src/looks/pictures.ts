/**
 * Pictures for looks (decision 72, S-O34): Twitch's in chat, and a track's cover. A look's closed frame may load nothing but its own files, so the
 * overlay page fetches each emote, badge, cheermote and cover from the Core's own server (never from an address a message holds)
 * and hands the frame its bytes, as it does the theme's fonts. One of these serves every frame on the page.
 *
 * Bounded in every way, as the messages are anybody's: a few at once, a limit on how many wait, on each one's size and time,
 * and on how much is kept. A picture is known by its first bytes, whatever the answer calls it. One that couldn't be had is
 * asked for again a minute later at the earliest; the message shows its words meanwhile (LookPiece).
 *
 * A cover is as large as the music library keeps it, which is more than a frame takes, so it is made to fit here first.
 */
import { LOOK_PICTURE_LIMITS, type LOOK_PICTURE_TYPES } from "@showsteward/protocol";
import type { TimerHandle, Timers } from "../ports.js";

export const PICTURES = {
  atOnce: 6,
  waiting: 300,
  /** A cover before it is made to fit, in bytes. */
  coverBytes: 8 * 1024 * 1024,
  /** Asking for one, reading all of it and making it fit. */
  timeMs: 10_000,
  againMs: 60_000,
  kept: 400,
  bytesKept: 32 * 1024 * 1024,
} as const;

export interface LookPictures {
  /** The picture, if it is here already. Else it is fetched and `later` hears once: null when it can't be had now. */
  get(path: string, later: (picture: Blob | null) => void): Blob | null;
  /** A file of the streamer's own, of any size the media library takes; not kept here. Null when it can't be had. */
  own(path: string): Promise<OwnPicture | null>;
}
/** `density`: how many of its dots are one px of the file it was made of. */
export interface OwnPicture {
  readonly blob: Blob;
  readonly density?: number;
}

/** What it is by its own first bytes; null for anything that isn't handed on, such as an SVG or a page. */
export function pictureType(bytes: Uint8Array): (typeof LOOK_PICTURE_TYPES)[number] | null {
  const starts = (at: number, text: string) => [...text].every((letter, i) => bytes[at + i] === letter.charCodeAt(0));
  if (starts(0, "\x89PNG\r\n\x1a\n")) return "image/png";
  if (starts(0, "GIF87a") || starts(0, "GIF89a")) return "image/gif";
  if (starts(0, "RIFF") && starts(8, "WEBP")) return "image/webp";
  return starts(0, "\xff\xd8\xff") ? "image/jpeg" : null;
}

/** The answer, if it is what was asked for. One that isn't is let go of: left unread, the browser would keep it on its way. */
export function wanted(answer: Response): Response | null {
  if (answer.ok) return answer;
  void answer.body?.cancel().catch(() => undefined);
  return null;
}

/** The whole answer, or null as soon as it is longer than a picture may be. */
async function readAll(body: ReadableStream<Uint8Array>, most: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > most) {
      void reader.cancel().catch(() => undefined);
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

export interface LookPicturesDeps {
  readonly fetch: typeof globalThis.fetch;
  readonly timers: Timers;
  /** The picture within LOOK_PICTURE_LIMITS; null when it can't be. */
  readonly fit: (picture: Blob) => Promise<Blob | null>;
  /** An SVG as a picture of itself, so that a frame is still never given one. Null for what is no picture. */
  readonly readOwn: (file: Blob) => Promise<OwnPicture | null>;
}

export function createLookPictures({ fetch, timers, fit, readOwn }: LookPicturesDeps): LookPictures {
  const steady = (): number => timers.steady?.() ?? timers.now();
  /** The one used last is last. */
  const kept = new Map<string, Blob>();
  let bytes = 0;
  /** When each that couldn't be had was asked for. */
  const missed = new Map<string, number>();
  const asked = new Map<string, ((picture: Blob | null) => void)[]>();
  const queue: string[] = [];
  let fetching = 0;

  async function load(path: string): Promise<Blob | null> {
    const stop = new AbortController();
    let timer: TimerHandle | null = null;
    // Raced as well as stopped, so one that ignores being stopped still gives up its place.
    const late = new Promise<null>((done) => {
      timer = timers.set(() => {
        stop.abort();
        done(null);
      }, PICTURES.timeMs);
    });
    const read = async (): Promise<Blob | null> => {
      const answer = wanted(await fetch(path, { signal: stop.signal, redirect: "error" }));
      if (!answer?.body) return null;
      const cover = path.startsWith("/music-art/");
      const all = await readAll(answer.body, cover ? PICTURES.coverBytes : LOOK_PICTURE_LIMITS.bytes);
      const type = all && pictureType(all);
      if (!all || !type) return null;
      const picture = new Blob([all], { type });
      return cover ? await fit(picture) : picture;
    };
    try {
      return await Promise.race([read().catch(() => null), late]);
    } finally {
      if (timer !== null) timers.clear(timer);
    }
  }

  function keep(path: string, picture: Blob): void {
    kept.set(path, picture);
    bytes += picture.size;
    for (const [oldest, { size }] of kept) {
      if (kept.size <= PICTURES.kept && bytes <= PICTURES.bytesKept) break;
      kept.delete(oldest);
      bytes -= size;
    }
  }

  function next(): void {
    while (fetching < PICTURES.atOnce && queue.length > 0) {
      const path = queue.shift()!;
      fetching++;
      void load(path).then((picture) => {
        fetching--;
        const waiting = asked.get(path) ?? [];
        asked.delete(path);
        if (picture) keep(path, picture);
        else {
          missed.delete(path);
          missed.set(path, steady());
          if (missed.size > PICTURES.kept) missed.delete(missed.keys().next().value!);
        }
        for (const say of waiting) say(picture);
        next();
      });
    }
  }

  return {
    async own(path) {
      try {
        const answer = wanted(await fetch(path, { redirect: "error" }));
        if (!answer?.body) return null;
        const all = await readAll(answer.body, LOOK_PICTURE_LIMITS.own.bytes);
        if (!all) return null;
        const type = pictureType(all);
        return await readOwn(new Blob([all], { type: type ?? "image/svg+xml" }));
      } catch {
        return null;
      }
    },
    get(path, later) {
      const here = kept.get(path);
      if (here) {
        kept.delete(path);
        kept.set(path, here);
        return here;
      }
      const waiting = asked.get(path);
      if (waiting) {
        waiting.push(later);
        return null;
      }
      const at = missed.get(path);
      if ((at !== undefined && steady() - at < PICTURES.againMs) || queue.length >= PICTURES.waiting) {
        later(null);
        return null;
      }
      asked.set(path, [later]);
      queue.push(path);
      next();
      return null;
    },
  };
}
