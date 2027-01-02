/**
 * An animation's HTML on its stage (decision 92). One that fills the stage is drawn as big as it; one that is an alert's card
 * is drawn 960 x 360, where the document has its card, and moved there by it unless its CSS comes and goes by itself
 * (OverlayThemeInfo.alertWay). ShowSteward's own is drawn straight on the page, as a theme's HTML is (../looks/page-look.ts),
 * and any other in a closed frame (closed-page.ts).
 *
 * Its CSS animations go by the animation's clock: it is told whenever that starts, stops or is put somewhere else, and runs by
 * itself in between, in the time of the whole play. So while a longer one waits where it leaves, what moves goes on moving.
 *
 * Its effects and videos are tags (protocol animation-tags.ts). Where the HTML fills the stage they are drawn in the tag's own
 * element, so what comes after it is in front; a card's are behind it, on the stage.
 */
import {
  ALERT_LOOK_BOX,
  alertCardValues,
  alertThemeOf,
  BIG_WIN_VARIANT,
  builtInAnimation,
  CATCH_UP_LIMITS,
  catchUpSlotVariables,
  effectOf,
  lookFilesIn,
  MILESTONE_VARIANT,
  MISSED_KINDS,
  OVERLAY_THEME_IDS,
  overlayTheme,
  ownWayIn,
  readAnimationTags,
  THEME_COLOUR_VARS,
  videoOf,
  type AnimationCard,
  type AnimationDocument,
  type AnimationLine,
  type AnimationPlayCard,
  type AnyAlertKey,
  type EffectTag,
  type HtmlAnimation,
  type LookOwnWay,
  type LookState,
  type OverlayThemeId,
  type PlayerTheme,
  type TagBox,
  type ThemeColourRole,
  type ThemeColours,
  type VideoTag,
} from "@showsteward/protocol";
import type { CardNow, CardPlace, CardTimes } from "../looks/alert-cards.js";
import { styleOf } from "../looks/drawings.js";
import { createPageLook, loadThemeFonts, type PageLook } from "../looks/page-look.js";
import { plainTheme } from "../widgets/look.js";
import type { Timers } from "../ports.js";
import type { ThemeHtml } from "../themes/theme-html.js";
import type { AssetResolver } from "./assets.js";
import { cardOf, cardSays, cardSize, leavesOf, type Said } from "./card-look.js";
import { createClosedPage } from "./closed-page.js";
import { softenSteps } from "./flashing.js";
import { addNamedFonts, fontsComing } from "./fonts.js";
import { isOurs } from "./library.js";
import { createPageWords } from "./page-words.js";
import type { Variables } from "./text.js";
import { wordsCut } from "./words-cut.js";

/** What an alert's card says, without a look of the streamer's own. */
export type CardSaid = Omit<AnimationPlayCard, "look">;
/** Draws a page of HTML in a box, and nothing of it before it is told what to say. */
export type DrawPage = (
  box: HTMLElement,
  page: {
    readonly html: ThemeHtml;
    readonly played: "animation" | "alert";
    /** It isn't ShowSteward's own. */
    readonly closed: boolean;
    readonly address: AssetResolver;
    readonly prepare: (content: DocumentFragment) => void;
    readonly busy: (on: boolean) => void;
  },
) => PageLook;

export interface HtmlPageOptions {
  /** The page's theme. An alert of another theme's set is drawn as that one, plain unless the page's is the streamer's own. */
  readonly theme?: PlayerTheme | null | undefined;
  /** What the Core says of the alert. Left out, it is worked out from the animation. */
  readonly card?: CardSaid | null | undefined;
  /** How long the play is, where that isn't the animation's own length. */
  readonly lengthMs?: number | null | undefined;
  /** It waits where it leaves until it is told to go. */
  readonly stays?: boolean | undefined;
  /** The effects and sounds of the HTML in its card's place (LookFrame.tags), which stand in for the animation's own. */
  readonly tags?: string | undefined;
  /** For tests, where nothing of the page's can be drawn. */
  readonly draw?: DrawPage | undefined;
}

