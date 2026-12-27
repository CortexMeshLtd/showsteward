/**
 * Showing and hiding what is on the overlay from a command, a hotkey, a deck button or a rule
 * (decision record 48): one widget, in one layout or in every layout that has it, or the whole overlay.
 *
 * - Without a time it stays as it was left: the same change as the eye in Overlay layouts, saved.
 * - With a time it goes back by itself. That is kept here and never saved, so a restart puts it back
 *   too, and a change made meanwhile in Overlay layouts wins.
 * - The whole overlay hidden is never saved either: a restart always shows it. While it is hidden
 *   nothing is drawn or heard, and alerts that come are skipped, as on a layout without alerts.
 *
 * The step does not wait for the time to pass: what comes after it in the rule carries on at once.
 */
import type { PlayerWidget } from "@showsteward/protocol";
import type { ActionDefinition } from "../engine/index.js";
import type { Schedule } from "../ports/index.js";
import type { OverlaySettings } from "./area.js";
import { EMOTE_WALL_WIDGET_TYPE } from "./emote-wall.js";
import { OverlayError } from "./errors.js";
import { everyLayout } from "./groups.js";
import { layoutOf, withWidgets } from "./layouts.js";
import type { Overlay } from "./overlay.js";

export const SHOW_TURNS = ["on", "off", "toggle"] as const;
export type ShowTurn = (typeof SHOW_TURNS)[number];

export interface ShowOutcome {
  /** How it is now. */
  readonly shown: boolean;
  /** False when it already was. */
  readonly changed: boolean;
  /** Decision 77: why nothing was done: it is only in layouts that aren't in use now, as another game is picked, or none. */
  readonly elsewhere?: string;
}

export interface WidgetShowDeps {
  saved(): OverlaySettings;
  /** Layout ids, the one that says how the widget is now first. Others follow in any order. */
  order(): readonly string[];
  edit(change: (saved: OverlaySettings) => OverlaySettings): Promise<void>;
  /** The overlay looks different now: send it. Not called for what `edit` changes. */
  changed(): void;
  schedule: Schedule;
}

export interface WidgetShow {
  /** A layout's widgets as they are now: the saved ones, with what is shown or hidden for a while. */
  widgetsOf(layout: string, widgets: PlayerWidget[]): PlayerWidget[];
  hidden: () => boolean;
  turnWidget: (id: string, layout: string | null, to: ShowTurn, forMs: number | null) => Promise<ShowOutcome>;
  turnWhole: (to: ShowTurn, forMs: number | null) => ShowOutcome;
  /** These were shown or hidden for good elsewhere: drops what was only for a while. */
  settle(ids: readonly string[]): void;
  /** Cancels what is waiting and forgets it. */
  stop(): void;
}

/** An emote wall also has its own switch (S-O14): off, it is there but draws nothing. */
const isWall = (w: PlayerWidget): boolean => w.type === EMOTE_WALL_WIDGET_TYPE;
/** Whether a widget draws: it is visible, and an emote wall is switched on too. */
export const widgetDraws = (w: PlayerWidget): boolean => w.visible && !(isWall(w) && w.props.on === false);
const shows = widgetDraws;
const turned = (w: PlayerWidget, on: boolean): PlayerWidget => ({
  ...w,
  visible: on,
  ...(on && isWall(w) && w.props.on === false ? { props: { ...w.props, on: true } } : {}),
});

/** One widget in one layout, the other way from what is saved until its run ends. */
interface Flip {
  readonly layout: string;
  readonly id: string;
  readonly to: boolean;
  /** The timed run that puts it back; a later one takes it over. */
  run: object;
}

