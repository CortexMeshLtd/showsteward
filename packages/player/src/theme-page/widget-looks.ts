/**
 * The widget looks of a theme page (decisions 72 and 73; S-O50, S-O61): each in a see-through frame of its own, on the telly
 * and among the stickers. A look is read and checked by the same code as in ShowSteward, and built by the same code as on
 * stream (../look-frame/build.ts), so it is drawn from the list of what may be in one and never from its HTML as it is.
 *
 * The frame may run no script at all, not even one of this page's: its sandbox says so. It is this page that reaches in and
 * writes the values, which is why it is the page's own origin. The frame has this page's policy too: nothing can be asked
 * of the network, and the only pictures and fonts are the file's own.
 */
import { LOOK_KIND_WORDS, type LookReading } from "@showsteward/protocol/look-text";
import { ALERT_LOOK_BOX, alertCardNow, lookHasPictures, ownWayIn, type AlertMoment, type LookType } from "@showsteward/protocol/widget-look-rules";
import type { ThemePageValues } from "@showsteward/protocol/theme-page";
import { BASE_CSS, bindLook, classSetter, readLook, setColours, setVars, withFiles, type BuiltLook, type ClassSetter } from "../look-frame/build.js";
import { createMoments, playedCss, type Moments } from "../look-frame/moments.js";
import { createFramePictures, PICTURE_CSS } from "../look-frame/pictures.js";
import { CARD_BOXES, CARD_STARTS } from "./card-samples.js";
import { lookStyleOf } from "./look.js";
import { SAMPLE_BOXES, SAMPLE_COVER, SAMPLE_STARTS, sampleCover, type Now, type Sayer } from "./look-samples.js";

/** How big each is on a 1920 × 1080 stream, about as ShowSteward puts it there. */
const BOX: Readonly<Record<LookType, readonly [number, number]>> = {
  goal: [560, 214],
  counter: [360, 180],
  "latest-follower": [480, 150],
  "latest-donation": [480, 170],
  chat: [690, 490],
  ...CARD_BOXES,
  ...SAMPLE_BOXES,
  alert: [ALERT_LOOK_BOX.width, ALERT_LOOK_BOX.height],
};
/** Kept out of a look's way: its own rules can't undo these. */
const STILL_CSS =
  "@layer ss{.ss-still *,.ss-still *::before,.ss-still *::after{animation:none!important;transition:none!important}.ss-held *,.ss-held *::before,.ss-held *::after{animation-play-state:paused!important}}";
const PULSE_MS = 1_000;

const START: Readonly<Record<LookType, Now>> = {
  goal: { texts: { name: "A new hat", amount: "0", target: "100", left: "100" }, vars: { "--percent": 0 }, classes: [] },
  counter: { texts: { name: "Jumps", amount: "0" }, vars: {}, classes: [] },
  "latest-follower": { texts: { label: "Latest follower", name: "mossy_owl" }, vars: {}, classes: [] },
  "latest-donation": { texts: { label: "Latest donation", name: "alexplays", amount: "£5" }, vars: {}, classes: [] },
  // Its messages come from the page's made-up chat (page.ts).
  chat: { texts: {}, vars: {}, classes: [] },
  ...CARD_STARTS,
  ...SAMPLE_STARTS,
  alert: alertCardNow({ alert: "follow", values: { user: "mossy_owl" } }, { title: "mossy_owl", main: "New follower", second: "" }),
};
/** An alert's sticker shows one that has been on show for a while; on the telly there is nothing between alerts. */
const STICKER = { lengthMs: 5_000, inMs: 600, outMs: 600, stays: true, at: 2_500 } as const;