/** One of its lines, as it fits (layout-report.ts). */
export interface LineFit {
  readonly line: AnimationLine;
  /** Its words' size beside what the CSS says: 1 when they weren't made smaller. */
  readonly shrink: number;
  /** They still don't fit: cut with "…", or lines left out. */
  readonly overflowed: boolean;
  readonly clippedLines: number;
  /** The most lines it may be on. */
  readonly maxLines: number;
  /** How wide its words may be, and how wide they are on one line, both at full size, px. */
  readonly room: number;
  readonly needed: number;
  /** On the stage, px. */
  readonly box: TagBox;
  /** Its words, and the node they are in. */
  readonly element: HTMLElement;
  readonly node: Text;
}

export type DrawnTag =
  | { readonly kind: "effect"; readonly tag: EffectTag; readonly host: HTMLElement }
  | { readonly kind: "video"; readonly tag: VideoTag; readonly host: HTMLElement };

export interface HtmlPage {
  readonly tags: readonly DrawnTag[];
  /** It is in a closed frame, where no canvas is drawn. */
  readonly closed: boolean;
  /** The animation is at `t`, and goes on from there or not. */
  follow(t: number, playing: boolean): void;
  /** The animation waits at `t` while the play goes on. */
  wait(t: number): void;
  /** Put somewhere in the play's own time, which goes on while the animation waits where it leaves. */
  seek(at: number, held: boolean): void;
  say(variables: Variables, card?: CardSaid | null): void;
  /** Its fonts on their way, if any. */
  fonts(): Promise<boolean> | null;
  /** Measures its words again. */
  fit(): void;
  lines(): LineFit[];
  /** Some of its words are cut off by what is round them. */
  wordsCut(): boolean;
  /** Shows its card in the place of the streamer's own HTML for it. */
  uncover(atOnce: boolean): void;
  remove(): void;
}

/** For the two animations no alert has of its own: one of those each is for. */
const LENT: Readonly<Record<string, AnyAlertKey>> = { [MILESTONE_VARIANT]: "watch-streak", [BIG_WIN_VARIANT]: "slots-jackpot" };
/** What a card says when nobody has: a rule that isn't an alert plays it, or the library shows it. */
export function cardFromAnimation(doc: Pick<AnimationDocument, "id">, variables: Variables): CardSaid {
  const entry = builtInAnimation(doc.id);
  const alert = entry?.forAlert ?? LENT[entry?.variant ?? ""] ?? null;
  const values = alertCardValues(alert, variables);
  // Its samples have only the columns of the Catch-up, each with its number and its word.
  if (alert === "catch-up" && MISSED_KINDS.every(([name]) => !values[name]))
    for (let slot = 1; slot <= CATCH_UP_LIMITS.slots; slot++) {
      const { count, kind } = catchUpSlotVariables(slot);
      const missed = MISSED_KINDS.find((words) => (words.slice(1) as readonly string[]).includes(variables[kind] ?? ""));
      if (missed) values[missed[0]] = variables[count] ?? "";
    }
  return { alert, values, variation: null };
}

/** What a built-in animation's card says with the animation's own samples, for a picture of it. Null for one that isn't a card. */
export function cardPicture(doc: AnimationDocument): CardNow | null {
  const card = cardOf(doc);
  return doc.kind === "html" && doc.fills === "card" && card ? cardSays(doc, cardFromAnimation(doc, doc.samples), {}, doc.samples, card.room) : null;
}

/** Nearer than this, ms, it is where it should be: starting it again from there would only be seen. */
const NEAR_MS = 50;

const onPage: DrawPage = (box, { html, played, closed, address, prepare, busy }) => {
  const look = closed
    ? createClosedPage(box, { played, files: lookFilesIn(html.html + html.css), address, prepare, busy })
    : createPageLook(box, { played, prepare, busy, fonts: (list) => loadThemeFonts(box.ownerDocument, list, address) });
  // A closed page has no address of its own to go by.
  addNamedFonts(look.root.ownerDocument, html.css, (asset) => {
    const url = address(asset);
    return url === null ? null : new URL(url, box.ownerDocument.baseURI).href;
  });
  look.use(html);
  return look;
};