export function createWidgetShow(deps: WidgetShowDeps): WidgetShow {
  let flips: Flip[] = [];
  let hidden = false;
  /** The whole overlay goes back when this run ends; null when it stays as it is. */
  let wholeRun: object | null = null;
  const waiting = new Set<() => void>();

  const flipOf = (layout: string, id: string): Flip | undefined => flips.find((f) => f.layout === layout && f.id === id);

  function after(ms: number, run: () => void): void {
    const cancel = deps.schedule(() => {
      waiting.delete(cancel);
      run();
    }, ms);
    waiting.add(cancel);
  }

  /** Drops these flips; true when one was there. */
  function drop(which: (flip: Flip) => boolean): boolean {
    const before = flips.length;
    flips = flips.filter((f) => !which(f));
    return flips.length !== before;
  }

  const widgetsOf = (layout: string, widgets: PlayerWidget[]): PlayerWidget[] => {
    if (!flips.some((f) => f.layout === layout)) return widgets;
    return widgets.map((w) => {
      const flip = flipOf(layout, w.id);
      // Changed in Overlay layouts meanwhile to what the flip made it: nothing is left to put back.
      if (flip && shows(w) === flip.to) drop((f) => f === flip);
      return flip ? turned(w, flip.to) : w;
    });
  };

  async function turnWidget(id: string, layout: string | null, to: ShowTurn, forMs: number | null): Promise<ShowOutcome> {
    const saved = deps.saved();
    const first = deps.order();
    const rank = (l: string): number => (first.includes(l) ? first.indexOf(l) : first.length);
    const away = notInUse(saved, id, layout);
    if (away !== null) return { shown: false, changed: false, elsewhere: away };
    if (layout !== null && !saved.layouts.some((l) => l.id === layout))
      throw new OverlayError("unknown-layout", "The layout this rule changes has been deleted. Choose another one in the rule.");
    const found = saved.layouts
      .filter((l) => layout === null || l.id === layout)
      .sort((a, b) => rank(a.id) - rank(b.id))
      .flatMap((l) => l.widgets.filter((w) => w.id === id).map((widget) => ({ layout: l.id, widget })));
    if (found.length === 0)
      throw new OverlayError(
        "unknown-widget",
        layout === null
          ? "What this rule shows or hides is not in any layout any more. Choose it again in the rule."
          : `What this rule shows or hides is not in the ${layoutOf(saved, layout).name} layout any more. Choose it again in the rule.`,
      );
    const now = found.map((f) => ({ ...f, flip: flipOf(f.layout, id), shown: flipOf(f.layout, id)?.to ?? shows(f.widget) }));
    const on = to === "toggle" ? !now[0]!.shown : to === "on";
    const outcome = { shown: on, changed: now.some((n) => n.shown !== on) };

    if (forMs !== null) {
      const run = {};
      let any = false;
      for (const n of now) {
        // Still on from a timed run: it stays for this long from now.
        if (n.flip?.to === on) n.flip.run = run;
        // The other way while a timed run is on is how it is saved: that run is over early.
        else if (n.flip) drop((f) => f === n.flip);
        else if (n.shown !== on) flips.push({ layout: n.layout, id, to: on, run });
        else continue;
        any ||= flipOf(n.layout, id) !== undefined;
      }
      if (any)
        after(forMs, () => {
          if (drop((f) => f.run === run)) deps.changed();
        });
      if (outcome.changed) deps.changed();
      return outcome;
    }

    const save = now.filter((n) => shows(n.widget) !== on).map((n) => n.layout);
    if (save.length > 0)
      await deps.edit((state) =>
        save
          .filter((l) => state.layouts.some((s) => s.id === l))
          .reduce((next, l) => withWidgets(next, l, (widgets) => widgets.map((w) => (w.id === id ? turned(w, on) : w))), state),
      );
    if (drop((f) => f.id === id && now.some((n) => n.layout === f.layout))) deps.changed();
    return outcome;
  }

  function turnWhole(to: ShowTurn, forMs: number | null): ShowOutcome {
    const on = to === "toggle" ? hidden : to === "on";
    const changed = hidden === on;
    if (forMs === null) wholeRun = null;
    else if (changed && wholeRun)
      wholeRun = null; // Back to how it was before the timed run.
    else if (changed || wholeRun) {
      const run = {};
      wholeRun = run;
      after(forMs, () => {
        if (wholeRun !== run) return;
        wholeRun = null;
        hidden = !hidden;
        deps.changed();
      });
    }
    hidden = !on;
    if (changed) deps.changed();
    return { shown: on, changed };
  }

  return {
    widgetsOf,
    hidden: () => hidden,
    turnWidget,
    turnWhole,
    settle(ids) {
      if (ids.length > 0 && drop((f) => ids.includes(f.id))) deps.changed();
    },
    stop() {
      for (const cancel of waiting) cancel();
      waiting.clear();
      flips = [];
      hidden = false;
      wholeRun = null;
    },
  };
}

/**
 * Decision 77: "every layout" means those in use, so what is only in the layouts of another group is left as it is, and
 * that is said. Null when it is in one in use, or nowhere.
 */
