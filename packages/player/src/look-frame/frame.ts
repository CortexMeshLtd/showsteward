/**
 * The one script inside a widget's own look (decision 72), bundled as `look.js` beside the overlay page's own files and the
 * only one the frame's policy lets run (packages/core/src/overlay-server/look-page.ts). It takes OBS's own controls away,
 * builds the look from the data block in its page, and writes in the values the overlay page sends through a port.
 *
 * It keeps no script of the author's: a look is HTML and CSS only. Nothing here asks for anything but the look's own
 * pictures and fonts, and it knows nothing of the feed.
 */
import {
  LOOK_HELLO,
  lookHasPictures,
  lookIsPlayed,
  type LookDocument,
  type LookFont,
  type LookFromFrame,
  type LookPlay,
  type LookToFrame,
} from "@showsteward/protocol/widget-look-rules";
import { countFrames, touching } from "../looks/count-frames.js";
import { cutOff, type Leaving } from "./cut-off.js";
import { BASE_CSS, drawsTooMuch, oneMore, readLook, setVars } from "./build.js";
import { MOVES_ITSELF, playedCss } from "./moments.js";
import { createFramePictures, PICTURE_CSS } from "./pictures.js";
import { alertSeen, watchSeen } from "./seen.js";
import { createSmooth } from "./smooth.js";
import { createView } from "./view.js";

// Before anything else. OBS puts its controls (start and stop streaming, change scene) in every frame, closed ones too.
try {
  delete (window as { obsstudio?: unknown }).obsstudio;
} catch {
  // Covered over below.
}
try {
  Object.defineProperty(window, "obsstudio", { value: undefined, writable: false, configurable: false });
} catch {
  // It can't be taken away. Nothing of the author's runs here, which is what keeps it safe.
}

/** After a change, when it has been laid out and when most animations are over. */
const LOOK_AT_MS = [60, 1_100] as const;
/** Only once they are over for these: a message, an event or a track that slides in starts outside the box. */
const SLIDES_IN: ReadonlySet<LookDocument["type"]> = new Set(["chat", "event-list", "now-playing"]);
/** Where in an alert its words are looked for when it is only tried: seen at one of these is enough. */
const TRIED_AT = [1 / 2, 2 / 5, 1 / 3] as const;
/** Between two looks at whether it has a size yet. */
const SIZE_MS = 50;

