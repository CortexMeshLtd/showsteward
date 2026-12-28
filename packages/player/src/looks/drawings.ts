/**
 * The widgets of a page as its theme draws them (decision 91). A widget says what it has to say (LookNow); which HTML that
 * goes into, and in what colours and fonts, is worked out here, so no widget knows of any theme.
 */
import {
  drawnTheme,
  isLookType,
  lookIsPlayed,
  themeStyle,
  type DrawnTheme,
  type LookLists,
  type LookPlay,
  type LookState,
  type LookTrial,
  type OwnThemePart,
  type PlayerTheme,
} from "@showsteward/protocol";
import { themeHtml } from "../themes/index.js";
import type { ThemeKind } from "../themes/theme-html.js";
import type { LookNow } from "./look-now.js";
import { createPageLook } from "./page-look.js";
import { createTeller } from "./teller.js";

/** The media library's files, on the page's own server. */
export const assetAddress = (id: string): string => `/assets/${encodeURIComponent(id)}`;

/** One widget, drawn. */
export interface Drawing {
  /** The theme it is in from now on. */
  theme(theme: PlayerTheme): void;
  /** `lists`: for a widget that keeps its own. Null: it shows nothing. */
  say(now: LookNow | null, lists?: () => LookLists): void;
  /** Plays it from `at` ms in, for one with moments of its own: a sound's small alert. */
  play(now: LookNow, times: Pick<LookPlay, "lengthMs" | "inMs" | "outMs" | "stays">, at: number): void;
  /** A live element of the widget's, such as a video, where the theme has a place for it. Null takes it away. */
  slot(name: string, element: HTMLElement | null): void;
  remove(): void;
}
export type Draw = (container: HTMLElement, kind: ThemeKind) => Drawing;

/** The same theme said again is the same one: working it out is for when it changes. */
const worked = new WeakMap<PlayerTheme, DrawnTheme>();
export function themeDrawn(theme: PlayerTheme): DrawnTheme {
  let drawn = worked.get(theme);
  if (!drawn) worked.set(theme, (drawn = drawnTheme(theme)));
  return drawn;
}

export const partOf = (now: Pick<LookNow, "part">): OwnThemePart => now.part ?? "widgets";
/** `alert`: it is an alert's card, which has a bigger shadow than a widget. */
export type Styled = Pick<LookNow, "size" | "exact" | "align" | "side" | "part" | "colour"> & { readonly alert?: true };
export const styleOf = (theme: PlayerTheme, now: Styled, asset: ((id: string) => string) | null, trial?: LookTrial): LookState["style"] => {
  const tried = trial && { ...trial, font: trial.font === "theme" ? undefined : trial.font };
  return themeStyle(
    themeDrawn(theme),
    {
      part: partOf(now),
      size: now.size,
      exact: now.exact,
      align: now.align,
      side: now.side,
      colour: now.colour,
      trial: tried,
      ...(now.alert ? { alert: true } : {}),
    },
    asset,
  );
};

const NO_LISTS = (): LookLists => ({});

export const drawOnPage: Draw = (container, kind) => {
  const look = createPageLook(container, isLookType(kind) && lookIsPlayed(kind) ? { played: kind } : {});
  const teller = createTeller();
  const slots = new Map<string, HTMLElement>();
  let theme: PlayerTheme | null = null;
  let last: { readonly now: LookNow | null; readonly lists: () => LookLists } | null = null;
  /** What plays, and when it began by the page's clock. */
  let run: { readonly now: LookNow; readonly times: Parameters<Drawing["play"]>[1]; readonly began: number } | null = null;
  /** As it was last worked out: a chat line changes none of it. */
  let styled: { readonly key: string; readonly style: LookState["style"] } | null = null;
  const style = (now: LookNow): LookState["style"] => {
    const key = [now.size, now.exact, now.align, now.side, now.part, now.colour].join();
    if (styled?.key !== key) styled = { key, style: styleOf(theme!, now, assetAddress) };
    return styled.style;
  };
  const say = (): void => {
    if (!last || !theme) return;
    const { now, lists } = last;
    look.show(teller.tell(now, lists, () => style(now!)));
  };
  const play = (): void => {
    if (!run || !theme) return;
    const { now, times, began } = run;
    const { texts, vars, classes, lists = {} } = now;
    look.play({ ...times, state: { texts, vars, classes, pulse: [], lists, style: style(now) }, at: performance.now() - began, held: false });
  };
  return {
    theme(next) {
      if (next === theme) return;
      theme = next;
      styled = null;
      look.use(themeHtml(next.look, kind));
      if (last?.now) look.style(style(last.now));
      play();
    },
    say(now, lists = NO_LISTS) {
      last = { now, lists };
      if (run && !now) look.rest();
      run = null;
      say();
    },
    play(now, times, at) {
      last = null;
      run = { now, times, began: performance.now() - at };
      play();
    },
    slot(name, element) {
      const before = slots.get(name);
      if (before === element) return;
      before?.remove();
      slots.delete(name);
      if (!element) return;
      element.slot = name;
      slots.set(name, element);
      look.element.append(element);
    },
    remove: () => look.remove(),
  };
};