function notInUse(saved: OverlaySettings, widget: string, layout: string | null): string | null {
  const there = everyLayout(saved).filter((l) => (layout === null || l.id === layout) && l.widgets.some((w) => w.id === widget));
  if (there.length === 0 || there.some((l) => saved.layouts.includes(l))) return null;
  return layout === null
    ? "Nothing was changed: it is only in layouts that aren't in use now."
    : `Nothing was changed: the ${there[0]!.name} layout isn't in use now.`;
}

// ---------------------------------------------------------------- the rule action

/** "Show or hide a widget" (S-17): for commands, hotkeys, deck buttons and rules. */
export const WIDGET_SHOW_ACTION = "overlay.widget.show";
/** The `widget` that means everything on the overlay. */
export const WHOLE_OVERLAY = "*";
/** The longest it can be for: an hour, as for an OBS source. */
const MAX_FOR_MS = 60 * 60 * 1000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface WidgetShowActionParams {
  /** A widget's id, the same in every layout that has it, or "*" for the whole overlay. */
  readonly widget: string;
  /** Only in this layout; null for every layout that has it. */
  readonly layout: string | null;
  readonly to: ShowTurn;
  /** Then it goes back; null leaves it. */
  readonly forMs: number | null;
}

/** Why "Show or hide a widget" can't run as it is, in words for a rule, a hotkey or a deck button; null when it can. */
export function widgetShowProblem(overlay: Pick<Overlay, "saved">, p: Pick<WidgetShowActionParams, "widget" | "layout">): string | null {
  if (p.widget === WHOLE_OVERLAY) return null;
  // One in a layout that isn't in use now is there, and works again when it is (decision 77).
  const layouts = everyLayout(overlay.saved());
  if (p.layout !== null && !layouts.some((l) => l.id === p.layout)) return "The layout it changes has been deleted. Choose another one.";
  const has = layouts.filter((l) => p.layout === null || l.id === p.layout).some((l) => l.widgets.some((w) => w.id === p.widget));
  return has ? null : "What it shows or hides is not in your layouts any more. Choose it again.";
}

export function createWidgetShowAction(overlay: Pick<Overlay, "turnWidget" | "turnWhole" | "saved">): ActionDefinition<WidgetShowActionParams> {
  const problem = (p: WidgetShowActionParams): string | null => widgetShowProblem(overlay, p);
  return {
    name: WIDGET_SHOW_ACTION,
    label: "Show or hide a widget",
    outsideEffects: false,
    parse(params) {
      const { widget, layout = null, to = "toggle", forMs = null } = params;
      if (typeof widget !== "string" || !(widget === WHOLE_OVERLAY || ID.test(widget)))
        throw new Error("widget must name something on the overlay, or be * for the whole overlay");
      if (layout !== null && (typeof layout !== "string" || !ID.test(layout))) throw new Error("layout must name a layout");
      if (!SHOW_TURNS.includes(to as ShowTurn)) throw new Error('to must be "on", "off" or "toggle"');
      if (forMs !== null && (typeof forMs !== "number" || !Number.isInteger(forMs) || forMs < 1000 || forMs > MAX_FOR_MS))
        throw new Error("the time must be from 1 second to 1 hour");
      return { widget, layout: widget === WHOLE_OVERLAY ? null : layout, to: to as ShowTurn, forMs };
    },
    problem,
    async run(params, ctx) {
      if (ctx.signal.aborted) return;
      const time = params.forMs === null ? "" : ` for ${Math.round(params.forMs / 1000)} s`;
      const what = params.widget === WHOLE_OVERLAY ? "the overlay" : "it";
      if (ctx.test) {
        const gone = problem(params);
        if (gone) throw new Error(gone);
        ctx.note(`Test run: would ${params.to === "toggle" ? "show or hide" : params.to === "on" ? "show" : "hide"} ${what}${time}`);
        return;
      }
      const done =
        params.widget === WHOLE_OVERLAY
          ? overlay.turnWhole(params.to, params.forMs)
          : await overlay.turnWidget(params.widget, params.layout, params.to, params.forMs);
      if (done.elsewhere !== undefined) ctx.note(done.elsewhere);
      else if (!done.changed) ctx.note(`${what === "it" ? "It" : "The overlay"} was already ${done.shown ? "showing" : "hidden"}.`);
    },
  };
}