interface Mover {
  put(at: number, held: boolean): void;
  leave(): void;
  end(): void;
}
/** Brings a card in, moves it about and takes it out, in the time of the whole play. `box`: as big as the card. */
function moveCard(box: HTMLElement, { comes, goes, bob }: AnimationCard, from: number, { lengthMs, inMs, outMs, stays }: CardTimes): Mover {
  const all: Animation[] = [];
  const by = ({ x, y }: AnimationCard["comes"]): Keyframe => ({ translate: `${x}px ${y}px` });
  const away = ({ scale }: AnimationCard["comes"]): Keyframe => ({ opacity: 0, scale: String(scale) });
  const rest = { opacity: 1, scale: "1" };
  const still: Keyframe = { translate: "0px 0px" };
  const add = (frames: Keyframe[], timing: KeyframeAnimationOptions): Animation | undefined => {
    // Not there in a test, where nothing is drawn.
    const made = (box.animate as HTMLElement["animate"] | undefined)?.call(box, frames, { easing: "ease-in-out", ...timing });
    if (made) all.push(made);
    return made;
  };
  add(
    [
      { ...away(comes), ...by(comes) },
      { ...rest, ...still },
    ],
    { delay: from, duration: Math.max(1, inMs - from), fill: "backwards" },
  );
  if (bob)
    add([still, by({ x: 0, y: bob.distance, scale: 1 })], {
      delay: inMs,
      duration: bob.eachWayMs,
      // It stands where it has got to when the card starts to go.
      iterations: stays ? Infinity : Math.max(0, lengthMs - outMs - inMs) / bob.eachWayMs,
      direction: "alternate",
      fill: "forwards",
      composite: "add",
    });
  const goesAt = (delay: number): Animation | undefined => {
    const timing: KeyframeAnimationOptions = { delay, duration: Math.max(1, outMs), fill: "forwards" };
    // From wherever that is.
    add([still, by(goes)], { ...timing, composite: "add" });
    return add([away(goes)], timing);
  };
  if (!stays && outMs > 0) goesAt(lengthMs - outMs);
  return {
    put(at, held) {
      for (const animation of all) {
        animation.currentTime = at;
        // One that is over would start again from the top.
        if (held || at >= Number(animation.effect?.getComputedTiming().endTime ?? 0)) animation.pause();
        else animation.play();
      }
    },
    leave: () => goesAt(0)?.play(),
    end() {
      for (const animation of all.splice(0)) animation.cancel();
    },
  };
}

/** `place`: an element at a point of the stage; `box`: as big as the card, held by its anchor there. */
function putCard({ outer, box }: Pick<CardPlace, "outer" | "box">, { x, y, anchor, scale }: AnimationCard): void {
  const { width, height } = cardSize(scale);
  outer.style.setProperty("translate", `${x}px ${y}px`);
  for (const [name, value] of Object.entries({
    left: `${-anchor[0] * width}px`,
    top: `${-anchor[1] * height}px`,
    width: `${width}px`,
    height: `${height}px`,
    "transform-origin": `${anchor[0] * 100}% ${anchor[1] * 100}%`,
    "--ss-look-scale": String(scale),
  }))
    box.style.setProperty(name, value);
}

/**
 * Draws the document in `root`, the stage. `look`: the layer of an alert's own look (decision 72), which moves as the card
 * does while the card is there out of sight; `still`: that look has a way in and out of its own.
 */
