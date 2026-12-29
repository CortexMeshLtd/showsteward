/**
 * What widgets say to be drawn, for tests. A theme's HTML needs a browser, so what would go into it is kept here instead
 * (decision 91). Not exported from the package.
 */
import type { LookItem, PlayerTheme } from "@showsteward/protocol";
import type { Draw, Drawing } from "../looks/drawings.js";
import type { LookNow } from "../looks/look-now.js";
import type { ThemeKind } from "../themes/theme-html.js";
import type { WidgetDefinition } from "../widgets/types.js";
import { widgetHarness, type FakeElement } from "./fake-dom.js";

export interface Drawn {
  readonly kind: ThemeKind;
  theme: PlayerTheme | null;
  /** Null: nothing is on show. */
  now: LookNow | null;
  /** How it is played, for one with moments of its own. */
  played: { readonly times: Parameters<Drawing["play"]>[1]; readonly at: number } | null;
  /** The live elements that are in the theme's HTML. */
  readonly places: Map<string, FakeElement>;
}

export function fakeDraw() {
  const all = new Map<unknown, Drawn>();
  const draw: Draw = (container, kind) => {
    const drawn: Drawn = { kind, theme: null, now: null, played: null, places: new Map() };
    all.set(container, drawn);
    return {
      theme: (theme) => void (drawn.theme = theme),
      say: (now) => void (drawn.now = now),
      play: (now, times, at) => void Object.assign(drawn, { now, played: { times, at } }),
      vars: (vars) => void (drawn.now &&= { ...drawn.now, vars: { ...drawn.now.vars, ...vars } }),
      place: (name, element) => void (element ? drawn.places.set(name, element as unknown as FakeElement) : drawn.places.delete(name)),
      remove: () => void all.delete(container),
    };
  };
  return {
    draw,
    /** By the widget's container. */
    of: (container: unknown): Drawn | undefined => all.get(container),
    /** Every word a widget says outside its lists. */
    words: (container: unknown): string | undefined => {
      const now = all.get(container)?.now;
      return now ? Object.values(now.texts).join("") : undefined;
    },
  };
}

/** The harness for one widget type, with what it says. */
export function drawnHarness(definitions: readonly WidgetDefinition<unknown>[]) {
  const drawn = fakeDraw();
  const h = widgetHarness(definitions, drawn.draw);
  const of = (id: string): Drawn => {
    const there = drawn.of(h.root(id));
    if (!there) throw new Error(`the theme doesn't draw ${id}`);
    return there;
  };
  return {
    ...h,
    /** Null: nothing is on show. */
    shows: (id: string) => of(id).now,
    says(id: string): LookNow {
      const { now } = of(id);
      if (!now) throw new Error(`${id} shows nothing`);
      return now;
    },
    /** A list's items as "their words | class class". */
    rows: (id: string, list: string): string[] =>
      (of(id).now?.lists?.[list] ?? []).map(({ texts, classes }) => `${Object.values(texts).filter(Boolean).join(" ")} | ${classes.join(" ")}`),
    /** A list's items, whole. */
    items: (id: string, list: string): readonly LookItem[] => of(id).now?.lists?.[list] ?? [],
    placed: (id: string, name: string) => of(id).places.get(name),
  };
}
