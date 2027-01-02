/**
 * Widgets' own looks on the overlay page (decision 72, O-34). The built-in widget is always there and kept up to date; a
 * look is a closed frame laid over it, and takes its place only once it has drawn itself. So whatever goes wrong with one
 * (a file that is gone, an error, nothing after a while, too slow), the built-in look is there at once, never an empty box.
 *
 * A look that couldn't be drawn is tried again after the same waits as a widget (host.ts), and at once when its version
 * changes or the streamer asks. One too slow stays off until then. `reports()` says how each is doing.
 */
import {
  lookPath,
  LOOK_LIMITS,
  LOOK_REPORTS_MAX,
  type LookFrame,
  type LookLists,
  type LookPlay,
  type LookReport,
  type LookState,
  type LookTrial,
  type PlayerTheme,
} from "@showsteward/protocol";
import type { PlacedWidget } from "../layout/layout.js";
import type { TimerHandle, Timers } from "../ports.js";
import { sidedNow, themeOfWidget } from "../widgets/look.js";
import { RETRY_WAITS_MS } from "../widgets/host.js";
import type { FrameCount } from "./count-frames.js";
import type { Styled } from "./drawings.js";
import { createTeller, type Teller } from "./teller.js";
import { lookNow, type LookNow } from "./values.js";
import { createSlowWatch, type SlowLook, type SlowWatch, type WatchedLook } from "./watch.js";

/** What the Studio's preview is told of a look beside whether it is drawn. */
export type LookMeasured = Pick<LookReport, "ms" | "cut" | "blank" | "moves">;

export interface OpenLook {
  send(state: LookState): void;
  /** Only these numbers have changed, as they do on every frame while a wheel turns. */
  vars(vars: LookState["vars"]): void;
  /** Puts an element of the page's own, a video, where the look has this value. False: it has no place for it, or can take none. */
  place(name: string, element: HTMLElement | null): boolean;
  /** In place of the built-in look, or out of the way. */
  show(on: boolean): void;
  /** Null: it isn't being drawn (outside the page, or hidden), so its count says nothing. */
  count(ms: number, done: (count: FrameCount | null) => void): void;
  /** Times it, and from then on says what its box cuts off, in parts as they are known. */
  measure(done: (part: LookMeasured) => void): void;
  /** For an alert's look (alert-cards.ts): plays it from the top, puts it at a moment, sends it on its way out, and clears it. */
  play(play: LookPlay): void;
  seek(at: number, held: boolean): void;
  leave(): void;
  rest(): void;
  /** Lays it out as this alert, all the way through, and says whether nobody would see its words: `blank` around its middle, `never` at any moment. */
  tryAs(play: LookPlay, done: (blank: boolean, never: boolean) => void): void;
  close(): void;
}
/** `stuck`: it stopped answering, for good. `beside`: another look did, in the same process. */
export type LookFailure = "file" | "error" | "gone" | "stuck" | "beside";
export interface OpenLookHandlers {
  ready(): void;
  failed(why: LookFailure, file?: string): void;
  /** It doesn't answer at the moment, and then it does again. */
  late(on: boolean): void;
  /** The alert it plays can't be seen. */
  unseen?(): void;
}
/** One that had to go with another is opened again this soon. */
export const BESIDE_MS = 500;

/** The browser's part (frames.ts). */
export interface LookFrames {
  /** `type`: the kind of widget it is for, as one with a video in it has another frame. */
  open(container: HTMLElement, url: string, first: () => LookState, handlers: OpenLookHandlers, type?: string): OpenLook;
  /** What this theme's settings are for it (drawings.ts), as they are for the theme's own HTML. `trial`: over them, in the Studio. */
  style(theme: PlayerTheme, own: Styled, trial?: LookTrial): LookState["style"];
  /** `drawing`: it changes something in every frame too, as a look did (count-frames.ts), so both are counted alike. */
  countPage(ms: number, done: (count: FrameCount) => void, drawing?: boolean): void;
  visible(): boolean;
}

/** One widget's look, for the widget host: told of every change, and taken away with the widget. */
export interface WidgetCover {
  set(widget: PlacedWidget): void;
  /** What is in the widget's lists has changed, or what it says has with the time. Its settings haven't. */
  changed(): void;
  /** Only these numbers have changed, of what `shows` says. */
  vars(vars: LookState["vars"]): void;
  /** Puts an element of the widget's own in the look. False: no look is on show, or it has no place for it. */
  place(name: string, element: HTMLElement | null): boolean;
  remove(): void;
}

