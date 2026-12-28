/**
 * The card of an alert from a built-in theme's set, drawn from that theme's HTML (decision 91) where the document has its
 * card, while everything else of the document goes on as it is. An animation copied to "Mine" is an ordinary document, and
 * is drawn from its own layers.
 *
 * Its CSS animations go by the animation's clock: it is told whenever that starts, stops or is put somewhere else, and runs
 * by itself in between. It counts from when the card arrives, and in the time of the whole alert, so while a longer alert
 * waits at its exit marker its bulbs go on. A theme that brings its alerts in by its own CSS (OverlayThemeInfo.alertWay) isn't
 * moved by the document at all.
 */
import {
  ALERT_CARD_LAYERS,
  ALERT_LOOK_BOX,
  alertCardValues,
  alertThemeOf,
  BIG_WIN_VARIANT,
  builtInAnimation,
  CATCH_UP_LIMITS,
  catchUpSlotVariables,
  EXIT_MARKER,
  MILESTONE_VARIANT,
  MISSED_KINDS,
  OVERLAY_THEME_IDS,
  overlayTheme,
  ownWayIn,
  type AnimationDocument,
  type AnimationPlayCard,
  type AnyAlertKey,
  type GroupLayer,
  type LookOwnWay,
  type LookPlay,
  type LookState,
  type OverlayThemeId,
  type PlayerTheme,
} from "@showsteward/protocol";
import type { CardNow, CardTimes } from "../looks/alert-cards.js";
import { styleOf } from "../looks/drawings.js";
import { createPageLook, loadThemeFonts, type PageLook } from "../looks/page-look.js";
import type { Timers } from "../ports.js";
import { themeHtml } from "../themes/index.js";
import { cardGroup, cardSays, cardScale, cardTimes, fadesIn } from "./card-look.js";
import type { AssetResolver, Rect, TextFit } from "./render.js";
import type { Variables } from "./text.js";

/** What an alert's card says, without a look of the streamer's own. */
export type CardSaid = Omit<AnimationPlayCard, "look">;
export type DrawCard = (box: HTMLElement, address: AssetResolver) => PageLook;

export interface ThemeCardOptions {
  /** The page's theme. An alert of another theme's set is drawn as that one, plain unless the page's is the streamer's own. */
  readonly theme?: PlayerTheme | null | undefined;
  /** What the Core says of the alert. Left out, it is worked out from the animation. */
  readonly card?: CardSaid | null | undefined;
  /** How long the alert is, where that isn't the animation's own length. */
  readonly lengthMs?: number | null | undefined;
  /** For tests: instead of the theme's own. */
  readonly way?: LookOwnWay | null;
  readonly draw?: DrawCard | undefined;
}

/** One of a card's lines, as it fits (layout-report.ts). */
export interface CardLine {
  readonly id: string;
  readonly fit: TextFit;
  /** In the box the card is drawn in. */
  readonly box: Rect;
  /** Its words, and the node they are in. */
  readonly element: HTMLElement;
  readonly node: Text;
}

export interface ThemeCard {
  readonly scale: number;
  /** When it is first there, for one that comes and goes by itself; null for one the document moves. */
  readonly ownFrom: number | null;
  draw(box: HTMLElement): void;
  /** The animation is at `t`, and goes on from there or not. */
  follow(t: number, playing: boolean): void;
  /** The animation waits at `t` while the alert goes on. */
  wait(t: number): void;
  /** Put somewhere in the alert's own time, which goes on while the animation waits at its exit marker. */
  seek(at: number, held: boolean): void;
  say(variables: Variables, card?: CardSaid | null): void;
  /** Its fonts on their way, if any. */
  fonts(): Promise<unknown> | null;
  /** Measures its words again. */
  fit(): void;
  lines(): CardLine[];
  remove(): void;
}