/** One of ShowSteward's or the theme's fonts, for a frame: it has none of this page's. */
export interface FrameFont {
  readonly family: string;
  readonly bytes: ArrayBuffer;
  readonly weight: string;
}
/** A look to draw, with the addresses of its own pictures and fonts on this page. */
export interface DrawnLook {
  readonly read: LookReading;
  readonly files: ReadonlyMap<string, string>;
}
interface Frame {
  readonly host: HTMLElement;
  /** `part`: the theme's, for its colours and font. */
  readonly draw: (look: DrawnLook, part: ThemePageValues["parts"]["widgets"]) => void;
  readonly fill: (pulse: boolean, quiet?: boolean) => void;
  /** An alert's: from the top, for this long. */
  readonly play: (lengthMs: number, inMs: number, outMs: number) => void;
  readonly rest: () => void;
  readonly mood: () => void;
  readonly loaded: Promise<void>;
}

export interface PageLooks extends Sayer {
  /** Draws the looks that can be drawn, in place of the built-in ones. */
  draw(looks: readonly DrawnLook[], values: ThemePageValues): void;
  /**
   * The theme's look for alerts draws this one, for this long; false when it has none, or none that can be drawn. `ways`:
   * how long the page's own way in and out takes, for a look with none. It is told whether the look has.
   */
  alert(now: Now, lengthMs: number, ways: { readonly inMs: number; readonly outMs: number }): { readonly ownWay: boolean } | false;
  alertOver(): void;
  textOf(type: LookType, name: string): string;
  /** After "Pause", or when the computer asks for less motion. */
  mood(): void;
  addFont(font: FrameFont): void;
  /** Everything is drawn, for ShowSteward's own picture of the page. */
  ready(): Promise<void>;
}

