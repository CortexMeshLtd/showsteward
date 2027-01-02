/**
 * The browser's part of widgets' own looks: the closed frame, its port, and the fonts it is given. Thin, like
 * browser.ts; checked in a real browser (apps/desktop/src/renderer/overlays/widget-look-frame.int.test.ts).
 *
 * The frame is sandboxed without an origin, and its page's policy lets one script of ShowSteward's run and nothing be
 * asked for but the look's own files. So the theme's fonts, which are the overlay page's, are read here and handed over, and
 * so are the pictures it shows: Twitch's, a track's cover, the image widget's own (pictures.ts).
 *
 * A look with a video in it (lookHasVideo) is drawn by the same code, run by this page in a frame that may run no script at
 * all (closed-frame.ts): the video is the one this page plays, so it has to be put in there by this page.
 */
import {
  isLookType,
  LOOK_CAUSE_NAME,
  LOOK_CAUSES,
  LOOK_HELLO,
  LOOK_LIMITS,
  LOOK_PICTURE_LIMITS,
  lookHasVideo,
  ownFontAlias,
  themeFontAlias,
  themeFontsIn,
  type LookDocument,
  type LookFont,
  type LookFromFrame,
  type LookMoves,
  type LookState,
  type LookToFrame,
} from "@showsteward/protocol";
import { withFiles } from "../look-frame/build.js";
import { driveLook } from "../look-frame/drive.js";
import type { LookView } from "../look-frame/view.js";
import type { TimerHandle, Timers, Visibility } from "../ports.js";
import { createAnswers } from "./answers.js";
import { closedFrameElement, openClosedFrame, withClocksOf } from "./closed-frame.js";
import { countFrames, touching, type FrameCount } from "./count-frames.js";
import { SAMPLE_PICTURE, assetAddress, styleOf } from "./drawings.js";
import type { LookFrames, LookMeasured, OpenLook, OpenLookHandlers } from "./looks.js";
import { createLookPictures, wanted } from "./pictures.js";
import { fitPicture, readOwnPicture } from "./fit-picture.js";

/** One that seems too slow is tried again, as the PC may only have been busy: the quickest of these counts. */
const TRIES = 3;
const TRY_AGAIN_MS = 250;
/** After looks were closed for silence: one that hasn't loaded by now is in the process that is going, and is opened again. */
const LOADED_MS = 1_500;

const isMessage = (data: unknown): data is LookFromFrame => typeof data === "object" && data !== null && typeof (data as { kind?: unknown }).kind === "string";

/** What a frame says of how it moves, as numbers and names and nothing else. */
function movesOf(said: unknown): LookMoves | null {
  if (typeof said !== "object" || said === null) return null;
  const { fps, still, cause } = said as { fps?: unknown; still?: unknown; cause?: { what?: unknown; on?: unknown } };
  const rate = (value: unknown): number => Math.min(1_000, Math.max(0, Number(value) || 0));
  const what = LOOK_CAUSES.find((known) => known === cause?.what);
  const on = cause?.on;
  return { fps: rate(fps), still: rate(still), ...(what && typeof on === "string" && LOOK_CAUSE_NAME.test(on) ? { cause: { what, on } } : {}) };
}

