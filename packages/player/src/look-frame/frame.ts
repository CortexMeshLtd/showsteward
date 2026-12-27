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
  LOOK_STYLE_VARS,
  lookHasPictures,
  lookIsPlayed,
  type LookDocument,
  type LookFont,
  type LookFromFrame,
  type LookPlay,
  type LookState,
  type LookToFrame,
} from "@showsteward/protocol/widget-look-rules";
import type { AlertMoment } from "@showsteward/protocol/widget-look-rules";
import { countFrames } from "../looks/count-frames.js";
import { cutOff, type Leaving } from "./cut-off.js";
import { BASE_CSS, bindLook, classSetter, oneMore, readLook, setColours, setVars } from "./build.js";
import { createMoments, playedCss } from "./moments.js";
import { createFramePictures, PICTURE_CSS } from "./pictures.js";
import { alertSeen, watchSeen } from "./seen.js";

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
/** How long `.new` stays on. */
const PULSE_MS = 1_000;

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
  const fragment = readLook(look.html, look.files, document);
  const pictures = createFramePictures(document);
  const built = bindLook(fragment, document, window, PULSE_MS, pictures);
  body.replaceChildren(fragment);
  const classes = classSetter(body, window, PULSE_MS);

  let last: LookState | null = null;
  /** Only an alert's look has moments, and that of a sound's small alert. It draws nothing between alerts. */
  let moment: AlertMoment | null = null;
  const moments = lookIsPlayed(look.type)
    ? createMoments(
        document,
        window,
        (next) => {
          moment = next;
          classes([...(last?.classes ?? []), ...(next ? [next] : [])], []);
        },
        (on) => say({ kind: "busy", on }),
      )
    : null;
  const seen = () => alertSeen(body, window, built.words);
  const watch = watchSeen(window, document, seen, () => say({ kind: "unseen" }));
  let run: number | null = null;
  const show = (state: LookState, quiet = false) => {
    // Nothing is on show: nothing is drawn, whatever the look's own CSS says. An alert's moments see to that themselves.
    if (!moments) {
      if (state.away) root.style.setProperty("display", "none", "important");
      else root.style.removeProperty("display");
    }
    // A bar of the last card's doesn't slide from where it was.
    for (const name of Object.keys({ ...last?.vars, ...last?.colours }))
      if (!Object.hasOwn(state.vars, name) && !(state.colours && Object.hasOwn(state.colours, name))) root.style.removeProperty(name);
    for (const [name, value] of Object.entries(state.style)) if (Object.hasOwn(LOOK_STYLE_VARS, name)) root.style.setProperty(name, value);
    setVars(root, state.vars);
    setColours(root, state.colours ?? {});
    if (state.newest) body.dataset.newest = state.newest;
    // All that is in a card that has only just come is new, so none of it is said to be.
    built.set(state, quiet || !last || state.pulse.includes("coming"));
    if (state.start && state.start.run !== run) {
      // Off and on again, so what its classes animate starts from the top.
      if (run !== null) classes([], []);
      run = state.start.run;
      setVars(root, state.start.vars);
      void body.offsetWidth;
    }
    classes(moment ? [...state.classes, moment] : state.classes, state.pulse);
    // The messages it starts with were said a while ago.
    if (!last) built.settle();
    last = state;
  };

  const files = loadFiles(look.files);
  let ready = false;
  const addFont = async ({ family, bytes, weight }: LookFont) => {
    const face = await new FontFace(family, bytes, weight ? { weight } : {}).load();
    document.fonts.add(face);
  };

  let saying = "";
  let looking: number[] = [];
  /** Older messages leave a chat box at the far end from the newest. */
  const leaving = (): Leaving | undefined => {
    if (look.type === "end-credits") return { by: "both", newest: null };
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
        const { px, blank } = moments?.halfWay(() => ({ px: cutOff(body, window).px, blank: !seen() })) ?? cutOff(body, window, leaving());
        // An alert's between two alerts isn't drawn at all.
        if (moments && !moment) return;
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
    if (window.innerWidth === 0 || window.innerHeight === 0) {
      window.setTimeout(() => {
        // Nobody has just asked it anything, so it says that it is at work itself.
        say({ kind: "busy", on: true });
        tryAs(id, play);
        say({ kind: "busy", on: false });
      }, SIZE_MS);
      return;
    }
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
    say({ kind: "tried-as", id, blank: !found });
  };

  /** S-O33's Checks: how long one change takes to write in and lay out, on average. */
  const tryOut = (changes: number) => {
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
        show(data.play.state);
        moments?.play(data.play, data.play.at, data.play.held);
        if (data.play.held) watch.stop();
        else watch.begin(data.play, data.play.at);
        if (measuring) sayCut();
        return;
      case "seek":
        // Only the Studio's time line does this, and there nobody waits for the words.
        watch.stop();
        moments?.seek(data.at, data.held);
        return;
      case "leave":
        watch.stop();
        moments?.leave();
        return;
      case "rest":
        watch.stop();
        moments?.rest();
        // Nobody's name stays in a frame that waits.
        if (last) show({ ...last, texts: {}, vars: {}, classes: [], pulse: [], lists: {} });
        return;
      case "font":
        // One that can't be read leaves the next in the list.
        addFont(data.font).catch(() => undefined);
        return;
      case "picture":
        pictures.add(data.picture, data.blob);
        return;
      case "forget":
        pictures.forget(data.pictures);
        return;
      case "count":
        countFrames(window, data.ms, ({ frames, ms }) => say({ kind: "counted", id: data.id, frames, ms }));
        return;
      case "try":
        tryOut(data.changes);
        measuring = true;
        sayCut();
        return;
      case "try-as":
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
