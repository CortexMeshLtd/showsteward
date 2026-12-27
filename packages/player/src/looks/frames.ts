/**
 * The browser's part of widgets' own looks: the closed frame, its port, the fonts and style it is given. Thin, like
 * browser.ts; checked in a real browser (apps/desktop/src/renderer/overlays/widget-look-frame.int.test.ts).
 *
 * The frame is sandboxed without an origin, and its page's policy lets one script of ShowSteward's run and nothing be
 * asked for but the look's own files. So the theme's fonts, which are the overlay page's, are read here and handed over, and
 * so are Twitch's pictures for a look that holds a chat message and a track's cover for a now playing one (pictures.ts).
 */
import {
  builtInFont,
  LOOK_HELLO,
  LOOK_LIMITS,
  LOOK_PICTURE_LIMITS,
  type LookFont,
  type LookFromFrame,
  type LookState,
  type LookToFrame,
} from "@showsteward/protocol";
import type { TimerHandle, Timers, Visibility } from "../ports.js";
import { createAnswers } from "./answers.js";
import { countFrames, type FrameCount } from "./count-frames.js";
import type { LookFrames, LookMeasured, OpenLook, OpenLookHandlers } from "./looks.js";
import { createLookPictures } from "./pictures.js";
import { fitPicture } from "./fit-picture.js";

/** One that seems too slow is tried again, as the PC may only have been busy: the quickest of these counts. */
const TRIES = 3;
const TRY_AGAIN_MS = 250;
/** After looks were closed for silence: one that hasn't loaded by now is in the process that is going, and is opened again. */
const LOADED_MS = 1_500;

const isMessage = (data: unknown): data is LookFromFrame => typeof data === "object" && data !== null && typeof (data as { kind?: unknown }).kind === "string";

/** The fonts of this page's own in a font list, and where their files are. */
function fontFiles(list: string): { family: string; url: string; weight?: string }[] {
  const names = new Set([...list.matchAll(/ss-builtin-nunito|ss-builtin-bungee|ss-font-[\w-]+/g)].map((m) => m[0]));
  return [...names].flatMap((family) => {
    if (family === "ss-builtin-nunito") return [{ family, url: "/assets/nunito.ttf", weight: "200 1000" }];
    const asset = family === "ss-builtin-bungee" ? builtInFont("bungee")?.asset : family.slice("ss-font-".length);
    return asset ? [{ family, url: `/assets/${encodeURIComponent(asset)}` }] : [];
  });
}