export function drawHtml(
  root: HTMLElement,
  doc: HtmlAnimation,
  text: Said,
  first: Variables,
  {
    timers,
    address,
    colours,
    look: own,
  }: {
    readonly timers: Timers;
    readonly address: AssetResolver;
    readonly colours: ThemeColours;
    readonly look?: { readonly place: CardPlace; readonly still: boolean } | undefined;
  },
  { theme: pageTheme, card: givenCard, lengthMs: asked, stays: holds = false, tags: given = "", draw = onPage }: HtmlPageOptions,
): HtmlPage {
  const dom = root.ownerDocument;
  const isCard = doc.fills === "card";
  const card = cardOf(doc);
  const set: OverlayThemeId | null = OVERLAY_THEME_IDS.find((id) => id === doc.set) ?? null;
  const closed = !isOurs(doc);
  const start = isCard ? (card?.fromMs ?? 0) : 0;
  const total = asked ?? doc.durationMs;
  const lengthMs = Math.max(1, total - start);
  const leaves = leavesOf(doc);
  const way: LookOwnWay | null = isCard && set ? overlayTheme(set).alertWay : null;
  const inMs = Math.min(lengthMs, Math.max(0, doc.comesInMs - start));
  const usual = { inMs, outMs: Math.min(lengthMs - inMs, Math.max(0, doc.durationMs - leaves)) };
  const times = { lengthMs, ...(way ? ownWayIn(way, lengthMs) : usual) };
  const theme = set ? alertThemeOf(pageTheme, set) : (pageTheme ?? plainTheme("marquee"));
  const clock = (): number => timers.steady?.() ?? timers.now();

  const div = (className: string, parent: HTMLElement = root): HTMLElement => {
    const element = dom.createElement("div");
    element.className = className;
    parent.append(element);
    return element;
  };

  // A card's effects are behind it, on the stage.
  const { effects: usualEffects, videos } = readAnimationTags(doc.html);
  const { effects: instead } = readAnimationTags(given);
  const effects = instead.length > 0 ? instead : usualEffects;
  const behind: DrawnTag[] = [];
  if (isCard || instead.length > 0) {
    const hostOf = (box: TagBox | null): HTMLElement => {
      const host = div("ss-anim__tag");
      const { x, y, width, height } = box ?? { x: 0, y: 0, ...doc.stage };
      for (const [name, value] of Object.entries({ left: x, top: y, width, height })) host.style.setProperty(name, `${value}px`);
      return host;
    };
    if (isCard) for (const tag of videos) behind.push({ kind: "video", tag, host: hostOf(null) });
    for (const tag of effects) behind.push({ kind: "effect", tag, host: hostOf(tag.box) });
  }

  const under = isCard ? div("ss-anim__under") : root;
  const outer = isCard ? div("ss-anim__layer", under) : root;
  const box = isCard ? div("ss-anim__box", outer) : root;
  if (isCard && card) putCard({ outer, box }, card);
  if (own && isCard) under.dataset.covered = "";

  const words = createPageWords(doc.lines);
  let variables = first;
  let said: CardSaid | null = givenCard ?? null;
  const soften = (): void => {
    // A theme's own card is as its theme has it, lamps that blink twice a second and all.
    if (doc.reduceFlashing && (closed || !isCard)) softenSteps(look.root);
  };
  const look = draw(box, {
    html: doc,
    played: isCard ? "alert" : "animation",
    closed,
    address,
    prepare: (content) => words.prepare(content),
    busy: (on) => {
      if (!on) soften();
    },
  });
  if (isCard) {
    // The page's own rules don't reach it, so its size is said on it.
    for (const [name, value] of Object.entries({
      inset: "0 auto auto 0",
      width: `${ALERT_LOOK_BOX.width}px`,
      height: `${ALERT_LOOK_BOX.height}px`,
      transform: `scale(${card?.scale ?? 1})`,
      "transform-origin": "0 0",
      visibility: "inherit",
    }))
      look.element.style.setProperty(name, value);
  }
  const covered = own && !isCard ? look.root.querySelector<HTMLElement>("[data-card]") : null;
  if (covered) covered.dataset.covered = "";

  const tagsIn = (name: string): HTMLElement[] => (isCard ? [] : [...look.root.querySelectorAll<HTMLElement>(name)]);
  const attributesOf = (element: Element): Map<string, string> => new Map([...element.attributes].map((a) => [a.name.toLowerCase(), a.value] as const));
  const tags: DrawnTag[] = [
    ...behind,
    ...tagsIn("ss-effect").flatMap((host): DrawnTag[] => {
      const tag = effectOf(attributesOf(host));
      return tag && instead.length === 0 ? [{ kind: "effect", tag, host }] : [];
    }),
    ...tagsIn("ss-video").flatMap((host): DrawnTag[] => {
      const tag = videoOf(attributesOf(host));
      return tag ? [{ kind: "video", tag, host }] : [];
    }),
  ];

  /** What moves as the card does: the card itself, and the streamer's own HTML in its place. */
  const movers: { readonly make: (stays: boolean) => Mover; now: Mover | null }[] = [];
  let staysNow: boolean | null = null;
  if (card) {
    const from = Math.max(0, card.fromMs - start);
    if (isCard && !way) movers.push({ make: (stays) => moveCard(box, card, from, { ...times, ...usual, stays }), now: null });
    if (own) {
      putCard(own.place, card);
      own.place.root.style.setProperty("width", `${doc.stage.width}px`);
      own.place.root.style.setProperty("height", `${doc.stage.height}px`);
      if (!own.still) movers.push({ make: (stays) => moveCard(own.place.box, card, from, { ...times, ...usual, stays }), now: null });
    }
  }
  const move = (at: number, held: boolean, stays: boolean): void => {
    for (const mover of movers) {
      if (staysNow !== stays || !mover.now) {
        mover.now?.end();
        mover.now = mover.make(stays);
      }
      mover.now.put(at, held);
    }
    staysNow = stays;
  };

  const roles = Object.fromEntries(Object.entries(THEME_COLOUR_VARS).map(([role, name]) => [name, colours[role as ThemeColourRole]]));
  const baseStyle = styleOf(theme, { size: null, align: "center", part: "alerts", alert: true }, (id) => address(id) ?? "");
  // A card is in the colours its theme gives an alert; what fills the stage has the page's four.
  const style = (isCard ? { "--ss-accent-2": colours["accent-2"], ...baseStyle } : { ...baseStyle, ...roles }) as LookState["style"];
  const state = (): LookState => {
    const own = words.texts(variables, text);
    if (!isCard && !said) return { texts: own, vars: {}, classes: [], pulse: [], lists: {}, style };
    const now = cardSays(doc, said ?? cardFromAnimation(doc, variables), text, variables, card?.room);
    const { texts, vars, classes, lists = {} } = now;
    // Where the item of a wishlist gift would say its picture's address, the picture is. While it can't be had, nothing is.
    const pieces = isCard && texts.picture ? { pieces: { picture: [{ text: "", picture: texts.picture, alone: true as const }] } } : {};
    return { texts: isCard ? { ...own, ...texts } : { ...texts, ...own }, vars, classes, pulse: [], lists, style, ...pieces };
  };

  /** By the clock, when its own time was 0; null while it is stopped. */
  let began: number | null = null;
  let waiting: ReturnType<Timers["set"]> | null = null;
  /** It goes on until it is told to leave. */
  let staying = false;
  const put = (at: number, held: boolean, stay: boolean): void => {
    words.settle(variables, text);
    staying = stay;
    look.play({ ...times, stays: staying, state: state(), at, held });
    move(at, held, staying);
    soften();
  };
  const stopWaiting = (): void => {
    if (waiting !== null) timers.clear(waiting);
    waiting = null;
  };
  const there = (yes: boolean): void => {
    if (isCard) outer.style.setProperty("visibility", yes ? "inherit" : "hidden");
  };
  const seek = (at: number, held: boolean, stay = holds && !held && at < leaves): void => {
    const to = at - start;
    if (!held && began !== null && Math.abs(clock() - began - to) < NEAR_MS) return;
    stopWaiting();
    began = held ? null : clock() - to;
    there(to >= 0);
    put(Math.max(0, to), held || to < 0, stay);
    if (held || to >= 0) return;
    waiting = timers.set(() => {
      waiting = null;
      there(true);
      put(0, false, stay);
    }, -to);
  };
  /** Where the play is when the animation is at `t`: a longer one waits where it leaves, a shorter one goes there early. */
  const playAt = (t: number, playing: boolean): number => {
    const { leavesAt } = doc;
    if (leavesAt === null || t < leavesAt || total === doc.durationMs) return t;
    const going = Math.max(0, total - (doc.durationMs - t));
    return t === leavesAt && !playing ? Math.min(leavesAt, going) : going;
  };
  const leave = (): void => {
    staying = false;
    look.leave();
    soften();
    for (const { now } of movers) now?.leave();
    // What takes it out is only theirs once: put anywhere else, they are made again.
    staysNow = null;
  };
  there(start === 0);
  put(0, true, false);

  return {
    tags,
    closed,
    follow(t, playing) {
      // Told to go while it waits: what is on it goes on from where it has got to.
      if (staying && playing && doc.leavesAt !== null && t >= doc.leavesAt) return leave();
      seek(playAt(t, playing), !playing);
    },
    wait(t) {
      // One that is going already is where it should be, however late the wait was noticed.
      if (began === null) seek(t, false, holds);
    },
    seek: (at, held) => seek(at, held),
    say(more, now) {
      variables = { ...variables, ...more };
      if (now) said = now;
      const moved = words.settle(variables, text);
      // Words that count down from 10 to 9 leave what is round them as wide as it was.
      for (const kept of isCard ? [] : look.root.querySelectorAll<HTMLElement>("[data-keep-width]")) {
        const { width } = kept.ownerDocument.defaultView?.getComputedStyle(kept) ?? {};
        if (width?.endsWith("px")) kept.style.setProperty("min-width", width);
      }
      look.show(state(), true);
      if (moved) look.view()?.fit();
    },
    fonts() {
      // Laid out, so the browser asks for the fonts its words are in.
      void look.root.offsetHeight;
      const { fonts } = look.root.ownerDocument;
      return fonts ? fontsComing(look.root.ownerDocument) : null;
    },
    fit: () => look.view()?.fit(),
    lines: () => linesOf(look, isCard && card ? { ...putAt(card), width: cardSize(card.scale).width } : { x: 0, y: 0, width: doc.stage.width }),
    wordsCut: () => wordsCut(look.view()?.built.words ?? []),
    uncover(atOnce) {
      for (const element of covered ? [covered] : isCard ? [under] : []) {
        if (atOnce) element.dataset.atOnce = "";
        delete element.dataset.covered;
      }
    },
    remove() {
      stopWaiting();
      for (const { now } of movers) now?.end();
      look.remove();
    },
  };
}