/** The theme whose HTML a document's card is drawn from, or null for one drawn from its layers. */
export function cardThemeOf(doc: AnimationDocument): OverlayThemeId | null {
  const set = OVERLAY_THEME_IDS.find((id) => id === doc.set);
  return set && doc.group !== "mine" && cardGroup(doc) ? set : null;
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

/** When a card first shows: a big one waits for the particles. */
function arrives(group: GroupLayer): number {
  const { fade } = fadesIn(group);
  const seen = fade.findIndex((f) => f.value > 0.02);
  return seen > 0 ? fade[seen - 1]!.t : 0;
}

/** How wide the card may be, in its own px. */
const roomOf = (group: GroupLayer, scale: number): number => Math.round(((group.fit?.maxWidth ?? ALERT_LOOK_BOX.width * scale) / scale) * 100) / 100;

/** What a built-in animation's card says with the animation's own samples, for a picture of it. Null for one no theme draws. */
export function cardPicture(doc: AnimationDocument): CardNow | null {
  const group = cardThemeOf(doc) && cardGroup(doc);
  return group ? cardSays(doc, cardFromAnimation(doc, doc.samples), {}, doc.samples, roomOf(group, cardScale(doc, group))) : null;
}

/** Nearer than this, ms, it is where it should be: starting it again from there would only be seen. */
const NEAR_MS = 50;
/** More words than any card has room for. */
const ENDLESS = "W".repeat(500);

export function createThemeCard(
  doc: AnimationDocument,
  text: Readonly<Record<string, string>>,
  first: Variables,
  { timers, assetUrl }: { readonly timers: Timers; readonly assetUrl: AssetResolver },
  { theme: page, card, lengthMs: asked, way: given, draw = typeof ShadowRoot === "undefined" ? undefined : onPage }: ThemeCardOptions,
): ThemeCard | null {
  const set = cardThemeOf(doc);
  const group = cardGroup(doc);
  if (!set || !group || !draw) return null;
  const theme = alertThemeOf(page, set);
  const scale = cardScale(doc, group);
  const room = roomOf(group, scale);
  const way = given === undefined ? overlayTheme(set).alertWay : given;
  const start = arrives(group);
  const total = asked ?? doc.durationMs;
  const lengthMs = Math.max(1, total - start);
  const own = cardTimes(doc, total, false, "animation");
  const times: CardTimes = { lengthMs, stays: false, ...(way ? ownWayIn(way, lengthMs) : { inMs: Math.max(0, own.inMs - start), outMs: own.outMs }) };
  const exit = doc.markers.find((m) => m.name === EXIT_MARKER)?.t;
  const clock = (): number => timers.steady?.() ?? timers.now();

  let variables = first;
  let said: CardSaid | null = card ?? null;
  let look: PageLook | null = null;
  /** By the clock, when its own time was 0; null while it is stopped. */
  let began: number | null = null;
  let waiting: ReturnType<Timers["set"]> | null = null;

  const state = (): LookState => {
    const now = cardSays(doc, said ?? cardFromAnimation(doc, variables), text, variables, room);
    const { texts, vars, classes, lists = {} } = now;
    const style = styleOf(theme, { size: null, align: "center", part: "alerts", alert: true }, (id) => assetUrl(id) ?? "");
    return { texts, vars, classes, pulse: [], lists, style };
  };
  const put = (at: number, held: boolean): void => look?.play({ ...times, state: state(), at, held } satisfies LookPlay);
  const stopWaiting = (): void => {
    if (waiting !== null) timers.clear(waiting);
    waiting = null;
  };
  const seek = (at: number, held: boolean): void => {
    const to = at - start;
    if (!held && began !== null && Math.abs(clock() - began - to) < NEAR_MS) return;
    stopWaiting();
    began = held ? null : clock() - to;
    put(Math.max(0, to), held || to < 0);
    if (held || to >= 0) return;
    waiting = timers.set(() => {
      waiting = null;
      put(0, false);
    }, -to);
  };
  /** Where the alert is when the animation is at `t`: a longer one waits at the exit marker, a shorter one goes there early. */
  const alertAt = (t: number, playing: boolean): number => {
    if (exit === undefined || t < exit || total === doc.durationMs) return t;
    const leaves = Math.max(0, total - (doc.durationMs - t));
    return t === exit && !playing ? Math.min(exit, leaves) : leaves;
  };

  return {
    scale,
    ownFrom: way ? start : null,
    draw(box) {
      look = draw(box, assetUrl);
      const { style } = look.element;
      // The page's own rules don't reach it, so what the stage does to its layers is said again.
      for (const [name, value] of Object.entries({
        inset: "0 auto auto 0",
        width: `${ALERT_LOOK_BOX.width}px`,
        height: `${ALERT_LOOK_BOX.height}px`,
        transform: `scale(${scale})`,
        "transform-origin": "0 0",
        visibility: "inherit",
      }))
        style.setProperty(name, value);
      look.use(themeHtml(set, "alert"));
      put(0, true);
    },
    follow: (t, playing) => seek(alertAt(t, playing), !playing),
    wait(t) {
      // One that is going already is where it should be, however late the wait was noticed.
      if (began === null) seek(t, false);
    },
    seek,
    say(more, now) {
      variables = { ...variables, ...more };
      if (now) said = now;
      look?.show(state(), true);
    },
    fonts() {
      // Laid out, so the browser asks for the fonts its words are in.
      void look?.element.offsetHeight;
      const { fonts } = look?.element.ownerDocument ?? {};
      const coming = fonts ? [...fonts].filter((font) => font.status === "loading") : [];
      return coming.length === 0 ? null : Promise.allSettled(coming.map((font) => font.loaded));
    },
    fit: () => look?.view()?.fit(),
    lines: () => (look ? linesOf(look, scale) : []),
    remove() {
      stopWaiting();
      look?.remove();
      look = null;
    },
  };
}

const onPage: DrawCard = (box, address) => createPageLook(box, { played: "alert", fonts: (list) => loadThemeFonts(box.ownerDocument, list, address) });

/** How the main and the second line fit, as they will on stream. It lays the card out a few times over, so only when asked. */
function linesOf(look: PageLook, scale: number): CardLine[] {
  const view = look.view();
  if (!view) return [];
  const host = look.element.getBoundingClientRect();
  const lines = (["main", "second"] as const).flatMap((name): CardLine[] => {
    const node = view.built.words.find((w) => w.name === name)?.node;
    const element = node?.parentElement;
    if (!node || !element || node.data === "" || element.clientWidth === 0) return [];
    const { style } = element;
    const computed = getComputedStyle(element);
    const clamp = Number.parseInt(computed.getPropertyValue("-webkit-line-clamp"), 10) || 0;
    const shrink = Number.parseFloat(style.getPropertyValue("--fit")) || 1;
    const linesThere = clamp ? Math.round(element.scrollHeight / Number.parseFloat(computed.lineHeight)) : 1;
    const rect = element.getBoundingClientRect();
    const by = host.width > 0 ? (ALERT_LOOK_BOX.width * scale) / host.width : 1;
    const words = node.data;
    // On one line at full size: what it needs, and the most it could have.
    const wrap = style.getPropertyValue("white-space");
    style.setProperty("white-space", "nowrap");
    style.setProperty("--fit", "1");
    const needed = element.scrollWidth;
    node.data = ENDLESS;
    const most = element.clientWidth;
    node.data = words;
    if (wrap) style.setProperty("white-space", wrap);
    else style.removeProperty("white-space");
    const clippedLines = Math.max(0, linesThere - (clamp || 1));
    return [
      {
        id: ALERT_CARD_LAYERS[name],
        fit: { shrink, overflowed: element.dataset.cut !== undefined || clippedLines > 0, clippedLines, room: most, needed },
        box: { x: (rect.left - host.left) * by, y: (rect.top - host.top) * by, width: rect.width * by, height: rect.height * by },
        element,
        node,
      },
    ];
  });
  view.fit();
  return lines;
}