export function createPageLooks(deps: {
  readonly calm: () => boolean;
  readonly paused: () => boolean;
  /** The goal bar's, the chat's and now playing's places on the telly, and the one for the others. */
  readonly goal: HTMLElement;
  readonly chat: HTMLElement;
  readonly alert: HTMLElement;
  readonly playing: HTMLElement;
  readonly more: HTMLElement;
  readonly spots: HTMLElement;
  readonly stick: (sticker: HTMLElement) => void;
}): PageLooks {
  const placeOf = (type: LookType): HTMLElement | null =>
    type === "alert"
      ? deps.alert
      : type === "goal"
        ? deps.goal
        : type === "chat"
          ? deps.chat
          : type === "now-playing"
            ? deps.playing
            : type === "end-credits"
              ? null
              : deps.more;
  const now = { ...START } as Record<LookType, Now>;
  const fonts: FrameFont[] = [];
  let frames: { readonly type: LookType; readonly at: number; readonly frame: Frame; readonly telly: boolean }[] = [];
  /** The alerts' look that is drawn, as it was read. */
  let alerts: LookReading | null = null;
  let spots: {
    readonly spot: HTMLElement;
    readonly sticker: HTMLElement;
    readonly not: HTMLElement;
    readonly name: HTMLElement;
    readonly about: HTMLElement;
  }[] = [];
  let shape = "";
  const sized = new ResizeObserver((list) => {
    for (const { target, contentRect } of list) {
      const frame = target.firstElementChild as HTMLElement | null;
      if (frame && contentRect.width > 0) frame.style.transform = `scale(${contentRect.width / frame.offsetWidth})`;
    }
  });

  function frameOf(type: LookType, sticker: boolean): Frame {
    const [width, height] = BOX[type];
    const host = document.createElement("div");
    host.className = "lk";
    host.style.aspectRatio = `${width} / ${height}`;
    host.style.setProperty("--w", String(width));
    const frame = document.createElement("iframe");
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
    frame.tabIndex = -1;
    frame.setAttribute("sandbox", "allow-same-origin");
    frame.setAttribute("aria-hidden", "true");
    // Not a whole page in words: the file this is in is known to be whole by its own last words.
    frame.srcdoc = "<!DOCTYPE html>";
    host.append(frame);
    sized.observe(host);

    let look: Parameters<Frame["draw"]> | null = null;
    let built: { readonly look: BuiltLook; readonly classes: ClassSetter; readonly moments: Moments | null } | null = null;
    let moment: AlertMoment | null = null;
    let drawn = "";
    let given = 0;
    const inside = (): { readonly doc: Document; readonly win: Window & typeof globalThis } | null => {
      const { contentDocument: doc, contentWindow: win } = frame;
      return ready && doc && win ? { doc, win: win as Window & typeof globalThis } : null;
    };
    let ready = false;
    let covered: Promise<void> | null = null;

    const fill = (pulse: boolean, quiet = false): void => {
      const f = inside();
      if (!f || !built) return;
      const { texts, vars, classes, pieces, colours, lists = {} } = now[type];
      setVars(f.doc.documentElement, vars);
      setColours(f.doc.documentElement, colours ?? {});
      built.look.set({ texts, lists, ...(pieces ? { pieces } : {}) }, quiet);
      if (type === "alert") {
        built.classes(moment ? [...classes, moment] : classes, []);
        return;
      }
      // Credits that may not roll show their last card.
      built.classes(type === "end-credits" && deps.calm() ? ["over"] : classes, pulse && type !== "goal" ? ["new"] : []);
    };
    const play: Frame["play"] = (lengthMs, inMs, outMs) => {
      fill(false);
      built?.moments?.play({ lengthMs, inMs, outMs, stays: false }, 0, false);
    };
    const mood = (): void => {
      const { classList } = frame.contentDocument?.documentElement ?? {};
      classList?.toggle("ss-still", deps.calm());
      classList?.toggle("ss-held", deps.paused());
      if (type === "end-credits") fill(false);
    };
    const write = (): void => {
      const f = inside();
      if (!f || !look) return;
      const [{ read, files }, part] = look;
      for (const [name, value] of Object.entries(lookStyleOf(part))) f.doc.documentElement.style.setProperty(name, value);
      for (; given < fonts.length; given++) {
        const { family, bytes, weight } = fonts[given]!;
        f.doc.fonts.add(new f.win.FontFace(family, bytes, { weight }));
      }
      mood();
      // The same words again: left as it is, so nothing in it starts from the top.
      const words = JSON.stringify([read.css, read.html]);
      if (words === drawn) return;
      drawn = words;
      const at = { file: (name: string) => files.get(name) ?? null, css: (css: string) => withFiles(css, files) };
      // Sheets made here, and not <style> elements: the page's policy lets nobody add one of those.
      f.doc.adoptedStyleSheets = [STILL_CSS + BASE_CSS + (lookHasPictures(type) ? PICTURE_CSS : playedCss(type)), at.css(read.css)].map((css) => {
        const sheet = new f.win.CSSStyleSheet();
        sheet.replaceSync(css);
        return sheet;
      });
      const fragment = readLook(read.html, [...files.keys()], f.doc, at);
      // Timers are this page's: the frame, which may run nothing, has none that go off.
      const classes = classSetter(f.doc.body, window, PULSE_MS);
      built?.moments?.rest();
      const moments =
        type === "alert"
          ? createMoments(f.doc, window, (next) => {
              moment = next;
              classes([...now.alert.classes, ...(next ? [next] : [])], []);
            })
          : null;
      const pictures = createFramePictures(f.doc);
      if (type === "now-playing") covered = sampleCover().then((cover) => pictures.add(SAMPLE_COVER, cover));
      built = { look: bindLook(fragment, f.doc, window, PULSE_MS, pictures), classes, moments };
      f.doc.body.className = "";
      f.doc.body.replaceChildren(fragment);
      fill(false, true);
      built.look.settle();
      if (sticker) moments?.play(STICKER, STICKER.at, true);
    };
    const loaded = new Promise<void>((done) => {
      frame.addEventListener("load", () => {
        ready = true;
        drawn = "";
        given = 0;
        write();
        const pictures = [...(frame.contentDocument?.images ?? [])].map((i) => i.decode());
        void Promise.allSettled([covered, ...pictures, ...[...(frame.contentDocument?.fonts ?? [])].map((f) => f.load())]).then(() => done());
      });
    });
    return {
      host,
      fill,
      play,
      rest: () => built?.moments?.rest(),
      mood,
      loaded,
      draw(...next) {
        look = next;
        write();
      },
    };
  }

  function make(looks: readonly DrawnLook[]): void {
    for (const { frame } of frames) {
      sized.unobserve(frame.host);
      frame.host.remove();
    }
    for (const { spot } of spots) spot.remove();
    frames = [];
    spots = looks.map(({ read: { type } }, at) => {
      const make = <K extends keyof HTMLElementTagNameMap>(tag: K, name = ""): HTMLElementTagNameMap[K] => {
        const made = document.createElement(tag);
        if (name) made.className = name;
        return made;
      };
      const [spot, hole, sticker, not, words, name, about] = [
        make("div", "spot look"),
        make("div", "hole"),
        make("div", "sticker"),
        make("span", "nope"),
        make("div"),
        make("h3"),
        make("p"),
      ] as const;
      sticker.tabIndex = 0;
      sticker.setAttribute("role", "group");
      sticker.style.setProperty("--tilt", `${[2, -2.5][at % 2]}deg`);
      not.textContent = "Not drawn";
      if (type) {
        for (const place of [sticker, placeOf(type)]) {
          // The end credits would cover all of the telly.
          if (!place) continue;
          const frame = frameOf(type, place === sticker);
          place.append(frame.host);
          frames.push({ type, at, frame, telly: place !== sticker });
        }
        deps.stick(sticker);
      }
      hole.append(sticker, not);
      words.append(name, about);
      spot.append(hole, words);
      deps.spots.append(spot);
      return { spot, sticker, not, name, about };
    });
  }

  return {
    draw(looks, { parts }) {
      const next = looks.map((l) => l.read.type ?? "").join();
      if (next !== shape || looks.length !== spots.length) {
        shape = next;
        make(looks);
      }
      looks.forEach(({ read }, i) => {
        const { sticker, not, name, about } = spots[i]!;
        sticker.hidden = !read.ok;
        not.hidden = read.ok;
        name.textContent = read.name || "HTML with no name";
        sticker.setAttribute("aria-label", `${name.textContent} sticker. Drag it, or move it with the arrow keys`);
        about.textContent = read.ok && read.type ? `HTML and CSS for ${LOOK_KIND_WORDS[read.type].many}` : "It has a line to put right";
      });
      for (const { at, type, frame } of frames) {
        const look = looks[at]!;
        frame.host.hidden = !look.read.ok;
        if (look.read.ok)
          frame.draw(
            look,
            type === "chat"
              ? parts.chat
              : type === "alert" || type === "sound-alert"
                ? parts.alerts
                : type === "now-playing"
                  ? parts["now-playing"]
                  : parts.widgets,
          );
      }
      alerts = looks.find((l) => l.read.type === "alert" && l.read.ok)?.read ?? null;
    },
    say(type, next, pulse = false) {
      now[type] = { ...now[type], ...next, texts: { ...now[type].texts, ...next.texts } };
      for (const f of frames) if (f.type === type) f.frame.fill(pulse);
    },
    alert(next, lengthMs, ways) {
      if (!alerts) return false;
      now.alert = next;
      const { ownWay } = alerts;
      const { inMs, outMs } = ownWay ? ownWayIn(ownWay, lengthMs) : ways;
      for (const f of frames) {
        if (f.type !== "alert") continue;
        if (f.telly) f.frame.play(lengthMs, inMs, outMs);
        else f.frame.fill(false);
      }
      return { ownWay: ownWay !== undefined };
    },
    alertOver() {
      for (const f of frames) if (f.type === "alert" && f.telly) f.frame.rest();
    },
    textOf: (type, name) => now[type].texts[name] ?? "",
    listOf: (type, name) => now[type].lists?.[name] ?? [],
    mood: () => frames.forEach((f) => f.frame.mood()),
    addFont: (font) => void fonts.push(font),
    ready: () => Promise.all(frames.map((f) => f.frame.loaded)).then(() => undefined),
  };
}
