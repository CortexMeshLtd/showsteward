/**
 * The widget host: turns the list of placed widgets for this page's view into live widget
 * instances. New ids are mounted, changed props are passed to update (or the widget is
 * re-created), placement changes only move the container, missing ids are unmounted. The host is the
 * only writer of a container's hidden state, z-index, position and size.
 *
 * Isolation: anything a widget runs through the host (mount, update, unmount, frame and event
 * callbacks, timers) is guarded. A widget that throws is reported and removed, and the rest of the
 * page carries on. It is tried again after a wait (RETRY_WAITS_MS), at once when its type or props
 * change, and when the Core starts again; until it is back, problems() says why it is missing. One the
 * page can't draw at all (a type it doesn't know, settings it can't read) waits for new ones.
 */
import { ok, type LookFrame, type LookLists, type PlayerTheme, type Result } from "@showsteward/protocol";
import type { AudioGraph } from "../audio/audio-graph.js";
import type { EventBus } from "../events/event-bus.js";
import type { FrameLoop } from "../frames/frame-loop.js";
import type { PlacedWidget, Placement } from "../layout/layout.js";
import type { AlertCards } from "../looks/alert-cards.js";
import { themeDrawn, type Draw, type Drawing } from "../looks/drawings.js";
import { lookNow } from "../looks/values.js";
import { createLivePlaces, type LivePlaces } from "../looks/live-places.js";
import type { Looks, WidgetCover } from "../looks/looks.js";
import type { TimerHandle, Timers } from "../ports.js";
import { createSoundsBoard, type SoundsBoard } from "../sounds/board.js";
import { isThemeKind } from "../themes/theme-html.js";
import { sidedNow, themeOfWidget } from "./look.js";
import type { WidgetRegistry } from "./registry.js";
import type { RecentChatLine } from "./chat-history.js";
import type { RawProps, WidgetContext, WidgetDefinition, WidgetInstance } from "./types.js";

/** Creates, places and removes widget containers (the DOM version is in browser.ts). */
export interface Surface {
  create(id: string, type: string): HTMLElement;
  place(element: HTMLElement, placement: Placement): void;
  /** The widget is in a theme of its own, as one in the Studio's previews is: its colours and font for all that is in it. Null: the page's again. */
  theme?(element: HTMLElement, theme: PlayerTheme | null): void;
  remove(element: HTMLElement): void;
  /** O-21: fades a container out, hides it at once, fades it in from there, or ends the fade. Without it layouts change at once. */
  fade?(element: HTMLElement, to: "out" | "hide" | "in" | "done", ms: number): void;
}

export interface WidgetServices {
  readonly timers: Timers;
  readonly frames: FrameLoop;
  readonly events: EventBus;
  readonly audio: AudioGraph | null;
  readonly recentChat?: () => readonly RecentChatLine[];
  /** The page's sounds board (sounds/board.ts); default: one of the host's own. */
  readonly sounds?: SoundsBoard;
  /** Decision 72: alerts' own looks (looks/alert-cards.ts). */
  readonly cards?: AlertCards | null;
}

/** How long a widget that stopped after an error stays away before it is tried again; the last wait repeats. */
export const RETRY_WAITS_MS = [5_000, 60_000, 5 * 60_000] as const;
/** One that has worked for this long since it came back starts from the first wait again. */
const SETTLED_MS = 10 * 60_000;

export interface WidgetHostDeps {
  readonly registry: WidgetRegistry;
  readonly surface: Surface;
  readonly services: WidgetServices;
  readonly report: (message: string) => void;
  /** problems() has changed other than by a report: a widget came back, or a missing one is no longer wanted. */
  readonly onRecovered?: () => void;
  /** Draws what a widget says in the theme's HTML (decision 91, ../looks/drawings.ts). Left out: nothing is drawn, as in most tests. */
  readonly draw?: Draw;
  /** Decision 72: what lays a look of the streamer's own over a widget. Without it, the built-in look always shows. */
  readonly cover?: Looks["cover"];
}

export interface WidgetHost {
  /** Make the live widgets match this list. While `change` is fading the old ones out, the list is what it ends with. */
  apply(widgets: readonly PlacedWidget[]): void;
  /**
   * O-21: another layout shows. What leaves or moves fades out for `ms`, then the list is applied and
   * what came or moved fades in for `ms`. A widget that is in the same place in both stays as it is.
   * What comes is there from the start, unseen, so an event just after the change reaches it.
   */
  change(widgets: readonly PlacedWidget[], ms: number): void;
  /** Removes every widget now. */
  clear(): void;
  /** Ids of the widgets currently mounted, in mount order. */
  mounted(): string[];
  /** The scene this page is in comes on stream (WidgetInstance.comesOnAir). */
  comesOnAir(): void;
  /** A widget has something on show or waiting (WidgetInstance.busy). */
  busy(): boolean;
  /** The theme everything is drawn in, unless a widget has one of its own. */
  theme(theme: PlayerTheme | null): void;
  /** Why each widget that should be on the page isn't, for as long as it isn't. */
  problems(): string[];
  /** Tries every widget that stopped after an error again now: the Core has started again. */
  retry(): void;
  dispose(): void;
}

