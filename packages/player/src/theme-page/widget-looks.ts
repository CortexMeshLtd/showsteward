/**
 * What is on the theme page's telly and stickers (decisions 72, 73 and 91; S-O50, S-O61): the theme's own widgets, and the
 * looks it carries, each in place of the theme's own. All of it is drawn by the overlay's own drawer (../look-frame/view.ts).
 *
 * The theme's own HTML is ShowSteward's, and is drawn on this page (../looks/page-look.ts). A look in the file may be
 * anybody's: it is read and checked by the same code as in ShowSteward, drawn from the list of what may be in one and never
 * from its HTML as it is, and is in a see-through frame that may run no script at all, not even one of this page's: its
 * sandbox says so. It is this page that reaches in and writes the values, which is why it is the page's own origin. The frame
 * has this page's policy too: nothing can be asked of the network, and the only pictures and fonts are the file's own.
 */
import { drawnTheme, overlayTheme, themeStyle, type LookState, type PlayerTheme } from "@showsteward/protocol";
import { LOOK_KIND_WORDS, type LookReading } from "@showsteward/protocol/look-text";
import { ALERT_LOOK_BOX, alertCardNow, lookHasPictures, lookHasVideo, ownWayIn, type LookFont, type LookType } from "@showsteward/protocol/widget-look-rules";
import type { ThemePageValues } from "@showsteward/protocol/theme-page";
import { BASE_CSS, drawsTooMuch, readLook, withFiles } from "../look-frame/build.js";
import { playedCss } from "../look-frame/moments.js";
import { createFramePictures, PICTURE_CSS } from "../look-frame/pictures.js";
import { createView, type LookView } from "../look-frame/view.js";
import { createPageLook } from "../looks/page-look.js";
import { partOfKind, themeHtml } from "../themes/index.js";
import { CARD_BOXES, CARD_STARTS } from "./card-samples.js";
import { SAMPLE_BOXES, SAMPLE_COVER, SAMPLE_STARTS, sampleCover, type Now, type Sayer } from "./look-samples.js";

/** What this page draws: every kind a look can be for. */
type Kind = LookType;

/** How big each is on a 1920 × 1080 stream, about as ShowSteward puts it there. */
const BOX: Readonly<Record<Kind, readonly [number, number]>> = {
  goal: [560, 214],
  counter: [360, 180],
  "latest-follower": [480, 150],
  "latest-donation": [480, 170],
  chat: [690, 490],
  ...CARD_BOXES,
  ...SAMPLE_BOXES,
  alert: [ALERT_LOOK_BOX.width, ALERT_LOOK_BOX.height],
};
const WHOLE_STREAM: ReadonlySet<Kind> = new Set<Kind>(["end-credits", "wheel", "emote-wall", "replay"]);
/** Kept out of a look's way: its own rules can't undo these. */
const STILL_CSS =
  "@layer ss{.ss-still *,.ss-still *::before,.ss-still *::after{animation:none!important;transition:none!important}.ss-held *,.ss-held *::before,.ss-held *::after{animation-play-state:paused!important}}";