const putAt = ({ x, y, anchor, scale }: AnimationCard): { readonly x: number; readonly y: number } => {
  const { width, height } = cardSize(scale);
  return { x: x - anchor[0] * width, y: y - anchor[1] * height };
};

/** More words than any line has room for. */
const ENDLESS = "W".repeat(500);

/** How its lines fit, as they will on stream. It lays them out a few times over, so only when asked. `at`: where the page is on the stage. */
function linesOf(look: PageLook, at: { readonly x: number; readonly y: number; readonly width: number }): LineFit[] {
  const view = look.view();
  if (!view) return [];
  const host = look.root.getBoundingClientRect();
  const lines = (["title", "main", "second"] as const).flatMap((line): LineFit[] => {
    const node = view.built.words.find((w) => w.name === line)?.node;
    const element = node?.parentElement;
    if (!node || !element || node.data === "" || element.clientWidth === 0) return [];
    const { style } = element;
    const computed = look.root.ownerDocument.defaultView!.getComputedStyle(element);
    const clamp = Number.parseInt(computed.getPropertyValue("-webkit-line-clamp"), 10) || 0;
    const shrink = Number.parseFloat(style.getPropertyValue("--fit")) || 1;
    const linesThere = clamp ? Math.round(element.scrollHeight / Number.parseFloat(computed.lineHeight)) : 1;
    const rect = element.getBoundingClientRect();
    const by = host.width > 0 ? at.width / host.width : 1;
    const words = node.data;
    // On one line at full size: what it needs, and the most it could have.
    const wrap = style.getPropertyValue("white-space");
    style.setProperty("white-space", "nowrap");
    style.setProperty("--fit", "1");
    const needed = element.scrollWidth;
    node.data = ENDLESS;
    const room = element.clientWidth;
    node.data = words;
    if (wrap) style.setProperty("white-space", wrap);
    else style.removeProperty("white-space");
    const clippedLines = Math.max(0, linesThere - (clamp || 1));
    return [
      {
        line,
        shrink,
        overflowed: element.dataset.cut !== undefined || clippedLines > 0,
        clippedLines,
        maxLines: clamp || 1,
        room,
        needed,
        box: { x: at.x + (rect.left - host.left) * by, y: at.y + (rect.top - host.top) * by, width: rect.width * by, height: rect.height * by },
        element,
        node,
      },
    ];
  });
  view.fit();
  return lines;
}