interface Live {
  readonly id: string;
  readonly type: string;
  readonly element: HTMLElement;
  readonly definition: WidgetDefinition<unknown>;
  readonly cleanups: Set<() => void>;
  /** As it was last asked for. */
  widget: PlacedWidget;
  placement: Placement;
  instance: WidgetInstance<unknown> | null;
  cover: WidgetCover | null;
  /** Null for one that draws all of itself: the animation stage. */
  drawing: Drawing | null;
  /** The small things it draws itself (WidgetContext.draw). */
  readonly drawings: Set<Drawing>;
  /** The looks over those, and the elements of the widget's own that are in whichever is on show. */
  readonly covers: Set<{ again(): void; remove(): void }>;
  readonly places: LivePlaces;
  propsKey: string;
  /** The theme of its own that its element has the colours of; "" for none. */
  themeKey: string;
  gone: boolean;
}

/** A widget that should be on the page and isn't. */
interface Missing {
  /** Its type and props: other ones are tried at once. */
  readonly signature: string;
  readonly why: string;
  /** As it is wanted now. */
  widget: PlacedWidget;
  /** Null for one that only new settings can help. */
  timer: TimerHandle | null;
}

export function describeError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > 300 ? `${text.slice(0, 299)}…` : text;
}

const keyOf = (props: RawProps): string => {
  try {
    return JSON.stringify(props);
  } catch {
    return String(Math.random()); // cannot happen for feed data; never equal, so it updates
  }
};