/** The fonts named in a look's style, whichever setting they are in, and where their files are: ShowSteward's own, and a file of the theme's. */
function fontFiles(style: LookState["style"]): (Omit<LookFont, "bytes"> & { readonly url: string })[] {
  const said = Object.values(style).join();
  const own = new Set([...said.matchAll(/"ss-font-([^"]+)"/g)].map((m) => m[1]!));
  return [
    ...themeFontsIn(said).flatMap(({ id, files }) => files.map(({ asset, ...face }) => ({ family: themeFontAlias(id), url: assetAddress(asset), ...face }))),
    ...[...own].map((asset) => ({ family: ownFontAlias(asset), url: assetAddress(asset) })),
  ];
}

/** The look in its own page, as data (look-page.ts lookHtml). */
export async function readLookPage(win: Window, url: string): Promise<LookDocument | null> {
  const answer = wanted(await win.fetch(url, { redirect: "error" }));
  if (!answer) return null;
  const { DOMParser } = win as Window & typeof globalThis;
  const data = new DOMParser().parseFromString(await answer.text(), "text/html").getElementById("look")?.textContent;
  return data ? (JSON.parse(data) as LookDocument) : null;
}

/** Where a look's page may load from, when it is this page that draws it: its own folder, the media library, and the previews' picture. */
const mayLoad = (base: string) => {
  const { origin } = new URL(base);
  return { pictures: `${base} ${origin}/assets/ ${origin}${SAMPLE_PICTURE}`, media: `${origin}/assets/`, fonts: base };
};

/** The pictures named in what a look is told, and whether each is the streamer's own file. */
function picturesIn({ pieces, lists }: Pick<LookState, "pieces" | "lists">): Map<string, boolean> {
  const names = new Map<string, boolean>();
  for (const { pieces: own = {} } of [{ pieces }, ...Object.values(lists).flat()])
    for (const list of Object.values(own))
      for (const piece of list) if (typeof piece !== "string" && piece.picture !== undefined && !piece.channel) names.set(piece.picture, piece.own === true);
  return names;
}

export function domLookFrames(win: Window, visibility: Pick<Visibility, "visible">, timers: Timers): LookFrames {
  const pictures = createLookPictures({
    fetch: (...asked) => win.fetch(...asked),
    timers,
    fit: (picture) => fitPicture(win, picture),
    readOwn: (blob) => readOwnPicture(win, blob),
  });
  const answers = createAnswers(timers);
  /** Those this page draws itself aren't in the others' process. */
  const ownAnswers = createAnswers(timers);
  const fonts = new Map<string, Promise<ArrayBuffer | null>>();
  const fontBytes = (url: string): Promise<ArrayBuffer | null> => {
    let bytes = fonts.get(url);
    if (!bytes) {
      bytes = win.fetch(url).then(
        (r) => wanted(r)?.arrayBuffer() ?? null,
        () => null,
      );
      fonts.set(url, bytes);
      // One that wasn't there is asked for again with the next look.
      void bytes.then((b) => b === null && fonts.delete(url));
    }
    return bytes;
  };

  /**
   * After a look has hung, its process goes only once no frame is in it, and a frame opened meanwhile lands in it and never
   * loads. So for a while they are opened one at a time, each again and again until it has loaded: two at once would keep it.
   */
  let turnOf: (() => void) | null = null;
  const inLine = new Set<() => void>();

  function open(container: HTMLElement, url: string, first: () => LookState, handlers: OpenLookHandlers, type = ""): OpenLook {
    /** It has a video of this page's in it. */
    const closedOff = isLookType(type) && lookHasVideo(type);
    let view: LookView | null = null;
    const make = (): HTMLIFrameElement => {
      if (closedOff) return closedFrameElement(container.ownerDocument, "ss-look");
      const made = container.ownerDocument.createElement("iframe");
      made.className = "ss-look";
      // No allow-same-origin: it must never be this page, or reach it.
      made.setAttribute("sandbox", "allow-scripts");
      made.setAttribute("referrerpolicy", "no-referrer");
      made.setAttribute("aria-hidden", "true");
      made.tabIndex = -1;
      made.src = url;
      made.addEventListener("load", () => {
        if (made !== frame) return;
        // To any origin, because the frame has none: only a page from /look/ can be in it (the overlay page's own policy).
        loaded((port) => made.contentWindow?.postMessage(LOOK_HELLO, "*", [port]));
      });
      return made;
    };
    let frame = make();
    let loading: TimerHandle | null = null;
    const stopLoading = (): void => {
      if (loading !== null) timers.clear(loading);
      loading = null;
    };
    /** This page draws it: it is read, and its page written and driven from here. */
    const drawHere = async (): Promise<void> => {
      container.append(frame);
      const look = await readLookPage(win, url);
      if (closed) return;
      if (!look || !frame.isConnected) return handlers.failed("gone");
      const base = new URL(url, container.ownerDocument.baseURI).href;
      const files = new Map(look.files.map((name) => [name, base + name] as const));
      const { doc, win: inside } = openClosedFrame(frame, mayLoad(base));
      loaded((port) => {
        view = driveLook(port, look, {
          doc,
          win: withClocksOf(inside, win),
          at: { file: (name) => files.get(name) ?? null, css: (text) => withFiles(text, files) },
        });
      });
    };
    const load = (): void => {
      if (closed) return;
      if (closedOff) return void drawHere().catch(() => closed || handlers.failed("error"));
      const alone = answers.shaken();
      if (alone && turnOf !== null && turnOf !== load) {
        inLine.add(load);
        return;
      }
      container.append(frame);
      if (!alone) return;
      turnOf = load;
      loading = timers.set(() => {
        loading = null;
        if (closed || port) return;
        frame.remove();
        frame = make();
        load();
      }, LOADED_MS);
    };
    /** Loaded, or never will be: the next one's turn. */
    const passOn = (): void => {
      stopLoading();
      inLine.delete(load);
      if (turnOf !== load) return;
      turnOf = null;
      const [next] = inLine;
      if (next) inLine.delete(next);
      next?.();
    };

    let port: MessagePort | null = null;
    let closed = false;
    let ready = false;
    let counts = 0;
    const counting = new Map<number, (count: FrameCount | null) => void>();
    const fontsSent = new Set<string>();
    let measured: ((part: LookMeasured) => void) | null = null;
    let quickest = Infinity;
    let tries = 0;
    const post = (message: LookToFrame) => port?.postMessage(message);
    const trying = new Map<number, (blank: boolean, never: boolean) => void>();
    const asking = (closedOff ? ownAnswers : answers).watch({
      look: url,
      ask: (id) => post({ kind: "there", id }),
      late: (on) => closed || handlers.late(on),
      silent: (how) => closed || handlers.failed(how),
    });
    /** Anything that has it draw. */
    const tell = (message: LookToFrame): void => {
      if (port) asking.tell(() => post(message));
    };
    /** S-O33's Checks: its time for many changes in a row. */
    const time = () => {
      asking.time(() => post({ kind: "try", changes: LOOK_LIMITS.draw.changes }));
    };

    /** And how smoothly it moves, once nothing has been asked of it for a while. */
    const timeMoves = (ms: number) => {
      win.setTimeout(() => closed || asking.time(() => post({ kind: "move" })), ms);
    };

    /** What the frame has of Twitch's pictures, and their sizes; the one used last is last. */
    const given = new Map<string, number>();
    let givenBytes = 0;
    const asked = new Set<string>();
    let latest: LookState | null = null;
    /** The streamer's own file, one at a time: the one before it goes. */
    let ownPicture: string | null = null;
    const handOwn = (name: string): void => {
      if (ownPicture === name) return;
      if (ownPicture !== null) post({ kind: "forget", pictures: [ownPicture] });
      ownPicture = name;
      void pictures.own(name).then((picture) => {
        if (closed || ownPicture !== name) return;
        if (picture) post({ kind: "picture", picture: name, own: true, ...picture });
        else post({ kind: "no-picture", picture: name });
      });
    };
    const hand = (name: string, picture: Blob, inUse: ReadonlyMap<string, boolean>) => {
      const over = () => given.size >= LOOK_PICTURE_LIMITS.inFrame || givenBytes + picture.size > LOOK_PICTURE_LIMITS.bytesInFrame;
      const gone: string[] = [];
      for (const [old, size] of given) {
        if (!over()) break;
        if (inUse.has(old)) continue;
        given.delete(old);
        givenBytes -= size;
        gone.push(old);
      }
      if (gone.length > 0) post({ kind: "forget", pictures: gone });
      // Every one it has is on show: this one stays as its words.
      if (over()) return;
      given.set(name, picture.size);
      givenBytes += picture.size;
      post({ kind: "picture", picture: name, blob: picture });
    };
    const handPictures = (state: LookState) => {
      const inUse = picturesIn(state);
      for (const [name, own] of inUse) {
        const size = given.get(name);
        if (own) handOwn(name);
        else if (size !== undefined) {
          given.delete(name);
          given.set(name, size);
        } else if (!asked.has(name)) {
          asked.add(name);
          const here = pictures.get(name, (picture) => {
            asked.delete(name);
            // Its message may have gone meanwhile; the page has the picture for the next one.
            const now = !closed && latest ? picturesIn(latest) : null;
            if (picture && now?.has(name)) hand(name, picture, now);
            else if (!picture && !closed) post({ kind: "no-picture", picture: name });
          });
          if (here) {
            asked.delete(name);
            hand(name, here, inUse);
          }
        }
      }
    };
    const give = (state: LookState) => {
      handPictures(state);
      tell({ kind: "values", state });
    };

    let styled: LookState["style"] | null = null;
    /**
     * The theme's fonts go before the words that are in them, so they are never seen in another. A look on show already is
     * told the rest at once, in the style it has: a message a mod removed doesn't wait for a font.
     */
    const send = (state: LookState) => {
      if (!port) return;
      // Taken off the page by something else, which says nothing: never an empty box because of it.
      if (!frame.isConnected) return queueMicrotask(() => closed || handlers.failed("gone"));
      latest = state;
      const wanted = fontFiles(state.style).filter((f) => !fontsSent.has(f.url));
      if (wanted.length === 0) {
        styled = state.style;
        return give(state);
      }
      if (styled) give({ ...state, style: styled });
      void Promise.all(wanted.map(async (f) => ({ ...f, bytes: await fontBytes(f.url) }))).then((fonts) => {
        if (closed) return;
        for (const { url: file, bytes, ...font } of fonts) {
          if (fontsSent.has(file)) continue;
          // One that isn't there is asked for again with the next look, not with every change of this one.
          fontsSent.add(file);
          if (bytes) post({ kind: "font", font: { ...font, bytes } satisfies LookFont });
        }
        // Whatever has been said since; another font it needs is waited for in its turn.
        if (!latest) return;
        const { came: _came, ...now } = latest;
        send({ ...now, pulse: styled ? [] : now.pulse });
      });
    };

    const loaded = (greet: (port: MessagePort) => void) => {
      if (closed) return;
      passOn();
      // Loaded twice: it went somewhere, which nothing in it should be able to do.
      if (port) return handlers.failed("gone");
      const channel = new MessageChannel();
      port = channel.port1;
      port.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (closed || !isMessage(data)) return;
        // Far more than any look has to say, each of which this page would have to read.
        // What it is asked for one at a time is never too much: a quick PC tries a hundred alerts in a second.
        const isAnswer = data.kind === "tried-as" && trying.has(data.id);
        if (!isAnswer && !asking.heard(data)) return handlers.failed("error");
        if (data.kind === "ready" && !ready) {
          ready = true;
          handlers.ready();
        } else if (data.kind === "failed") handlers.failed(data.why === "file" ? "file" : "error", typeof data.file === "string" ? data.file : undefined);
        else if (data.kind === "counted") {
          const done = counting.get(data.id);
          counting.delete(data.id);
          done?.({ frames: Number(data.frames) || 0, ms: Math.max(1, Number(data.ms) || 1) });
        } else if (data.kind === "tried") {
          quickest = Math.min(quickest, Math.max(0, Number(data.msEach) || 0));
          if (quickest <= LOOK_LIMITS.draw.mostMs || ++tries >= TRIES) {
            measured?.({ ms: Math.round(quickest * 100) / 100 });
            timeMoves(LOOK_LIMITS.move.afterMs);
          } else win.setTimeout(() => closed || time(), TRY_AGAIN_MS);
        } else if (data.kind === "moved") {
          const moves = movesOf(data.moves);
          if (moves) measured?.({ moves });
          // Out of sight, or it was put at another moment meanwhile.
          else timeMoves(LOOK_LIMITS.move.againMs);
        } else if (data.kind === "cut")
          measured?.({ cut: Math.max(0, Math.round(Number(data.px) || 0)), ...(typeof data.blank === "boolean" ? { blank: data.blank } : {}) });
        else if (data.kind === "tried-as") {
          const done = trying.get(data.id);
          trying.delete(data.id);
          if (trying.size === 0) asking.playing(false);
          done?.(data.blank === true, data.never === true);
        } else if (data.kind === "unseen") handlers.unseen?.();
      };
      greet(channel.port2);
      send(first());
    };
    load();

    return {
      send,
      vars: (vars) => post({ kind: "vars", vars }),
      place: (name, element) => view?.place(name, element) ?? false,
      play(play) {
        // Its theme's font has been handed over since it was made ready; one changed since comes as soon as it is read.
        latest = play.state;
        styled = play.state.style;
        tell({ kind: "play", play });
        asking.playing(!play.held);
        for (const { url: file, ...font } of fontFiles(play.state.style)) {
          if (fontsSent.has(file)) continue;
          fontsSent.add(file);
          void fontBytes(file).then((bytes) => bytes && !closed && post({ kind: "font", font: { ...font, bytes } }));
        }
      },
      seek: (at, held) => tell({ kind: "seek", at, held }),
      leave: () => tell({ kind: "leave" }),
      rest() {
        asking.playing(false);
        tell({ kind: "rest" });
      },
      tryAs(play, done) {
        const id = ++counts;
        trying.set(id, done);
        // It may wait for a size before it does it, so it is asked now and then until it has.
        asking.playing(true);
        tell({ kind: "try-as", id, play });
      },
      show(on) {
        frame.classList.toggle("is-shown", on);
        // Off: not drawn at all, so it costs nothing.
        frame.hidden = ready && !on;
        if (on) container.dataset.ownLook = "";
        else delete container.dataset.ownLook;
      },
      count(ms, done) {
        const box = frame.getBoundingClientRect();
        const seen =
          !frame.hidden && box.width > 0 && box.height > 0 && box.right > 0 && box.bottom > 0 && box.left < win.innerWidth && box.top < win.innerHeight;
        if (!port || !seen) return done(null);
        const id = ++counts;
        counting.set(id, done);
        post({ kind: "count", id, ms });
      },
      measure(done) {
        measured = done;
        time();
      },
      close() {
        if (closed) return;
        closed = true;
        passOn();
        asking.end();
        port?.close();
        counting.clear();
        trying.clear();
        frame.remove();
        if (!container.querySelector(":scope > .ss-look.is-shown")) delete container.dataset.ownLook;
      },
    };
  }

  return {
    open,
    // A picture of the theme's is the overlay page's to load, not the frame's: the part's plain colour stands in.
    style: (theme, own, trial) => styleOf(theme, own, null, trial),
    countPage(ms, done, drawing = false) {
      const touch = drawing ? touching(win.document) : undefined;
      countFrames(
        win,
        ms,
        (count) => {
          touch?.remove();
          done(count);
        },
        touch?.next,
      );
    },
    visible: () => visibility.visible(),
  };
}
