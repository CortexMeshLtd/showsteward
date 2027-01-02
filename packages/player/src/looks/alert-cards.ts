/**
 * Alerts' own looks on the overlay page (decision 72, S-O62 to S-O71, O-35). The alert is played as it always was, with its
 * built-in card kept out of sight; the look is a closed frame laid where that card is. Whatever goes wrong, the built-in card
 * is shown at the same moment of the alert, so an alert is never cut short, held up or played twice for a look's sake.
 *
 * A frame takes a moment to open, and an alert never waits. So the looks the alerts have are opened before they are needed
 * (LOOK_LIMITS.alerts.ready), one of each, and used again for the next alert. No more than LOOK_LIMITS.alerts.open ever draw
 * an alert or are there besides those: an alert whose look isn't ready, or that plays on top of more of them than that, has
 * the built-in card from its start.
 *
 * A frame can't be moved to another place in the page without starting again, so each has a layer of its own on its stage
 * for as long as it is open, and the animation moves that layer as it moves the card (animation/render.ts).
 *
 * The small alert a sound plays with has its look played here too, on a stage of its own (../sounds/alert-spot.ts).
 */
import {
  ALERT_LOOK_BOX,
  ALERT_REPORTS_MAX,
  ALERT_UNSEEN_MAX,
  isHidden,
  LOOK_LIMITS,
  lookPath,
  sortOf,
  type AlertCardReport,
  type AlertLookReport,
  type LookFrame,
  type LookOver,
  type LookOverReport,
  type LookPlay,
  type LookState,
  type PlayerTheme,
} from "@showsteward/protocol";
import type { TimerHandle, Timers } from "../ports.js";
import { RETRY_WAITS_MS } from "../widgets/host.js";
import { createAlertWatch, type AlertWatch, type WatchedCard } from "./alert-watch.js";
import { startTrial, type Try } from "./alert-trial.js";
import { createLooksOver } from "./look-over.js";
import { BESIDE_MS, type LookFailure, type LookFrames, type OpenLook } from "./looks.js";
import type { LookNow } from "./values.js";
import type { SlowLook } from "./watch.js";

/** A look opened for more alerts at once than there usually are is closed when it hasn't been needed for this long. */
const SPARE_MS = 30_000;
/** One that has been fine for this long starts from the first wait again. */
const SETTLED_MS = 10 * 60_000;

/** The layer a look is drawn in. `root` is as big as the animation's stage; `outer` and `box` move as the card's do. */
export interface CardPlace {
  readonly root: HTMLElement;
  readonly outer: HTMLElement;
  readonly box: HTMLElement;
}

/** `align`: left out, in the middle. */
export type CardNow = Pick<LookNow, "texts" | "vars" | "classes"> & Partial<Pick<LookNow, "lists" | "align">>;
export type CardTimes = Pick<LookPlay, "lengthMs" | "inMs" | "outMs" | "stays">;

export interface CardAsk {
  readonly play: string;
  readonly look: LookFrame;
  readonly now: CardNow;
  readonly times: CardTimes;
  /** Which kind of alert it is. A look can be fine in one and not in another. */
  readonly kind: string;
  /** Another alert may well start before this one is over. */
  readonly more: boolean;
  /** In the Studio's preview: what else the look is tried as, once. */
  readonly tries?: readonly { readonly kind: Try["kind"]; readonly now: CardNow; readonly times: CardTimes }[] | undefined;
  /** It is no alert, so what happens to it isn't reported as one's. How its look is doing is said all the same. */
  readonly quiet?: boolean;
  /** The built-in card is to be shown now, at once where there is nothing left of the look to fade over. Called once at most. */
  readonly takeOver: (atOnce: boolean) => void;
}

/** One alert drawn by its look. */
export interface CardRun {
  readonly place: CardPlace;
  /** The alert is playing, from `at` ms in. */
  begin(at: number): void;
  /** Its words have changed, where they stand. */
  say(now: CardNow): void;
  seek(at: number, held: boolean): void;
  /** An alert that stays until it is hidden goes out. */
  leave(): void;
  /** The alert is over, or was stopped: the look is gone at once. */
  end(): void;
}