type Read = (name: string) => string;
/** The background of one part of a theme of the streamer's own, with its opacity in its colours. */
function ownCard(read: Read, part: "widgets" | "chat" | "np" | "alerts"): string {
  const share = Math.round(Math.min(1, Math.max(0, Number(read(`--ss-own-${part}-bg-opacity`) || 1))) * 255)
    .toString(16)
    .padStart(2, "0");
  // A picture is the overlay page's to load, not the frame's: the part's plain colour stands in.
  const fill = read(`--ss-own-${part}-bg`);
  return (fill.includes("url(") ? read(`--ss-own-${part}-colour`) : fill).replace(/#[0-9a-f]{6}\b/gi, (hex) => hex + share);
}

type Edges = Pick<LookState["style"], "--ss-border" | "--ss-corners" | "--ss-shadow" | "--ss-text-shadow">;
/** The edges of a card: those of one part of a theme of the streamer's own, or Marquee's in the accent colour. */
const edges = (read: Read, part: "widgets" | "chat" | "np" | "alerts" | null, accent: string): Edges => ({
  "--ss-border": part ? read(`--ss-own-${part}-border`) : `4px solid ${accent}`,
  "--ss-corners": part ? read(`--ss-own-${part}-radius`) : "21px",
  "--ss-shadow": part ? read(`--ss-own-${part}-shadow`) : `0 0 46px color-mix(in srgb, ${accent} 45%, transparent)`,
  "--ss-text-shadow": part ? read(`--ss-own-${part}-text-shadow`) : "none",
});

/** S-O33 "Easy settings": what is being tried in the Studio's preview, the font as a list. */
interface Tried {
  readonly accent?: string | undefined;
  readonly font?: string | undefined;
  readonly size?: number | undefined;
}

/** A chat look's: the theme's Chat part, as the built-in chat has it (player.css .ss-chat). */
const chatStyle = (read: Read, themed: boolean, own: Parameters<LookFrames["style"]>[1], trial: Tried): LookState["style"] => ({
  "--ss-accent": trial.accent ?? read("--ss-chat-accent"),
  "--ss-font": trial.font || read("--ss-chat-font"),
  "--ss-card": themed ? ownCard(read, "chat") : read("--ss-chat-line-bg"),
  "--ss-card-text": read("--ss-chat-fg"),
  "--ss-size": String(trial.size ?? own.size ?? (themed ? Number(read("--ss-own-chat-scale")) || 1 : 1)),
  "--ss-align": own.align,
  ...edges(read, themed ? "chat" : null, read("--ss-chat-accent")),
});

/** An alert's look: the theme's Alerts part, as the built-in cards have it (player.css, "ss-theme-card"). */
const alertStyle = (read: Read, themed: boolean, align: string, trial: Tried): LookState["style"] => ({
  "--ss-accent": trial.accent ?? (themed ? read("--ss-own-alerts-accent") : read("--ss-accent")),
  "--ss-font": trial.font || (themed ? read("--ss-own-alerts-font") : read("--ss-font")),
  "--ss-card": themed ? ownCard(read, "alerts") : read("--ss-card-bg"),
  "--ss-card-text": themed ? read("--ss-own-alerts-fg") : read("--ss-card-fg"),
  "--ss-size": String(trial.size ?? (themed ? Number(read("--ss-own-alerts-scale")) || 1 : 1)),
  "--ss-align": align,
  ...edges(read, themed ? "alerts" : null, read("--ss-accent")),
});

/** The pictures named in what a look is told. */
function picturesIn({ pieces, lists }: Pick<LookState, "pieces" | "lists">): Set<string> {
  const names = new Set<string>();
  for (const { pieces: own = {} } of [{ pieces }, ...Object.values(lists).flat()])
    for (const list of Object.values(own)) for (const piece of list) if (typeof piece !== "string" && piece.picture !== undefined) names.add(piece.picture);
  return names;
}

export function domLookFrames(win: Window, visibility: Pick<Visibility, "visible">, timers: Timers): LookFrames {
  const pictures = createLookPictures({ fetch: (...asked) => win.fetch(...asked), timers, fit: (picture) => fitPicture(win, picture) });
  const answers = createAnswers(timers);
  const fonts = new Map<string, Promise<ArrayBuffer | null>>();
  const fontBytes = (url: string): Promise<ArrayBuffer | null> => {
    let bytes = fonts.get(url);
    if (!bytes) {
      bytes = win.fetch(url).then(
        (r) => (r.ok ? r.arrayBuffer() : null),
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

  function open(container: HTMLElement, url: string, first: () => LookState, handlers: OpenLookHandlers): OpenLook {
    const make = (): HTMLIFrameElement => {
      const made = container.ownerDocument.createElement("iframe");
      made.className = "ss-look";
      // No allow-same-origin: it must never be this page, or reach it.
      made.setAttribute("sandbox", "allow-scripts");
      made.setAttribute("referrerpolicy", "no-referrer");
      made.setAttribute("aria-hidden", "true");
      made.tabIndex = -1;
      made.src = url;
      made.addEventListener("load", () => made === frame && loaded());
      return made;
    };
    let frame = make();
    let loading: TimerHandle | null = null;
    const stopLoading = (): void => {
      if (loading !== null) timers.clear(loading);
      loading = null;
    };
    const load = (): void => {
      if (closed) return;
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
    const trying = new Map<number, (blank: boolean) => void>();
    const asking = answers.watch({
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

    /** What the frame has of Twitch's pictures, and their sizes; the one used last is last. */
    const given = new Map<string, number>();
    let givenBytes = 0;
    const asked = new Set<string>();
    let latest: LookState | null = null;
    const hand = (name: string, picture: Blob, inUse: ReadonlySet<string>) => {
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
      for (const name of inUse) {
        const size = given.get(name);
        if (size !== undefined) {
          given.delete(name);
          given.set(name, size);
        } else if (!asked.has(name)) {
          asked.add(name);
          const here = pictures.get(name, (picture) => {
            asked.delete(name);
            // Its message may have gone meanwhile; the page has the picture for the next one.
            const now = !closed && latest ? picturesIn(latest) : null;
            if (picture && now?.has(name)) hand(name, picture, now);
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
      const wanted = fontFiles(state.style["--ss-font"] ?? "").filter((f) => !fontsSent.has(f.url));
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
        if (latest) send({ ...latest, pulse: styled ? [] : latest.pulse });
      });
    };

    const loaded = () => {
      if (closed) return;
      passOn();
      // Loaded twice: it went somewhere, which nothing in it should be able to do.
      if (port) return handlers.failed("gone");
      const channel = new MessageChannel();
      port = channel.port1;
      port.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (closed || !isMessage(data)) return;
        // Far more than any look has to say, each of which this page would have to read.
        if (!asking.heard(data)) return handlers.failed("error");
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
          if (quickest <= LOOK_LIMITS.draw.mostMs || ++tries >= TRIES) measured?.({ ms: Math.round(quickest * 100) / 100 });
          else win.setTimeout(() => closed || time(), TRY_AGAIN_MS);
        } else if (data.kind === "cut")
          measured?.({ cut: Math.max(0, Math.round(Number(data.px) || 0)), ...(typeof data.blank === "boolean" ? { blank: data.blank } : {}) });
        else if (data.kind === "tried-as") {
          const done = trying.get(data.id);
          trying.delete(data.id);
          if (trying.size === 0) asking.playing(false);
          done?.(data.blank === true);
        } else if (data.kind === "unseen") handlers.unseen?.();
      };
      // To any origin, because the frame has none: only a page from /look/ can be in it (the overlay page's own policy).
      frame.contentWindow?.postMessage(LOOK_HELLO, "*", [channel.port2]);
      send(first());
    };
    load();

    return {
      send,
      play(play) {
        // Its theme's font has been handed over since it was made ready; one changed since comes as soon as it is read.
        latest = play.state;
        styled = play.state.style;
        tell({ kind: "play", play });
        asking.playing(!play.held);
        for (const { url: file, ...font } of fontFiles(play.state.style["--ss-font"] ?? "")) {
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

  /** One of the page's own font lists (player.css), as a stage with it picked would have. */
  const fontList = (container: HTMLElement, font: string): string => {
    const probe = container.ownerDocument.createElement("div");
    probe.className = "ss-stage";
    probe.dataset.font = font;
    probe.hidden = true;
    container.append(probe);
    const list = win.getComputedStyle(probe).getPropertyValue("--ss-theme-font").trim();
    probe.remove();
    return list;
  };

  return {
    open,
    style(container, own, trial) {
      const style = win.getComputedStyle(container);
      const read = (name: string) => style.getPropertyValue(name).trim();
      const font = trial?.font && fontList(container, trial.font);
      if (own.part === "alerts") return alertStyle(read, container.closest("[data-own-theme]") !== null, own.align, { ...trial, font });
      if (own.part === "chat") return chatStyle(read, container.closest("[data-own-theme]") !== null, own, { ...trial, font });
      // A theme of the streamer's own (decision 37) has its Widgets part on the stage; else the look's own colours. The now
      // playing card can be in another theme than the stage's, and then has it on itself.
      const part = own.part === "now-playing" ? "np" : "widgets";
      const accent = read(`--ss-own-${part}-accent`);
      const themed =
        accent !== "" && (container.dataset.themed === undefined ? container.closest("[data-own-theme]") !== null : "ownTheme" in container.dataset);
      const card = ownCard(read, part);
      return {
        "--ss-accent": trial?.accent ?? (themed ? accent : read("--ss-accent")),
        "--ss-font": font || (themed ? read(`--ss-own-${part}-font`) : read("--ss-font")),
        "--ss-card": themed ? card : read("--ss-card-bg"),
        "--ss-card-text": own.colour ?? (themed ? read(`--ss-own-${part}-fg`) : read("--ss-card-fg")),
        "--ss-size": String(trial?.size ?? own.size ?? (themed ? Number(read(`--ss-own-${part}-scale`)) || 1 : 1)),
        "--ss-align": own.align,
        ...edges(read, themed ? part : null, read("--ss-accent")),
      };
    },
    countPage: (ms, done) => void countFrames(win, ms, done),
    visible: () => visibility.visible(),
  };
}