function start(port: MessagePort): void {
  const say = (message: LookFromFrame) => port.postMessage(message);
  const failed = (file?: string) => say({ kind: "failed", ...(file === undefined ? { why: "error" } : { why: "file", file }) });
  window.addEventListener("error", () => failed());
  window.addEventListener("unhandledrejection", () => failed());

  const look = JSON.parse(document.getElementById("look")?.textContent ?? "") as LookDocument;
  const root = document.documentElement;
  const { body } = document;

  for (const css of [BASE_CSS + (lookHasPictures(look.type) ? PICTURE_CSS : playedCss(look.type)), look.css]) {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
  }
  const content = readLook(look.html, look.files, document);
  // The checker has counted it too. One that comes to millions would hang whatever process it is in.
  if (drawsTooMuch(content, look.css)) return failed();
  const pictures = createFramePictures(document);
  const view = createView({ root, body, animations: () => document.getAnimations() }, content, {
    played: lookIsPlayed(look.type),
    pictures,
    busy: (on) => say({ kind: "busy", on }),
  });
  const { built, moments, show } = view;
  const seen = () => alertSeen(body, window, built.words);
  const watch = watchSeen(window, document, seen, () => say({ kind: "unseen" }));

  const smooth = createSmooth(window, { root, body, type: look.type, view });
  /** Its own frames, honestly counted while it moves. One that stands still costs nothing, and isn't made to. */
  const count = (id: number, ms: number) => {
    const moves = body.querySelector(MOVES_ITSELF) !== null || document.getAnimations().some((a) => a.playState === "running");
    const touch = moves ? touching(document) : undefined;
    countFrames(
      window,
      ms,
      (counted) => {
        touch?.remove();
        say({ kind: "counted", id, frames: counted.frames, ms: counted.ms });
      },
      touch?.next,
    );
  };

  const files = loadFiles(look.files);
  let ready = false;
  const addFont = async ({ family, bytes, weight, style, range }: LookFont) => {
    const face = await new FontFace(family, bytes, {
      ...(weight ? { weight } : {}),
      ...(style ? { style } : {}),
      ...(range ? { unicodeRange: range } : {}),
    }).load();
    document.fonts.add(face);
  };

  let saying = "";
  let looking: number[] = [];
  /** Older messages leave a chat box at the far end from the newest. */
  const leaving = (): Leaving | undefined => {
    if (look.type === "end-credits") return { by: "both", newest: null };
    const last = view.last();
    const messages = last?.lists.message;
    if (!last || !messages) return undefined;
    const top = last.newest === "top";
    const newest = messages.at(top ? 0 : -1);
    return { by: top ? "bottom" : "top", newest: newest ? built.item("message", newest.key) : null };
  };
  /** Says how much the frame cuts off, once a change has settled. */
  const sayCut = () => {
    for (const timer of looking) window.clearTimeout(timer);
    looking = (SLIDES_IN.has(look.type) ? LOOK_AT_MS.slice(-1) : LOOK_AT_MS).map((ms) =>
      window.setTimeout(() => {
        // Asked again once that is over.
        if (smooth.busy()) return;
        const { px, blank } = moments?.halfWay(() => ({ px: cutOff(body, window).px, blank: !seen() })) ?? cutOff(body, window, leaving());
        // An alert's between two alerts isn't drawn at all.
        if (moments && !view.moment()) return;
        const now = `${px} ${blank}`;
        if (now !== saying) say({ kind: "cut", px, ...(moments ? { blank } : {}) });
        saying = now;
      }, ms),
    );
  };
  let measuring = false;

  /** Lays a whole alert out, moment by moment, and says whether its words are seen in the middle of it. */
  const tryAs = (id: number, play: LookPlay): void => {
    if (!moments) return;
    // One that has only just been opened may have no size yet, and then nothing is laid out as it would be. It is looked for:
    // a frame that is out of sight may never be told that it has one.
    const later = (): void => {
      window.setTimeout(() => {
        // Nobody has just asked it anything, so it says that it is at work itself.
        say({ kind: "busy", on: true });
        tryAs(id, play);
        say({ kind: "busy", on: false });
      }, SIZE_MS);
    };
    if (window.innerWidth === 0 || window.innerHeight === 0) return later();
    show(play.state, true);
    const { lengthMs, inMs, outMs } = play;
    for (const at of [inMs / 2, lengthMs - outMs / 2]) {
      moments.play(play, at, true);
      void body.offsetHeight;
    }
    const found = TRIED_AT.some((share) => {
      moments.play(play, lengthMs * share, true);
      return seen();
    });
    // The window can have a size and nothing in it be laid out, while the frame isn't displayed on its page: then the page has
    // no box though its own CSS doesn't hide it.
    if (!found && root.getClientRects().length === 0 && getComputedStyle(root).display !== "none") return later();
    say({ kind: "tried-as", id, blank: !found });
  };

  /** S-O33's Checks: how long one change takes to write in and lay out, on average. */
  const tryOut = (changes: number) => {
    const last = view.last();
    if (!last) return;
    const { texts, vars } = last;
    const from = performance.now();
    for (let i = 0; i < changes; i++) {
      built.set({ ...last, texts: Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, `${v} ${i}`])), lists: oneMore(last.lists, i) });
      setVars(root, Object.fromEntries(Object.keys(vars).map((k) => [k, (i * 7) % 100])));
      void body.offsetHeight;
    }
    const msEach = (performance.now() - from) / changes;
    show({ ...last, pulse: [] }, true);
    built.settle();
    say({ kind: "tried", msEach });
  };

  port.onmessage = ({ data }: MessageEvent<LookToFrame>) => {
    switch (data.kind) {
      case "values":
        show(data.state);
        if (measuring) sayCut();
        if (ready) return;
        ready = true;
        // Not on a frame drawn: a page nobody sees draws none, and must be ready when they do.
        files.then(
          (missing) => (missing === null ? say({ kind: "ready" }) : failed(missing)),
          () => failed(),
        );
        return;
      case "play":
        smooth.stop();
        view.play(data.play);
        if (data.play.held) watch.stop();
        else watch.begin(data.play, data.play.at);
        if (measuring) sayCut();
        return;
      case "seek":
        // Only the Studio's time line does this, and there nobody waits for the words.
        watch.stop();
        smooth.stop();
        moments?.seek(data.at, data.held);
        return;
      case "leave":
        watch.stop();
        smooth.stop();
        moments?.leave();
        return;
      case "rest":
        watch.stop();
        smooth.stop();
        // Nobody's name stays in a frame that waits.
        view.rest();
        return;
      case "font":
        // One that can't be read leaves the next in the list.
        addFont(data.font)
          .then(() => view.fit())
          .catch(() => undefined);
        return;
      case "picture":
        pictures.add(data.picture, data.blob);
        return;
      case "forget":
        pictures.forget(data.pictures);
        return;
      case "count":
        count(data.id, data.ms);
        return;
      case "move":
        smooth.measure((moves) => {
          say({ kind: "moved", moves });
          if (measuring) sayCut();
        });
        return;
      case "try":
        tryOut(data.changes);
        measuring = true;
        sayCut();
        return;
      case "try-as":
        smooth.stop();
        tryAs(data.id, data.play);
        return;
      case "there":
        void body.offsetHeight;
        say({ kind: "here", id: data.id });
        return;
    }
  };
}

/** Loads every picture and font the look uses, so it is never shown half there. Answers with the first that can't be read. */
async function loadFiles(names: readonly string[]): Promise<string | null> {
  const loads = names.map(async (name) => {
    try {
      if (/\.(?:ttf|otf|woff2)$/.test(name)) await new FontFace("ss-look-check", `url("${name}")`).load();
      else {
        const picture = new Image();
        picture.src = name;
        await picture.decode();
      }
      return null;
    } catch {
      return name;
    }
  });
  const missing = (await Promise.all(loads)).find((name) => name !== null);
  if (missing !== undefined) return missing;
  await Promise.allSettled([...document.fonts].map((face) => face.load()));
  return null;
}

window.addEventListener("message", function hello(event) {
  const [port] = event.ports;
  if (event.source !== window.parent || event.data !== LOOK_HELLO || !port) return;
  window.removeEventListener("message", hello);
  start(port);
});
