/**
 * Draws a widget's own look in a frame's page and does what the overlay page tells it: the values, an alert's moments, how
 * fast it draws. It is what the closed frame's one script does (frame.ts), and what the overlay page does itself in a frame
 * that may run none, where a video of the page's is in the look (../looks/frames.ts).
 */
import {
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
import { BASE_CSS, BESIDE, drawsTooMuch, oneMore, readLook, setVars, type FilePlaces } from "./build.js";
import { MOVES_ITSELF, playedCss } from "./moments.js";
import { createFramePictures, PICTURE_CSS } from "./pictures.js";
import { alertSeen, watchSeen } from "./seen.js";
import { createSmooth } from "./smooth.js";
import { createView, type LookView } from "./view.js";

export type LookPort = Pick<MessagePort, "postMessage" | "onmessage">;
export interface LookRoom {
  readonly doc: Document;
  /** The frame's window, with clocks that run. */
  readonly win: Window & typeof globalThis;
  /** Where its files are; left out, beside its page. */
  readonly at?: FilePlaces;
}

/** After a change, when it has been laid out and when most animations are over. */
const LOOK_AT_MS = [60, 1_100] as const;
/** Only once they are over for these: a message, an event or a track that slides in starts outside the box. */
const SLIDES_IN: ReadonlySet<LookDocument["type"]> = new Set(["chat", "event-list", "now-playing"]);
/** Where in an alert its words are looked for when it is only tried: seen at one of these is enough. */
const TRIED_AT = [1 / 2, 2 / 5, 1 / 3] as const;
/** Where they are seen at none of those, every moment is looked at: some HTML comes late, or goes early. */
const EVERY_MS = 100;
/** It answers in between, so that a long alert isn't taken for HTML that never finishes drawing. */
const AT_ONCE_MS = 200;
/** Between two looks at whether it has a size yet. */
const SIZE_MS = 50;

/**
 * Draws a look in the page it is given, and does as the overlay page says through the port. Null: it can't be drawn, which
 * has been said.
 */
export function driveLook(port: LookPort, look: LookDocument, { doc, win, at = BESIDE }: LookRoom): LookView | null {
  const say = (message: LookFromFrame) => port.postMessage(message);
  const failed = (file?: string) => say({ kind: "failed", ...(file === undefined ? { why: "error" } : { why: "file", file }) });
  const root = doc.documentElement;
  const { body } = doc;

  for (const css of [BASE_CSS + (lookHasPictures(look.type) ? PICTURE_CSS : playedCss(look.type)), at.css(look.css)]) {
    const style = doc.createElement("style");
    style.textContent = css;
    doc.head.append(style);
  }
  const content = readLook(look.html, look.files, doc, at);
  // The checker has counted it too. One that comes to millions would hang whatever process it is in.
  if (drawsTooMuch(content, look.css)) {
    failed();
    return null;
  }
  const pictures = createFramePictures(doc);
  const view = createView({ root, body, animations: () => doc.getAnimations() }, content, {
    win,
    played: lookIsPlayed(look.type),
    pictures,
    busy: (on) => say({ kind: "busy", on }),
  });
  const { built, moments, show } = view;
  const seen = () => alertSeen(body, win, built.words);
  const watch = watchSeen(win, doc, seen, () => say({ kind: "unseen" }));

  const smooth = createSmooth(win, { root, body, type: look.type, view });
  /** Its own frames, honestly counted while it moves. One that stands still costs nothing, and isn't made to. */
  const count = (id: number, ms: number) => {
    const moves = body.querySelector(MOVES_ITSELF) !== null || doc.getAnimations().some((a) => a.playState === "running");
    const touch = moves ? touching(doc) : undefined;
    countFrames(
      win,
      ms,
      (counted) => {
        touch?.remove();
        say({ kind: "counted", id, frames: counted.frames, ms: counted.ms });
      },
      touch?.next,
    );
  };

  const files = loadFiles(look.files, doc, win, at);
  let ready = false;
  const addFont = async ({ family, bytes, weight, style, range }: LookFont) => {
    const face = await new win.FontFace(family, bytes, {
      ...(weight ? { weight } : {}),
      ...(style ? { style } : {}),
      ...(range ? { unicodeRange: range } : {}),
    }).load();
    doc.fonts.add(face);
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
    for (const timer of looking) win.clearTimeout(timer);
    // What floats up comes from outside the box and leaves it: that is the wall.
    if (look.type === "emote-wall") return say({ kind: "cut", px: 0 });
    looking = (SLIDES_IN.has(look.type) ? LOOK_AT_MS.slice(-1) : LOOK_AT_MS).map((ms) =>
      win.setTimeout(() => {
        // Asked again once that is over.
        if (smooth.busy()) return;
        const { px, blank } = moments?.halfWay(() => ({ px: cutOff(body, win).px, blank: !seen() })) ?? cutOff(body, win, leaving());
        // An alert's between two alerts isn't drawn at all.
        if (moments && !view.moment()) return;
        const now = `${px} ${blank}`;
        if (now !== saying) say({ kind: "cut", px, ...(moments ? { blank } : {}) });
        saying = now;
      }, ms),
    );
  };
  let measuring = false;

  /** Does the rest of a try in a moment. Nobody has just asked it anything by then, so it says that it is at work itself. */
  const goesOn = (run: () => void, ms: number): void => {
    win.setTimeout(() => {
      say({ kind: "busy", on: true });
      try {
        run();
      } catch {
        failed();
      }
      say({ kind: "busy", on: false });
    }, ms);
  };
  /** Lays a whole alert out, moment by moment, and says whether its words are seen in the middle of it, and at all. */
  const tryAs = (id: number, play: LookPlay): void => {
    if (!moments) return;
    // One that has only just been opened may have no size yet, and then nothing is laid out as it would be. It is looked for:
    // a frame that is out of sight may never be told that it has one.
    const later = (): void => goesOn(() => tryAs(id, play), SIZE_MS);
    if (win.innerWidth === 0 || win.innerHeight === 0) return later();
    show(play.state, true);
    const { lengthMs, inMs, outMs } = play;
    for (const at of [inMs / 2, lengthMs - outMs / 2]) {
      moments.play(play, at, true);
      void body.offsetHeight;
    }
    const seenAt = (at: number): boolean => {
      moments.play(play, at, true);
      return seen();
    };
    const found = TRIED_AT.some((share) => seenAt(lengthMs * share));
    // The win can have a size and nothing in it be laid out, while the frame isn't displayed on its page: then the page has
    // no box though its own CSS doesn't hide it.
    if (!found && root.getClientRects().length === 0 && win.getComputedStyle(root).display !== "none") return later();
    const answer = (never: boolean): void => say({ kind: "tried-as", id, blank: !found, never });
    const lookOn = (from: number): void => {
      const until = win.performance.now() + AT_ONCE_MS;
      for (let at = from; at < lengthMs; at += EVERY_MS) {
        if (seenAt(at)) return answer(false);
        if (win.performance.now() >= until) return goesOn(() => lookOn(at + EVERY_MS), 0);
      }
      answer(true);
    };
    if (found) answer(false);
    else lookOn(0);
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

  const hear = (data: LookToFrame): void => {
    switch (data.kind) {
      case "values":
        show(data.state);
        // What follows at once comes in afresh, all it animates with it.
        if (data.state.away) void body.offsetWidth;
        if (measuring) sayCut();
        if (ready) return;
        ready = true;
        // Not on a frame drawn: a page nobody sees draws none, and must be ready when they do.
        files.then(
          (missing) => (missing === null ? say({ kind: "ready" }) : failed(missing)),
          () => failed(),
        );
        return;
      case "vars":
        view.vars(data.vars);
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
        pictures.add(data.picture, data.blob, data);
        return;
      case "no-picture":
        pictures.missing(data.picture);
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
  port.onmessage = ({ data }: MessageEvent<LookToFrame>) => {
    try {
      hear(data);
    } catch {
      failed();
    }
  };
  return view;
}

/** Loads every picture and font the look uses, so it is never shown half there. Answers with the first that can't be read. */
async function loadFiles(names: readonly string[], doc: Document, win: Window & typeof globalThis, at: FilePlaces): Promise<string | null> {
  const loads = names.map(async (name) => {
    try {
      if (/\.(?:ttf|otf|woff2)$/.test(name)) await new win.FontFace("ss-look-check", `url("${at.file(name) ?? ""}")`).load();
      else {
        const picture = doc.createElement("img");
        picture.src = at.file(name) ?? "";
        await picture.decode();
      }
      return null;
    } catch {
      return name;
    }
  });
  const missing = (await Promise.all(loads)).find((name) => name !== null);
  if (missing !== undefined) return missing;
  await Promise.allSettled([...doc.fonts].map((face) => face.load()));
  return null;
}