/** The looks of one stage: an Alerts widget. */
export interface CardStage {
  /** The looks to have ready here, most wanted first. `heard`: one of them has become ready, or couldn't. */
  ready(looks: readonly LookFrame[], heard?: () => void): void;
  /** "waiting": it is on its way, and `heard` is told. "no": it couldn't be drawn, for now at least. */
  state(look: LookFrame): "ready" | "waiting" | "no";
  /** Null: the built-in card has this one, and the Core is told why. */
  take(ask: CardAsk): CardRun | null;
  remove(): void;
}

export interface AlertCards {
  /**
   * `type`: what is played there, an alert or a sound's small one. `theme`: the one its widget is drawn in, asked each time: the
   * page's on stream, and the widget's own in the Studio's previews.
   */
  stage(container: HTMLElement, type: "alert" | "sound-alert", theme: () => PlayerTheme): CardStage;
  /** Only on the Studio's preview: a look to look at out of sight, in this element. */
  look(container: HTMLElement, over: LookOver | null): void;
  /** A look is drawing an alert now. */
  playing(): boolean;
  /** Undefined on a page with none. */
  reports(): { looks: AlertLookReport[]; cards: AlertCardReport[]; over?: LookOverReport } | undefined;
  /** The Core has started again: those waiting are tried now. */
  retry(): void;
  dispose(): void;
}

export interface AlertCardsDeps {
  readonly timers: Timers;
  readonly frames: LookFrames;
  /** reports() has changed. */
  readonly changed: () => void;
  readonly hidden: () => boolean;
  /** False for the Studio's preview: nothing there is counted or turned off. */
  readonly watch?: boolean;
}

const NO_WATCH: AlertWatch = { warm: () => undefined, begin: () => undefined, end: () => undefined, forget: () => undefined, stop: () => undefined };

/** How one version of a look is doing, wherever it is open. */
interface Known {
  look: LookFrame;
  tries: number;
  nextAt: number;
  timer: TimerHandle | null;
  why: Pick<AlertLookReport, "why" | "file">;
  slow: SlowLook | null;
  /** It stopped answering for good, and stays away as a slow one does. */
  stuck: boolean;
  /** The alerts nobody saw its words in here, by sortOf: those have the built-in card from their start, as the look's own `hides` do. */
  readonly unseen: Set<string>;
  readyMs: number | null;
  measured: NonNullable<AlertLookReport["measured"]>;
  trial: { stop(): void } | null;
}
interface Slot {
  readonly key: string;
  readonly stage: Stage;
  readonly place: CardPlace;
  frame: OpenLook | null;
  ready: boolean;
  /** It doesn't answer at the moment. */
  late: boolean;
  openedAt: number;
  readyAt: number;
  usedAt: number;
  /** The alert it was last told of, which may be over when it turns out never to have finished it. */
  kind: string;
  run: { readonly over: () => boolean; readonly fail: (why: AlertCardReport["why"]) => void; readonly unseen: () => void } | null;
  timer: TimerHandle | null;
}
interface Stage {
  readonly container: HTMLElement;
  readonly type: "alert" | "sound-alert";
  wanted: readonly LookFrame[];
  readonly theme: () => PlayerTheme;
  heard?: (() => void) | undefined;
}

const keyOf = ({ look, hash }: LookFrame): string => `${look}/${hash}`;
const REPORT_ORDER: Readonly<Record<AlertLookReport["state"], number>> = { slow: 0, stuck: 0, undrawn: 1, loading: 2, ready: 3 };