export interface Looks {
  /**
   * `lists`: what the widget has on show now, for a look that repeats it (WidgetInstance.lists). `shows`: all it says, for
   * one whose settings don't tell (WidgetInstance.shows). `turned`: another look is on show than before, or none: what is to
   * be in it (WidgetCover.place) goes there now, while the one before is still there.
   */
  cover(container: HTMLElement, lists?: () => LookLists, shows?: () => LookNow | null, turned?: () => void): WidgetCover;
  /** The theme the page is in from now on, said before the widgets are (WidgetCover.set); null: the state names none. */
  theme(theme: PlayerTheme | null): void;
  /** Undefined with no looks: such a page's status is as it always was. */
  reports(): LookReport[] | undefined;
  /** The Core has started again: those waiting are tried now. */
  retry(): void;
  dispose(): void;
}

export interface LooksDeps {
  readonly timers: Timers;
  readonly frames: LookFrames;
  /** reports() has changed. */
  readonly changed: () => void;
  /** The whole overlay is hidden (the panic button). */
  readonly hidden: () => boolean;
  /** An alert is being drawn by a look of its own, which is watched by itself: what it costs isn't a widget's. */
  readonly busy?: () => boolean;
  /** False for the Studio's preview, which isn't the stream: nothing there is counted or turned off. Default true. */
  readonly watch?: boolean;
}

const NO_WATCH: SlowWatch = { changed: () => undefined, beforeFirst: (then) => then(), stop: () => undefined };

interface Cover {
  widget: PlacedWidget;
  readonly lists: () => LookLists;
  /** What it says now; null while it shows nothing. */
  readonly says: () => LookNow | null;
  /** As it was last worked out: a new chat message changes none of it. */
  style: LookState["style"] | null;
  /** The version wanted now; null for the built-in look. */
  wanted: LookFrame | null;
  state: LookReport["state"];
  why: Pick<LookReport, "why" | "file">;
  slow: SlowLook | null;
  measured: LookMeasured;
  tries: number;
  nextAt: number;
  timer: TimerHandle | null;
  /** The frame on show or loading, and the one before it, which stays until this one is drawn. */
  frame: OpenLook | null;
  before: OpenLook | null;
  /** The one of them that is on show. */
  on: OpenLook | null;
  readonly turned: () => void;
  readyAt: number;
  sent: string;
  readonly teller: Teller;
  /** The watch has it off the page to see if that helps. */
  away: boolean;
  /** Its frame doesn't answer: the built-in look is up to date, and it isn't. */
  late: boolean;
  gone: boolean;
}

/** One that has been fine for this long starts from the first wait again. */
const SETTLED_MS = 10 * 60_000;
/** What is told apart: a list's items by their numbers, so a busy chat isn't written out in full for every message. */
const brief = ({ pulse: _pulse, came: _came, staysMs: _staysMs, lists, start, ...state }: LookState): string =>
  JSON.stringify([
    state,
    start?.run,
    Object.entries(lists).map(([name, items]) => [name, items.map((i) => (i.turn === undefined ? i : [i.key, i.turn, i.leaving]))]),
  ]);
const same = (a: LookFrame | null, b: LookFrame | null): boolean => a?.look === b?.look && a?.hash === b?.hash && a?.turn === b?.turn;