export function createWidgetHost(deps: WidgetHostDeps): WidgetHost {
  const { registry, surface, services, report } = deps;
  /** Where the page's sounds, their small alerts and their videos meet (decision record 66): one for the page. */
  const sounds = services.sounds ?? createSoundsBoard();
  const lives = new Map<string, Live>();
  /** Widgets that keep others in front of them (WidgetContext.keepInFront). */
  const fronts = new Set<{ readonly own: Live; readonly which: (container: HTMLElement) => boolean }>();
  const failed = new Map<string, Missing>();
  /** How often each widget was tried again, and when it last was, so one that always fails is tried less and less. */
  const tries = new Map<string, { readonly signature: string; readonly count: number; readonly at: number }>();
  /** The widgets wanted now, by id: what a try again puts back. */
  let wantedNow: ReadonlyMap<string, PlacedWidget> = new Map();

  /** Puts a container where the layout says, in front of any widget that keeps it there. */
  const place = (live: Live) => {
    let { layer } = live.placement;
    for (const { own, which } of fronts) if (own !== live && which(live.element)) layer = Math.max(layer, own.placement.layer + 1);
    surface.place(live.element, layer === live.placement.layer ? live.placement : { ...live.placement, layer });
  };
  const placeAll = () => {
    for (const live of lives.values()) place(live);
  };

  const signature = (w: { type: string; props: RawProps }) => `${w.type}\u0000${keyOf(w.props)}`;

  const teardown = (live: Live) => {
    if (live.gone) return;
    live.gone = true;
    if (lives.get(live.id) === live) lives.delete(live.id);
    try {
      live.instance?.unmount?.();
    } catch (error) {
      report(`Widget "${live.id}" (${live.type}) failed while being removed: ${describeError(error)}`);
    }
    for (const cleanup of live.cleanups) cleanup();
    live.cleanups.clear();
    live.cover?.remove();
    for (const cover of live.covers) cover.remove();
    live.drawing?.remove();
    for (const drawing of live.drawings) drawing.remove();
    surface.remove(live.element);
  };

  const steady = (): number => services.timers.steady?.() ?? services.timers.now();

  /** Notes why a widget is missing. `again`: it may work another time, so it is tried after a wait. */
  const miss = (widget: PlacedWidget, why: string, again: boolean) => {
    const sig = signature(widget);
    const entry: Missing = { signature: sig, why, widget, timer: null };
    if (again) {
      const last = tries.get(widget.id);
      const count = last?.signature === sig && steady() - last.at < SETTLED_MS ? last.count : 0;
      const wait = RETRY_WAITS_MS[Math.min(count, RETRY_WAITS_MS.length - 1)]!;
      entry.timer = services.timers.set(() => {
        if (failed.get(widget.id) !== entry) return;
        tries.set(widget.id, { signature: sig, count: count + 1, at: steady() });
        tryAgain(widget.id, entry);
      }, wait);
    }
    forget(widget.id);
    failed.set(widget.id, entry);
    // After it is noted, so a status sent for the report has it.
    report(why);
  };

  /** Drops the note that a widget is missing; true when there was one. */
  const forget = (id: string): boolean => {
    const entry = failed.get(id);
    if (!entry) return false;
    if (entry.timer !== null) services.timers.clear(entry.timer);
    return failed.delete(id);
  };

  const tryAgain = (id: string, entry: Missing) => {
    // While a change of layout fades, what is on the page is that change's: a moment later will do.
    if (turn) {
      entry.timer = services.timers.set(() => {
        if (failed.get(id) === entry) tryAgain(id, entry);
      }, 1_000);
      return;
    }
    forget(id);
    mount(entry.widget);
    if (!failed.has(id)) deps.onRecovered?.();
  };

  const isolate = (live: Live, error: unknown) => {
    if (live.gone) return;
    teardown(live);
    const widget = wantedNow.get(live.id) ?? live.widget;
    miss(
      // Its own type and props: newer ones on their way are tried as soon as they are applied.
      { ...widget, type: live.type, props: live.widget.props },
      `Widget "${live.id}" (${live.type}) stopped after an error: ${describeError(error)}`,
      true,
    );
  };

  /** Runs widget code for a live widget; a throw removes the widget. */
  const guard =
    <A extends unknown[]>(live: Live, run: (...args: A) => void) =>
    (...args: A) => {
      if (live.gone) return;
      try {
        run(...args);
      } catch (error) {
        isolate(live, error);
      }
    };

  /** Ties a subscription to the widget's life; the returned function ends it early. */
  const track = (live: Live, stop: () => void): (() => void) => {
    const once = () => {
      if (!live.cleanups.delete(once)) return;
      stop();
    };
    live.cleanups.add(once);
    return once;
  };

  const contextFor = (live: Live): WidgetContext => ({
    id: live.id,
    element: live.element,
    now: () => services.timers.now(),
    steady: () => services.timers.steady?.() ?? services.timers.now(),
    frames: (onFrame) =>
      live.gone
        ? () => {}
        : track(
            live,
            services.frames.demand(onFrame, (error) => isolate(live, error)),
          ),
    on: (type, handler) =>
      live.gone
        ? () => {}
        : track(
            live,
            services.events.on(type, handler, (error) => isolate(live, error)),
          ),
    later(run, ms) {
      if (live.gone) return () => {};
      let cancel = () => {};
      const handle = services.timers.set(() => {
        cancel();
        guard(live, run)();
      }, ms);
      cancel = track(live, () => services.timers.clear(handle));
      return cancel;
    },
    audio: services.audio,
    recentChat: () => services.recentChat?.() ?? [],
    // A widget's places on the board end with it, like its subscriptions.
    sounds: {
      addAlertSpot: (spot) => (live.gone ? () => {} : track(live, sounds.addAlertSpot(spot))),
      addScreen: (screen) => (live.gone ? () => {} : track(live, sounds.addScreen(screen))),
      alertSpot: () => sounds.alertSpot(),
      screen: () => sounds.screen(),
    },
    keepInFront(which) {
      if (live.gone) return () => {};
      const front = { own: live, which };
      fronts.add(front);
      placeAll();
      return track(live, () => {
        fronts.delete(front);
        placeAll();
      });
    },
    listsChanged() {
      say(live);
      live.cover?.changed();
    },
    theme: () => themeDrawn(themeOfWidget(live.widget, pageTheme)),
    place: (name, element) => live.places.set(name, element),
    varsChanged(vars) {
      live.drawing?.vars(vars);
      live.cover?.vars(vars);
    },
    playerTheme: () => themeOfWidget(live.widget, pageTheme),
    draw(container, kind) {
      if (live.gone || !deps.draw) return null;
      const drawing = deps.draw(container, kind);
      drawing.theme(themeOfWidget(live.widget, pageTheme));
      live.drawings.add(drawing);
      return {
        ...drawing,
        remove() {
          live.drawings.delete(drawing);
          drawing.remove();
        },
      };
    },
    cover(container, kind, shows, turned) {
      const made = live.gone ? undefined : deps.cover?.(container, undefined, shows, turned);
      if (!made) return null;
      let look: LookFrame | null = null;
      // In the theme and the place its widget has by now.
      const again = (): void => {
        const { lookFrame: _none, ...widget } = live.widget;
        made.set({ ...widget, type: kind, ...(look ? { lookFrame: look } : {}) });
      };
      const kept = {
        again,
        remove: () => {
          live.covers.delete(kept);
          made.remove();
        },
      };
      live.covers.add(kept);
      return {
        look(frame) {
          look = frame;
          again();
        },
        changed: () => made.changed(),
        place: (name, element) => made.place(name, element),
        remove: kept.remove,
      };
    },
    cards: services.cards ?? null,
    report,
  });

  const parseProps = (definition: WidgetDefinition<unknown>, raw: RawProps): Result<unknown> => {
    try {
      return definition.props ? definition.props(raw) : ok(raw);
    } catch (error) {
      return { ok: false, error: describeError(error) };
    }
  };

  let pageTheme: PlayerTheme | null = null;
  const listsOf = (live: Live) => (): LookLists => live.instance?.lists?.() ?? {};
  /** Draws what a widget says now. */
  const say = (live: Live): void => {
    if (live.gone || !live.drawing || !live.instance) return;
    const { instance, drawing, widget } = live;
    guard(live, () =>
      drawing.say(sidedNow(instance.shows ? instance.shows() : lookNow(live.type, widget.props, services.timers.now()), widget), listsOf(live)),
    )();
  };
  /** The same, in the theme it has by now. */
  const draw = (live: Live): void => {
    if (live.gone) return;
    const theme = themeOfWidget(live.widget, pageTheme);
    live.drawing?.theme(theme);
    for (const drawing of live.drawings) drawing.theme(theme);
    guard(live, () => live.instance?.themed?.())();
    say(live);
  };

  /** Over a widget that is there, so that one shows whenever the look can't. */
  const cover = (live: Live) => {
    draw(live);
    if (live.gone) return;
    const shows = live.instance?.shows && (() => live.instance?.shows?.() ?? null);
    if (live.widget.lookFrame)
      live.cover ??=
        deps.cover?.(
          live.element,
          () => live.instance?.lists?.() ?? {},
          shows,
          () => live.places.again(),
        ) ?? null;
    live.cover?.set(live.widget);
    for (const small of live.covers) small.again();
  };

  /** Before it draws anything in them. */
  const colour = (live: Live, { theme }: PlacedWidget): void => {
    const key = theme ? JSON.stringify(theme) : "";
    if (key === live.themeKey) return;
    live.themeKey = key;
    surface.theme?.(live.element, theme ?? null);
  };

  const mount = (w: PlacedWidget) => {
    const definition = registry.get(w.type);
    if (!definition) return miss(w, `Widget "${w.id}" has a type this page does not know: "${w.type}"`, false);
    const props = parseProps(definition, w.props);
    if (!props.ok) return miss(w, `Widget "${w.id}" (${w.type}) has settings it cannot use: ${props.error}`, false);
    const element = surface.create(w.id, w.type);
    const live: Live = {
      id: w.id,
      type: w.type,
      element,
      definition,
      cleanups: new Set(),
      widget: w,
      placement: w.placement,
      instance: null,
      cover: null,
      drawing: null,
      drawings: new Set(),
      covers: new Set(),
      places: createLivePlaces(
        () => live.drawing,
        () => live.cover,
      ),
      propsKey: keyOf(w.props),
      themeKey: "",
      gone: false,
    };
    lives.set(w.id, live);
    place(live);
    colour(live, w);
    if (deps.draw && isThemeKind(w.type)) live.drawing = deps.draw(element, w.type);
    guard(live, () => {
      live.instance = definition.mount(contextFor(live), props.value);
    })();
    cover(live);
  };

  const update = (live: Live, w: PlacedWidget) => {
    live.widget = w;
    live.propsKey = keyOf(w.props);
    const instance = live.instance;
    if (!instance?.update) {
      teardown(live);
      mount(w);
      return;
    }
    const props = parseProps(live.definition, w.props);
    if (!props.ok) return isolate(live, new Error(`settings it cannot use: ${props.error}`));
    guard(live, () => instance.update?.(props.value))();
  };

  /** The change of layout under way: what it ends with, while the old ones fade out; who fades; and whose fade is to be ended after it. */
  let turn: { next: readonly PlacedWidget[] | null; readonly fading: Set<string>; readonly touched: Set<string>; timer: TimerHandle } | null = null;
  const endTurn = () => {
    if (!turn) return;
    services.timers.clear(turn.timer);
    for (const id of turn.touched) {
      const live = lives.get(id);
      if (live) surface.fade?.(live.element, "done", 0);
    }
    turn = null;
  };
  const samePlace = (a: Placement, b: Placement): boolean =>
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.visible === b.visible;

  function applyNow(widgets: readonly PlacedWidget[]): void {
    const wanted = new Map(widgets.map((w) => [w.id, w] as const));
    wantedNow = wanted;
    for (const live of [...lives.values()]) {
      const w = wanted.get(live.id);
      if (!w || w.type !== live.type) teardown(live);
    }
    let recovered = false;
    for (const [id, entry] of [...failed]) {
      const w = wanted.get(id);
      if (w && signature(w) === entry.signature) entry.widget = w;
      else recovered = forget(id) || recovered;
    }
    for (const id of tries.keys()) if (!wanted.has(id)) tries.delete(id);
    for (const w of wanted.values()) {
      if (failed.has(w.id)) continue;
      const live = lives.get(w.id);
      if (!live) {
        mount(w);
        continue;
      }
      const moved = !samePlace(live.placement, w.placement);
      live.placement = w.placement;
      place(live);
      if (moved) guard(live, () => live.instance?.moved?.())();
      colour(live, w);
      if (live.propsKey !== keyOf(w.props)) update(live, w);
      else live.widget = w;
      cover(live);
    }
    // A widget just mounted, or one that others stay in front of, may have moved.
    if (fronts.size > 0) placeAll();
    if (recovered) deps.onRecovered?.();
  }

  function change(widgets: readonly PlacedWidget[], ms: number): void {
    const fade = surface.fade?.bind(surface);
    if (!fade || ms <= 0) {
      endTurn();
      return applyNow(widgets);
    }
    const wanted = new Map(widgets.map((w) => [w.id, w] as const));
    // Those faded out already stay so: one that keeps its place after all comes back with the rest.
    const fading = new Set(turn?.next ? turn.fading : []);
    const touched = new Set(turn?.touched);
    const hide = (id: string): void => {
      const live = lives.get(id);
      if (live) fade(live.element, "hide", 0);
      fading.add(id);
    };
    let leaving = fading.size > 0;
    for (const live of [...lives.values()]) {
      const w = wanted.get(live.id);
      if (w && w.type === live.type && samePlace(w.placement, live.placement)) continue;
      if (!fading.has(live.id)) fade(live.element, "out", ms);
      fading.add(live.id);
      leaving ||= live.placement.visible;
    }
    for (const w of wanted.values()) {
      if (lives.has(w.id) || failed.get(w.id)?.signature === signature(w)) continue;
      forget(w.id);
      mount(w);
      hide(w.id);
    }
    if (turn) services.timers.clear(turn.timer);
    for (const id of fading) touched.add(id);
    const mine = { next: widgets as readonly PlacedWidget[] | null, fading, touched, timer: 0 as TimerHandle };
    turn = mine;
    mine.timer = services.timers.set(
      () => {
        const before = new Map(lives);
        const next = mine.next ?? [];
        mine.next = null;
        applyNow(next);
        for (const [id, live] of lives) {
          if (before.get(id) === live) continue;
          hide(id);
          touched.add(id);
        }
        for (const id of fading) {
          const live = lives.get(id);
          if (live) fade(live.element, "in", ms);
        }
        mine.timer = services.timers.set(endTurn, ms);
      },
      // Nothing on show has to leave: what is new comes straight in.
      leaving ? ms : 0,
    );
  }

  return {
    apply(widgets) {
      if (turn?.next) turn.next = widgets;
      else applyNow(widgets);
    },
    change,
    clear() {
      endTurn();
      applyNow([]);
    },
    theme(theme) {
      if (theme === pageTheme || (theme && pageTheme && JSON.stringify(theme) === JSON.stringify(pageTheme))) return;
      pageTheme = theme;
      for (const live of lives.values()) draw(live);
    },
    mounted: () => [...lives.keys()],
    comesOnAir() {
      for (const live of [...lives.values()]) guard(live, () => live.instance?.comesOnAir?.())();
    },
    busy: () =>
      [...lives.values()].some((live) => {
        try {
          return !live.gone && live.instance?.busy?.() === true;
        } catch {
          return false;
        }
      }),
    problems: () => [...failed.values()].map((entry) => entry.why),
    retry() {
      tries.clear();
      for (const [id, entry] of [...failed]) {
        if (entry.timer === null) continue;
        services.timers.clear(entry.timer);
        tryAgain(id, entry);
      }
    },
    dispose() {
      endTurn();
      for (const live of [...lives.values()]) teardown(live);
      for (const id of [...failed.keys()]) forget(id);
    },
  };
}