export function createAlertCards(deps: AlertCardsDeps): AlertCards {
  const { timers, frames } = deps;
  const steady = (): number => timers.steady?.() ?? timers.now();
  const stages = new Set<Stage>();
  const known = new Map<string, Known>();
  let slots: Slot[] = [];
  let cards: AlertCardReport[] = [];
  let live = 0;

  const watch =
    deps.watch === false
      ? NO_WATCH
      : createAlertWatch({
          timers,
          countPage: (...asked) => frames.countPage(...asked),
          visible: () => seesPage(),
          blame(key, how) {
            const look = known.get(key);
            if (look) look.slow = how;
            for (const slot of slots.filter((s) => s.key === key)) shut(slot);
            told();
          },
        });

  const seesPage = (): boolean => frames.visible() && !deps.hidden();
  let said = "null";
  const told = (): void => {
    const now = reports();
    const saying = JSON.stringify(now ? [now.looks.map(({ next: _next, ...look }) => look), now.cards, now.over] : null);
    if (saying === said) return;
    said = saying;
    deps.changed();
  };

  const over = createLooksOver({ timers, frames, changed: () => told() });

  function reports(): ReturnType<AlertCards["reports"]> {
    const looking = over.report();
    const wanted = new Set([...[...stages].flatMap((s) => s.wanted.map(keyOf)), ...slots.map((s) => s.key)]);
    if (wanted.size === 0 && cards.length === 0 && !looking) return undefined;
    const looks = [...wanted].flatMap((key): AlertLookReport[] => {
      const it = known.get(key);
      if (!it) return [];
      const { look, hash, turn } = it.look;
      const base = { look, hash, turn, ...(it.unseen.size > 0 ? { unseen: [...it.unseen].slice(-ALERT_UNSEEN_MAX) } : {}) };
      if (it.slow) return [{ ...base, state: "slow", fps: it.slow.fps, smooth: it.slow.smooth, counts: [...it.slow.counts] }];
      const measured = Object.keys(it.measured).length === 0 ? {} : { measured: it.measured };
      if (it.stuck) return [{ ...base, state: "stuck", ...measured }];
      const own = slots.filter((s) => s.key === key && s.ready);
      if (own.length > 0) {
        // The Core notices a page that says this and then nothing more.
        const playing = seesPage() && own.some((s) => s.run && !s.run.over());
        return [{ ...base, state: "ready", ...(it.readyMs === null ? {} : { ms: it.readyMs }), ...measured, ...(playing ? { playing } : {}) }];
      }
      if (it.timer !== null)
        return [{ ...base, state: "undrawn", ...it.why, tries: it.tries, next: Math.max(0, Math.round(it.nextAt - steady())), ...measured }];
      return [{ ...base, state: "loading", ...measured }];
    });
    return {
      looks: looks.sort((a, b) => REPORT_ORDER[a.state] - REPORT_ORDER[b.state]).slice(0, ALERT_REPORTS_MAX.looks),
      cards,
      ...(looking ? { over: looking } : {}),
    };
  }

  const reportCard = (card: AlertCardReport): void => {
    cards = [...cards, card].slice(-ALERT_REPORTS_MAX.cards);
    told();
  };

  /** Closes a frame. Another is opened by whoever needs one. */
  function shut(slot: Slot): void {
    if (!slots.includes(slot)) return;
    slots = slots.filter((s) => s !== slot);
    if (slot.timer !== null) timers.clear(slot.timer);
    slot.timer = null;
    slot.frame?.close();
    slot.place.root.remove();
  }

  function failed(slot: Slot, why: Known["why"]): void {
    if (!slots.includes(slot)) return;
    const { run, key } = slot;
    const it = known.get(key);
    shut(slot);
    const beside = why.why === "beside";
    if (it && beside && it.timer === null) timers.set(fillAll, BESIDE_MS);
    else if (it && it.timer === null) {
      if (slot.ready && steady() - slot.readyAt >= SETTLED_MS) it.tries = 0;
      const wait = RETRY_WAITS_MS[Math.min(it.tries, RETRY_WAITS_MS.length - 1)]!;
      it.tries++;
      it.why = why;
      it.nextAt = steady() + wait;
      it.timer = timers.set(() => {
        it.timer = null;
        fillAll();
      }, wait);
    }
    if (run && !run.over()) run.fail(why.why ?? "error");
    told();
    slot.stage.heard?.();
  }

  /** It never answers again, in this place or any other. */
  function stuck(slot: Slot): void {
    if (!slots.includes(slot)) return;
    const { key } = slot;
    const it = known.get(key);
    if (it) {
      it.stuck = true;
      it.trial?.stop();
      const kind = slot.kind as Try["kind"] | "";
      if (it.look.measure && kind) it.measured = { ...it.measured, alerts: { done: true, stuck: kind, blank: it.measured.alerts?.blank ?? [] } };
    }
    for (const one of slots.filter((s) => s.key === key)) {
      shut(one);
      if (one.run && !one.run.over()) one.run.fail("time");
    }
    told();
    slot.stage.heard?.();
  }

  const make = (stage: Stage): CardPlace => {
    const div = (name: string): HTMLElement => {
      const element = stage.container.ownerDocument.createElement("div");
      element.className = name;
      return element;
    };
    const [root, outer, box] = [div("ss-anim ss-anim-look"), div("ss-anim__layer"), div("ss-anim__box")];
    outer.append(box);
    root.append(outer);
    stage.container.append(root);
    return { root, outer, box };
  };

  /** As big as a look for alerts is, and laid out, but never seen. */
  const outOfSight = (stage: Stage): HTMLElement => {
    const box = stage.container.ownerDocument.createElement("div");
    const { width, height } = ALERT_LOOK_BOX;
    box.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;visibility:hidden;pointer-events:none`;
    stage.container.append(box);
    return box;
  };

  const styleOf = (slot: Slot, align: string): LookState["style"] =>
    frames.style(
      slot.stage.theme(),
      { size: null, align, part: "alerts", ...(slot.stage.type === "alert" ? { alert: true } : {}) },
      known.get(slot.key)?.look.trial,
    );
  const stateOf = (slot: Slot, { texts, vars, classes, lists = {}, align = "center" }: CardNow): LookState => ({
    texts,
    vars,
    classes,
    pulse: [],
    lists,
    style: styleOf(slot, align),
  });

  const wants = (stage: Stage, key: string): boolean => stage.wanted.some((w) => keyOf(w) === key);
  /** The one of a look that its stage is to have ready; any other of it is there for alerts that play together. */
  const isKept = (slot: Slot): boolean => wants(slot.stage, slot.key) && slots.find((s) => s.stage === slot.stage && s.key === slot.key) === slot;

  function open(stage: Stage, look: LookFrame): void {
    const key = keyOf(look);
    const it = known.get(key);
    if (!it || it.slow || it.stuck || it.timer !== null) return;
    const kept = wants(stage, key) && !slots.some((s) => s.stage === stage && s.key === key);
    const full = kept
      ? slots.filter(isKept).length >= LOOK_LIMITS.alerts.ready
      : slots.filter((s) => s.run !== null || !isKept(s)).length >= LOOK_LIMITS.alerts.open;
    if (full) {
      const [oldest] = slots.filter((s) => !s.run && !s.stage.wanted.some((w) => keyOf(w) === s.key)).sort((a, b) => a.usedAt - b.usedAt);
      if (!oldest) return;
      shut(oldest);
    }
    const now = steady();
    const slot: Slot = {
      key,
      stage,
      place: make(stage),
      frame: null,
      ready: false,
      late: false,
      openedAt: now,
      readyAt: 0,
      usedAt: now,
      kind: "",
      run: null,
      timer: null,
    };
    slots.push(slot);
    slot.timer = timers.set(() => {
      slot.timer = null;
      failed(slot, { why: "time" });
    }, LOOK_LIMITS.readyMs);
    slot.frame = frames.open(slot.place.box, lookPath(look.look, look.hash), () => stateOf(slot, { texts: {}, vars: {}, classes: [] }), {
      ready() {
        if (!slots.includes(slot) || slot.ready) return;
        if (slot.timer !== null) timers.clear(slot.timer);
        slot.timer = null;
        slot.ready = true;
        slot.readyAt = steady();
        it.readyMs = Math.round(slot.readyAt - slot.openedAt);
        rest(slot);
        told();
        stage.heard?.();
      },
      failed: (why: LookFailure, file) => (why === "stuck" ? stuck(slot) : failed(slot, { why, ...(file === undefined ? {} : { file: file.slice(0, 80) }) })),
      late(on) {
        slot.late = on;
        // An alert doesn't wait to see whether it comes back.
        if (on && slot.run && !slot.run.over()) slot.run.fail("time");
        // The Studio's preview draws its alert again.
        if (!on) stage.heard?.();
      },
      unseen() {
        if (deps.watch !== false && seesPage() && slot.run && !slot.run.over()) slot.run.unseen();
      },
    });
  }

  /** Nothing plays in it. One more than its stage has ready is closed after a while. */
  function rest(slot: Slot): void {
    slot.frame?.rest();
    const { stage, key } = slot;
    const kept = stage.wanted.some((w) => keyOf(w) === key) && !slots.some((s) => s !== slot && s.stage === stage && s.key === key && s.ready && !s.run);
    if (kept || slot.timer !== null) return;
    slot.timer = timers.set(() => {
      slot.timer = null;
      if (!slot.run) shut(slot);
      told();
    }, SPARE_MS);
  }

  /** One frame for each look a stage is to have ready, that isn't open there already. */
  function fill(stage: Stage): void {
    for (const look of stage.wanted) if (!slots.some((s) => s.stage === stage && s.key === keyOf(look))) open(stage, look);
  }
  const fillAll = (): void => {
    for (const stage of stages) fill(stage);
    told();
  };

  /** One more of a look, for the alerts after this: only one is on its way at a time. */
  function another(stage: Stage, look: LookFrame): void {
    const key = keyOf(look);
    if (!slots.some((s) => s.stage === stage && s.key === key && !s.run)) open(stage, look);
  }

  function meet(look: LookFrame): Known {
    const key = keyOf(look);
    let it = known.get(key);
    if (!it)
      known.set(
        key,
        (it = { look, tries: 0, nextAt: 0, timer: null, why: {}, slow: null, stuck: false, unseen: new Set(), readyMs: null, measured: {}, trial: null }),
      );
    else if (it.look.turn !== look.turn) {
      // "Try it again now".
      if (it.timer !== null) timers.clear(it.timer);
      Object.assign(it, { timer: null, tries: 0, why: {}, slow: null, stuck: false });
      it.unseen.clear();
      watch.forget(key);
    }
    it.look = look;
    return it;
  }

  /** Forgets versions no stage has any more. */
  function tidy(): void {
    for (const [key, it] of known) {
      if (slots.some((s) => s.key === key) || [...stages].some((s) => s.wanted.some((w) => keyOf(w) === key))) continue;
      // One turned off for being slow is remembered, should an alert still ask for it.
      if (it.slow || it.stuck || it.unseen.size > 0) continue;
      if (it.timer !== null) timers.clear(it.timer);
      it.trial?.stop();
      known.delete(key);
      watch.forget(key);
    }
  }

  function take(stage: Stage, ask: CardAsk): CardRun | null {
    const { look, times } = ask;
    const report = (card: AlertCardReport): void => (ask.quiet ? told() : reportCard(card));
    const it = meet(look);
    const key = keyOf(look);
    const base = { play: ask.play, look: look.look, hash: look.hash, turn: look.turn, length: Math.round(times.lengthMs) };
    const mine = slots.filter((s) => s.stage === stage && s.key === key);
    const sort = sortOf(ask.kind, ask.now.classes);
    const unseen = it.unseen.has(sort) || isHidden(look.hides ?? [], ask.kind, ask.now.classes);
    const crowded = slots.filter((s) => s.run !== null).length >= LOOK_LIMITS.alerts.open;
    const slot = unseen || crowded ? undefined : mine.find((s) => s.ready && !s.run && !s.late);
    if (!slot || it.slow) {
      if (!it.slow && !unseen && !crowded) another(stage, look);
      report({
        ...base,
        until: 0,
        ...(it.slow
          ? { how: "slow", fps: it.slow.fps, smooth: it.slow.smooth, counts: [...it.slow.counts] }
          : unseen
            ? { how: "unseen" }
            : crowded || mine.some((s) => s.run)
              ? { how: "crowded" }
              : { how: "late", ...(it.stuck || mine.some((s) => s.late) ? { why: "time" } : it.why.why === undefined ? {} : { why: it.why.why }) }),
      });
      return null;
    }
    if (slot.timer !== null) timers.clear(slot.timer);
    slot.timer = null;
    const { place } = slot;
    let beganAt: number | null = null;
    let over = false;
    let done = false;
    let fading: TimerHandle | null = null;
    const elapsed = (): number => (beganAt === null ? 0 : Math.max(0, Math.round(steady() - beganAt)));

    const free = (): void => {
      if (fading !== null) timers.clear(fading);
      fading = null;
      if (slot.run !== run) return;
      place.root.classList.remove("is-on", "is-over");
      slot.run = null;
      slot.usedAt = steady();
      if (slots.includes(slot)) rest(slot);
      tidy();
    };
    /** The built-in card is there from this moment on. */
    const takeOver = (atOnce: boolean): void => {
      over = true;
      if (beganAt !== null) live--;
      ask.takeOver(atOnce);
      place.root.classList.add("is-over");
      fading = timers.set(free, LOOK_LIMITS.alerts.takeOverMs);
    };
    let until = 0;
    const watched: WatchedCard = {
      key,
      at: look.at,
      count: (ms, answer) => (slot.frame && slots.includes(slot) ? slot.frame.count(ms, answer) : answer(null)),
      away() {
        until = elapsed();
        takeOver(false);
      },
      after: ({ fps, counts, smooth }) => report({ ...base, how: "slow", until, fps, counts: [...counts], ...(smooth === undefined ? {} : { smooth }) }),
    };
    const run: NonNullable<Slot["run"]> = {
      over: () => over,
      fail(why) {
        const at = elapsed();
        watch.end(watched);
        takeOver(true);
        report({ ...base, how: "broke", until: at, ...(why === undefined ? {} : { why }) });
      },
      unseen() {
        it.unseen.add(sort);
        const at = elapsed();
        watch.end(watched);
        takeOver(false);
        report({ ...base, how: "unseen", until: at });
      },
    };
    slot.run = run;
    slot.kind = ask.kind;
    if (ask.more) another(stage, look);

    return {
      place,
      begin(at) {
        if (over || done || beganAt !== null) return;
        beganAt = steady() - at;
        live++;
        place.root.classList.add("is-on");
        slot.frame?.play({ ...times, state: stateOf(slot, ask.now), at, held: false });
        watch.begin(watched);
        if (look.measure)
          slot.frame?.measure((part) => {
            it.measured = { ...it.measured, ...part };
            told();
          });
        const tries = look.measure && !it.measured.alerts ? (ask.tries ?? []) : [];
        if (tries.length > 0) {
          const state = (now: CardNow): LookState => stateOf(slot, now);
          it.trial = startTrial({
            timers,
            frames,
            container: outOfSight(stage),
            url: lookPath(look.look, look.hash),
            tries: tries.map(({ kind, now, times }) => ({ kind, play: { ...times, state: state(now), at: 0, held: true } })),
            told(alerts) {
              it.measured = { ...it.measured, alerts };
              told();
            },
          });
        }
        told();
      },
      say(now) {
        if (!over && !done) slot.frame?.send(stateOf(slot, now));
      },
      seek(at, held) {
        if (!over && !done) slot.frame?.seek(at, held);
      },
      leave() {
        if (!over && !done) slot.frame?.leave();
      },
      end() {
        if (done) return;
        done = true;
        watch.end(watched);
        if (beganAt !== null && !over) live--;
        free();
        told();
      },
    };
  }

  return {
    stage(container, type, theme) {
      const stage: Stage = { container, type, wanted: [], theme };
      stages.add(stage);
      return {
        ready(looks, heard) {
          stage.heard = heard;
          stage.wanted = looks.slice(0, LOOK_LIMITS.alerts.ready);
          for (const look of stage.wanted) meet(look);
          for (const slot of slots.filter((s) => s.stage === stage)) {
            if (!slot.run && !stage.wanted.some((w) => keyOf(w) === slot.key)) shut(slot);
          }
          if (stage.wanted.length > 0) watch.warm();
          fill(stage);
          tidy();
          // Those it no longer has may have been all that kept another stage's from opening.
          fillAll();
        },
        state(look) {
          const it = known.get(keyOf(look));
          if (slots.some((s) => s.stage === stage && s.key === keyOf(look) && s.ready)) return "ready";
          return !it || it.slow || it.stuck || it.timer !== null ? "no" : "waiting";
        },
        take: (ask) => take(stage, ask),
        remove() {
          for (const slot of slots.filter((s) => s.stage === stage)) shut(slot);
          stages.delete(stage);
          tidy();
          // Another stage may have come before this one went, and found no room.
          fillAll();
        },
      };
    },
    look: (container, it) => over.look(container, it),
    playing: () => live > 0,
    reports,
    retry() {
      for (const it of known.values()) {
        if (it.timer === null) continue;
        timers.clear(it.timer);
        it.timer = null;
        it.tries = 0;
      }
      fillAll();
    },
    dispose() {
      watch.stop();
      over.dispose();
      for (const slot of [...slots]) shut(slot);
      for (const it of known.values()) {
        it.trial?.stop();
        if (it.timer !== null) timers.clear(it.timer);
      }
      known.clear();
      stages.clear();
    },
  };
}