const START: Readonly<Record<Kind, Now>> = {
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
const STICKER = { lengthMs: 5_000, inMs: 600, outMs: 600, stays: true, at: 2_500, held: true } as const;

/** A theme as the overlay is told of it. Its picture and font are the ones in this file, whatever they are called. */
export const playerThemeOf = ({ look, parts, knobs, font, fontFamily }: ThemePageValues): PlayerTheme => ({
  look,
  accent: null,
  font: "theme",
  own: { parts, knobs, picture: "own", font: font === "" ? null : { asset: "own", family: fontFamily || font } },
});

/** A look to draw, with the addresses of its own pictures and fonts on this page. */
export interface DrawnLook {
  readonly read: LookReading;
  readonly files: ReadonlyMap<string, string>;
}
/** One of them, somewhere on the page. */
interface Drawer {
  readonly kind: Kind;
  readonly host: HTMLElement;
  /** On the telly, and not a sticker. */
  readonly telly: boolean;
  /** Says what its kind says now. `quiet`: none of it is new. */
  readonly fill: (pulse: boolean, quiet?: boolean) => void;
  /** Only these numbers have changed. */
  readonly vars: (vars: Now["vars"]) => void;
  /** An alert's: from the top, for this long. */
  readonly play: (lengthMs: number, inMs: number, outMs: number) => void;
  readonly rest: () => void;
  readonly mood: () => void;
  readonly loaded: () => Promise<unknown>;
}
interface ThemeDrawer extends Drawer {
  readonly draw: (values: ThemePageValues, picture: string) => void;
}
interface LookDrawer extends Drawer {
  /** Which of the file's looks. */
  readonly at: number;
  readonly draw: (look: DrawnLook, values: ThemePageValues) => void;
}

export interface PageLooks extends Sayer {
  /** Draws the theme, with the looks that can be drawn in place of its own widgets. `picture`: the address of its own, or "". */
  draw(looks: readonly DrawnLook[], values: ThemePageValues, picture: string): void;
  /**
   * An alert on the telly, for this long. `ways`: how long the page's own way in and out takes, for one whose HTML has none.
   * It is told whether it has.
   */
  alert(now: Now, lengthMs: number, ways: { readonly inMs: number; readonly outMs: number }): { readonly ownWay: boolean };
  alertOver(): void;
  textOf(type: LookType, name: string): string;
  /** After "Pause", or when the computer asks for less motion. */
  mood(): void;
  addFont(font: LookFont): void;
  /** Everything is drawn, for ShowSteward's own picture of the page. */
  ready(): Promise<void>;
}

export function createPageLooks(deps: {
  readonly calm: () => boolean;
  readonly paused: () => boolean;
  /** The theme's own widgets go in these, each of the kind its data-kind says: stickers, and places on the telly. */
  readonly places: readonly HTMLElement[];
  /** Where looks of the other kinds go on the telly. */
  readonly more: HTMLElement;
  readonly spots: HTMLElement;
  readonly stick: (sticker: HTMLElement) => void;
}): PageLooks {
  const isSticker = (place: HTMLElement): boolean => place.classList.contains("sticker");
  const placeOf = (type: LookType): HTMLElement | null =>
    // These would cover all of the telly.
    WHOLE_STREAM.has(type) ? null : (deps.places.find((p) => p.dataset.kind === type && !isSticker(p)) ?? deps.more);
  const now = { ...START } as Record<Kind, Now>;
  const fonts: LookFont[] = [];
  /** The cover for the made-up song, for what is drawn on this page. */
  const pictures = createFramePictures(document);
  const cover = sampleCover();
  void cover.then((picture) => picture && pictures.add(SAMPLE_COVER, picture));
  let frames: LookDrawer[] = [];
  /** How long the alerts' HTML takes to come in and to go; undefined when it leaves that to the page. */
  let alertWay: LookReading["ownWay"];
  let spots: {
    readonly spot: HTMLElement;
    readonly sticker: HTMLElement;
    readonly not: HTMLElement;
    readonly name: HTMLElement;
    readonly about: HTMLElement;
  }[] = [];
  let shape: string | null = null;
  const sized = new ResizeObserver((list) => {
    for (const { target, contentRect } of list) {
      const inside = target.firstElementChild as HTMLElement | null;
      if (inside && contentRect.width > 0) inside.style.transform = `scale(${contentRect.width / inside.offsetWidth})`;
    }
  });
  /** As wide as its place lets it be, with what is in it at its size on stream, made to fit. */
  const hostOf = (kind: Kind, inside: HTMLElement): HTMLElement => {
    const [width, height] = BOX[kind];
    const host = document.createElement("div");
    host.className = "lk";
    host.style.aspectRatio = `${width} / ${height}`;
    host.style.setProperty("--w", String(width));
    inside.style.width = `${width}px`;
    inside.style.height = `${height}px`;
    host.append(inside);
    sized.observe(host);
    return host;
  };

  const styleOf = (kind: Kind, values: ThemePageValues, picture: string): LookState["style"] =>
    themeStyle(
      // The alerts may be another theme's.
      drawnTheme(playerThemeOf(kind === "alert" ? { ...values, look: values.alertSet } : values)),
      { part: partOfKind(kind), size: null, align: kind === "alert" ? "center" : "left", ...(kind === "alert" ? { alert: true } : {}) },
      picture === "" ? null : () => picture,
    );
  const stateOf = (kind: Kind, style: LookState["style"], pulse = false): LookState => {
    const { classes, lists = {}, ...rest } = now[kind];
    return {
      ...rest,
      lists,
      style,
      // Credits that may not roll show their last card.
      classes: kind === "end-credits" && deps.calm() ? ["over"] : classes,
      pulse: pulse && kind !== "goal" ? ["new"] : [],
      ...(kind === "chat" ? { newest: "bottom" } : {}),
    };
  };
  const setMood = (root: HTMLElement | undefined): void => {
    root?.classList.toggle("ss-still", deps.calm());
    root?.classList.toggle("ss-held", deps.paused());
  };
  const decoded = (from: ParentNode): Promise<unknown> => Promise.allSettled([...from.querySelectorAll("img")].map((i) => i.decode()));

  /** One of the theme's own widgets, in its place. */
  function themeDrawer(place: HTMLElement): ThemeDrawer {
    const kind = place.dataset.kind as Kind;
    const telly = !isSticker(place);
    const inside = document.createElement("div");
    const host = hostOf(kind, inside);
    place.append(host);
    // The fonts are in this file, and page.ts loads them.
    const look = createPageLook(inside, { played: kind === "alert" ? kind : undefined, css: STILL_CSS, fonts: () => undefined, pictures });
    let style: LookState["style"] = {};
    const fill = (pulse: boolean, quiet = false): void => look.show(stateOf(kind, style, pulse), quiet);
    const mood = (): void => setMood(look.root);
    mood();
    return {
      kind,
      host,
      telly,
      fill,
      vars(vars) {
        look.vars(vars);
      },
      mood,
      rest: look.rest,
      play: (lengthMs, inMs, outMs) => look.play({ state: stateOf(kind, style), lengthMs, inMs, outMs, stays: false, at: 0, held: false }),
      loaded: () => cover.then(() => decoded(look.root)),
      draw(values, picture) {
        style = styleOf(kind, values, picture);
        look.use(themeHtml(kind === "alert" ? values.alertSet : values.look, kind));
        if (kind === "alert" && !telly) look.play({ state: stateOf(kind, style), ...STICKER });
        else fill(false, true);
      },
    };
  }

  /** A look of the file's, in a frame. */
  function lookDrawer(kind: LookType, at: number, place: HTMLElement): LookDrawer {
    const telly = !isSticker(place);
    const frame = document.createElement("iframe");
    frame.tabIndex = -1;
    frame.setAttribute("sandbox", "allow-same-origin");
    frame.setAttribute("aria-hidden", "true");
    // Not a whole page in words: the file this is in is known to be whole by its own last words.
    frame.srcdoc = "<!DOCTYPE html>";
    const host = hostOf(kind, frame);
    place.append(host);

    let look: Parameters<LookDrawer["draw"]> | null = null;
    let view: LookView | null = null;
    let style: LookState["style"] = {};
    let drawn = "";
    let given = 0;
    let ready = false;
    const inside = (): { readonly doc: Document; readonly win: Window & typeof globalThis } | null => {
      const { contentDocument: doc, contentWindow: win } = frame;
      return ready && doc && win ? { doc, win: win as Window & typeof globalThis } : null;
    };

    const fill = (pulse: boolean, quiet = false): void => view?.show(stateOf(kind, style, pulse), quiet);
    const mood = (): void => {
      setMood(frame.contentDocument?.documentElement);
      if (kind === "end-credits") fill(false);
    };
    const write = (): void => {
      const f = inside();
      if (!f || !look) return;
      const [{ read, files }, values] = look;
      // A picture is never a look's to have: the part's plain colour stands in.
      style = styleOf(kind, values, "");
      for (; given < fonts.length; given++) {
        const { family, bytes, weight, style: slant, range } = fonts[given]!;
        f.doc.fonts.add(
          new f.win.FontFace(family, bytes, { ...(weight ? { weight } : {}), ...(slant ? { style: slant } : {}), ...(range ? { unicodeRange: range } : {}) }),
        );
      }
      // The same words again: left as it is, so nothing in it starts from the top.
      const words = JSON.stringify([read.css, read.html]);
      if (words === drawn) {
        mood();
        view?.style(style);
        return;
      }
      drawn = words;
      const addresses = { file: (name: string) => files.get(name) ?? null, css: (css: string) => withFiles(css, files) };
      // Sheets made here, and not <style> elements: the page's policy lets nobody add one of those.
      f.doc.adoptedStyleSheets = [STILL_CSS + BASE_CSS + (lookHasPictures(kind) ? PICTURE_CSS : playedCss(kind)), addresses.css(read.css)].map((css) => {
        const sheet = new f.win.CSSStyleSheet();
        sheet.replaceSync(css);
        return sheet;
      });
      const fragment = readLook(read.html, [...files.keys()], f.doc, addresses);
      // It was checked as the page was read. This holds if the check missed something.
      if (drawsTooMuch(fragment, read.css)) fragment.replaceChildren();
      view?.moments?.rest();
      const { documentElement: root, body } = f.doc;
      root.removeAttribute("style");
      body.className = "";
      const own = createFramePictures(f.doc);
      if (lookHasPictures(kind)) void cover.then((picture) => picture && own.add(SAMPLE_COVER, picture));
      // Timers are this page's: the frame, which may run nothing, has none that go off.
      view = createView({ root, body, animations: () => f.doc.getAnimations() }, fragment, {
        played: kind === "alert",
        win: window,
        pictures: own,
      });
      if (lookHasVideo(kind)) {
        // There is no video in the file: a picture stands where it would be.
        const still = f.doc.createElement("img");
        still.className = "ss-video";
        view.place("video", still);
        void cover.then((picture) => picture && (still.src = URL.createObjectURL(picture)));
      }
      mood();
      if (kind === "alert" && !telly) view.play({ state: stateOf(kind, style), ...STICKER });
      else fill(false, true);
    };
    const loaded = new Promise<void>((done) => {
      frame.addEventListener("load", () => {
        ready = true;
        drawn = "";
        given = 0;
        write();
        void cover
          .then(() => Promise.allSettled([decoded(frame.contentDocument!), ...[...(frame.contentDocument?.fonts ?? [])].map((f) => f.load())]))
          .then(() => done());
      });
    });
    return {
      kind,
      at,
      host,
      telly,
      fill,
      vars: (vars) => view?.vars(vars),
      mood,
      play: (lengthMs, inMs, outMs) => view?.play({ state: stateOf(kind, style), lengthMs, inMs, outMs, stays: false, at: 0, held: false }),
      rest: () => view?.rest(),
      loaded: () => loaded,
      draw(...next) {
        look = next;
        write();
      },
    };
  }

  const theirs = deps.places.map(themeDrawer);
  const all = (): readonly Drawer[] => [...theirs, ...frames];

  function make(looks: readonly DrawnLook[]): void {
    for (const { host } of frames) {
      sized.unobserve(host);
      host.remove();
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
        for (const place of [sticker, placeOf(type)]) if (place) frames.push(lookDrawer(type, at, place));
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
    draw(looks, values, picture) {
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
      for (const drawer of theirs) {
        drawer.host.hidden = drawer.telly && looks.some((l) => l.read.ok && l.read.type === drawer.kind);
        drawer.draw(values, picture);
      }
      for (const drawer of frames) {
        const look = looks[drawer.at]!;
        drawer.host.hidden = !look.read.ok;
        if (look.read.ok) drawer.draw(look, values);
      }
      const own = looks.find((l) => l.read.type === "alert" && l.read.ok);
      alertWay = own ? own.read.ownWay : (overlayTheme(values.alertSet).alertWay ?? undefined);
    },
    say(type, next, pulse = false) {
      now[type] = { ...now[type], ...next, texts: { ...now[type].texts, ...next.texts } };
      for (const drawer of all()) if (drawer.kind === type) drawer.fill(pulse);
    },
    vars(type, vars) {
      now[type] = { ...now[type], vars: { ...now[type].vars, ...vars } };
      for (const drawer of all()) if (drawer.kind === type) drawer.vars(vars);
    },
    alert(next, lengthMs, ways) {
      now.alert = next;
      const { inMs, outMs } = alertWay ? ownWayIn(alertWay, lengthMs) : ways;
      for (const drawer of all()) {
        if (drawer.kind !== "alert") continue;
        if (!drawer.telly) drawer.fill(false);
        else if (!drawer.host.hidden) drawer.play(lengthMs, inMs, outMs);
      }
      return { ownWay: alertWay !== undefined };
    },
    alertOver() {
      for (const drawer of all()) if (drawer.kind === "alert" && drawer.telly) drawer.rest();
    },
    textOf: (type, name) => now[type].texts[name] ?? "",
    listOf: (type, name) => now[type].lists?.[name] ?? [],
    mood: () => all().forEach((drawer) => drawer.mood()),
    addFont: (font) => void fonts.push(font),
    ready: () => Promise.all(all().map((drawer) => drawer.loaded())).then(() => undefined),
  };
}