export function createLooks(deps: LooksDeps): Looks {
  const { timers, frames } = deps;
  const covers = new Map<HTMLElement, Cover>();
  let pageTheme: PlayerTheme | null = null;
  const steady = (): number => timers.steady?.() ?? timers.now();

  const onShow = (c: Cover): boolean => c.state === "shown" && c.widget.placement.visible && c.says() !== null;

  const watched = (): WatchedLook[] => {
    const byLook = new Map<string, Cover[]>();
    for (const c of covers.values()) if (c.wanted && onShow(c)) byLook.set(c.wanted.look, [...(byLook.get(c.wanted.look) ?? []), c]);
    return [...byLook].map(([look, list]) => ({
      look,
      at: list[0]!.wanted!.at,
      count(ms, done) {
        let waiting = list.length;
        let lowest: number | null = null;
        for (const c of list) {
          const answer = (count: FrameCount | null) => {
            if (count && count.frames > 0) lowest = Math.min(lowest ?? Infinity, (count.frames * 1000) / count.ms);
            if (--waiting === 0) done(lowest);
          };
          if (c.frame) c.frame.count(ms, answer);
          else answer(null);
        }
      },
      away(on) {
        for (const c of covers.values()) {
          if (c.wanted?.look !== look || c.away === on) continue;
          c.away = on;
          reveal(c);
        }
      },
    }));
  };

  const watch =
    deps.watch === false
      ? NO_WATCH
      : createSlowWatch({
          timers,
          countPage: (...asked) => frames.countPage(...asked),
          visible: () => frames.visible() && !deps.hidden() && !(deps.busy?.() ?? false),
          looks: watched,
          blame(look, how) {
            for (const c of covers.values()) {
              if (c.wanted?.look !== look) continue;
              close(c);
              c.state = "slow";
              c.slow = how;
            }
            told();
          },
        });

  let watching = "";
  let said = "";
  /** After any change: the watch starts again when other looks are on show, and the Core hears how they are. */
  const told = () => {
    const now = JSON.stringify(watched().map((w) => [w.look, w.at]));
    if (now !== watching) {
      watching = now;
      watch.changed();
    }
    const saying = JSON.stringify(reports()?.map(({ next: _next, ...report }) => report) ?? null);
    if (saying === said) return;
    said = saying;
    deps.changed();
  };

  function reports(): LookReport[] | undefined {
    if (covers.size === 0) return undefined;
    const now = steady();
    const all = [...covers.values()].flatMap((c): LookReport[] => {
      if (!c.wanted) return [];
      const { look, hash, turn } = c.wanted;
      const base = { widget: c.widget.id, look, hash, turn, state: c.state };
      if (c.state === "undrawn") return [{ ...base, ...c.why, tries: c.tries, next: Math.max(0, Math.round(c.nextAt - now)) }];
      if (c.state === "slow" && c.slow) return [{ ...base, fps: c.slow.fps, smooth: c.slow.smooth, counts: [...c.slow.counts] }];
      return [{ ...base, ...c.measured }];
    });
    // The ones with something to say first, should there be more than fit.
    const order: Record<LookReport["state"], number> = { slow: 0, stuck: 0, undrawn: 1, loading: 2, shown: 3 };
    return all.sort((a, b) => order[a.state] - order[b.state]).slice(0, LOOK_REPORTS_MAX);
  }

  const reveal = (c: Cover) => {
    const drawn = c.state === "shown" ? c.frame : c.before;
    const on = !c.away && !c.late && c.says() !== null;
    drawn?.show(on);
    seenNow(c, on ? drawn : null);
  };
  const seenNow = (c: Cover, now: OpenLook | null): void => {
    if (c.on === now) return;
    c.on = now;
    c.turned();
  };
  /** What the page has in it is taken out first. */
  const shut = (c: Cover, frame: OpenLook | null): void => {
    if (!frame) return;
    if (c.on === frame) seenNow(c, null);
    frame.close();
  };

  const stopTimer = (c: Cover) => {
    if (c.timer !== null) timers.clear(c.timer);
    c.timer = null;
  };
  const close = (c: Cover) => {
    stopTimer(c);
    shut(c, c.frame);
    shut(c, c.before);
    c.frame = c.before = null;
    c.away = c.late = false;
  };

  /** What its frame is told. */
  const stateOf = (c: Cover, sameStyle = false): LookState => {
    const now = c.says();
    return c.teller.tell(now, c.lists, () => {
      if (!sameStyle || !c.style) c.style = frames.style(themeOfWidget(c.widget, pageTheme), now!, c.wanted?.trial);
      return c.style;
    });
  };

  const send = (c: Cover, sameStyle = false) => {
    const state = stateOf(c, sameStyle);
    const text = brief(state);
    if (text === c.sent && state.pulse.length === 0) return;
    c.sent = text;
    c.frame?.send(state);
    c.before?.send(state);
  };

  /** Only while it is on show: one that isn't costs nothing to draw, which would say nothing. */
  const measure = (c: Cover) => {
    const { frame } = c;
    if (!frame || !c.wanted?.measure || !onShow(c)) return;
    frame.measure((part) => {
      if (c.frame !== frame) return;
      c.measured = { ...c.measured, ...part };
      told();
    });
  };

  const fail = (container: HTMLElement, c: Cover, why: Cover["why"]) => {
    if (c.state === "shown" && steady() - c.readyAt >= SETTLED_MS) c.tries = 0;
    close(c);
    const beside = why.why === "beside";
    const wait = beside ? BESIDE_MS : RETRY_WAITS_MS[Math.min(c.tries, RETRY_WAITS_MS.length - 1)]!;
    if (!beside) c.tries++;
    c.state = "undrawn";
    c.why = why;
    c.nextAt = steady() + wait;
    c.timer = timers.set(() => open(container, c), wait);
    told();
  };

  /** It never answers again, wherever it is: it stays away until it is changed or tried again, as a slow one does. */
  const stuck = (look: string) => {
    for (const c of covers.values()) {
      if (c.wanted?.look !== look) continue;
      close(c);
      c.state = "stuck";
    }
    told();
  };

  const open = (container: HTMLElement, c: Cover) => {
    stopTimer(c);
    if (c.gone || !c.wanted) return;
    // The one on show stays until this one can take its place.
    if (c.state === "shown") c.before = c.frame;
    else shut(c, c.frame);
    c.state = "loading";
    c.measured = {};
    c.frame = null;
    c.away = c.late = false;
    const wanted = c.wanted;
    const frame: OpenLook = frames.open(
      container,
      lookPath(wanted.look, wanted.hash),
      () => {
        const state = stateOf(c);
        c.sent = brief(state);
        return { ...state, pulse: [] };
      },
      {
        ready() {
          if (c.frame !== frame || c.state !== "loading") return;
          stopTimer(c);
          c.state = "shown";
          c.readyAt = steady();
          reveal(c);
          shut(c, c.before);
          c.before = null;
          measure(c);
          told();
        },
        failed(why, file) {
          if (c.before === frame && (why === "stuck" || why === "beside")) {
            shut(c, frame);
            c.before = null;
          }
          if (c.frame !== frame) return;
          if (why === "stuck") stuck(wanted.look);
          else fail(container, c, { why, ...(file === undefined ? {} : { file: file.slice(0, 80) }) });
        },
        late(on) {
          if (c.frame !== frame) return;
          c.late = on;
          reveal(c);
        },
      },
      c.widget.type,
    );
    c.frame = frame;
    c.timer = timers.set(() => {
      if (c.frame === frame && c.state === "loading") fail(container, c, { why: "time" });
    }, LOOK_LIMITS.readyMs);
  };

  return {
    cover(container, lists = () => ({}), shows, turned = () => undefined) {
      let c: Cover | null = null;
      return {
        set(widget) {
          const wanted = widget.lookFrame ?? null;
          if (!c) {
            if (!wanted) return;
            const own: Cover = {
              widget,
              lists,
              says() {
                const now = shows ? shows() : lookNow(own.widget.type, own.widget.props, timers.now());
                return now?.onlyTheme ? null : sidedNow(now, own.widget);
              },
              style: null,
              wanted: null,
              state: "loading",
              why: {},
              slow: null,
              measured: {},
              tries: 0,
              nextAt: 0,
              timer: null,
              frame: null,
              before: null,
              on: null,
              turned,
              readyAt: 0,
              sent: "",
              teller: createTeller(),
              away: false,
              late: false,
              gone: false,
            };
            c = own;
          }
          const mine = c;
          mine.widget = widget;
          if (!wanted) {
            // The built-in look again.
            close(mine);
            mine.gone = true;
            covers.delete(container);
            c = null;
            told();
            return;
          }
          const first = !covers.has(container);
          covers.set(container, mine);
          if (same(mine.wanted, wanted)) {
            const measuring = mine.wanted?.measure === true;
            mine.wanted = wanted;
            send(mine);
            reveal(mine);
            if (!measuring || mine.measured.ms === undefined) measure(mine);
            told();
            return;
          }
          mine.wanted = wanted;
          mine.tries = 0;
          mine.slow = null;
          mine.why = {};
          if (first) {
            watch.beforeFirst(() => {
              if (!mine.gone && same(mine.wanted, wanted)) open(container, mine);
            });
          } else open(container, mine);
          told();
        },
        changed() {
          // Nothing drawn or being drawn: the next one opened is given it all.
          if (!c || !(c.frame || c.before)) return;
          send(c, true);
          reveal(c);
          // A card that comes or goes changes what the slow watch counts.
          if (shows) told();
        },
        vars(vars) {
          c?.frame?.vars(vars);
          c?.before?.vars(vars);
        },
        place: (name, element) => c?.on?.place(name, element) ?? false,
        remove() {
          if (!c) return;
          close(c);
          c.gone = true;
          covers.delete(container);
          c = null;
          told();
        },
      };
    },

    theme: (theme) => void (pageTheme = theme),

    reports,

    retry() {
      for (const [container, c] of covers) {
        if (c.state !== "undrawn") continue;
        c.tries = 0;
        open(container, c);
      }
    },

    dispose() {
      watch.stop();
      for (const c of covers.values()) {
        close(c);
        c.gone = true;
      }
      covers.clear();
    },
  };
}
