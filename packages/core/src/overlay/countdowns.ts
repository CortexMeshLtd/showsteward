/**
 * Countdowns (O-07, S-O03): starting one, and what happens at zero.
 *
 * - A countdown widget counts to its `endsAt` (the page draws it). Starting one sets `endsAt` to
 *   now plus so many seconds, and `startedAt` to now, for a look of the streamer's own to tell how much of
 *   it is left; stopping it clears both, so it shows nothing.
 * - At zero the Core puts "overlay.countdown.finished" on the event bus with the widget's id and
 *   label, so a rule can start from it (O-07: "the countdown can run an action when it reaches
 *   zero"). It fires once per start, only while ShowSteward is running: a countdown that ran out
 *   while ShowSteward was closed does not fire late.
 * - The "overlay.countdown.start" action starts a countdown from a rule (by the widget's id or its
 *   label, case ignored). A test run changes nothing, as counters do: the countdown on stream is
 *   the streamer's real one.
 */
import { COUNTDOWN_MAX_SECONDS, type PlayerWidget } from "@showsteward/protocol";
import type { ActionDefinition, EventBus } from "../engine/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import { everyLayout } from "./groups.js";
import type { FoundWidget, Overlay } from "./overlay.js";

export const COUNTDOWN_WIDGET_TYPE = "countdown";
export const COUNTDOWN_FINISHED_EVENT = "overlay.countdown.finished";
export const COUNTDOWN_START_ACTION = "overlay.countdown.start";

/** setTimeout's longest wait; longer countdowns wait in steps. */
const MAX_WAIT_MS = 2_147_483_000;
const MAX_TEMPLATE = 100;

export interface CountdownStartParams {
  /** The countdown widget's id or its label. */
  countdown: string;
  /** How long it runs: a whole number of seconds, or a placeholder such as {1} that gives one. */
  seconds: number | string;
}

export interface CountdownsDeps {
  overlay: Pick<Overlay, "saved" | "subscribe" | "find" | "updateWidget">;
  bus: Pick<EventBus, "publish">;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

export interface Countdowns {
  /** Follows the layout and fires each countdown at zero. */
  start(): void;
  stop(): void;
  /** Starts a countdown from now for `seconds`, or stops it (null). Throws a plain error for an unknown countdown. */
  set(idOrLabel: string, seconds: number | null, layout?: string): Promise<PlayerWidget>;
  readonly startAction: ActionDefinition<CountdownStartParams>;
}

const endsAtOf = (widget: PlayerWidget): number | null =>
  typeof widget.props.endsAt === "number" && Number.isFinite(widget.props.endsAt) ? widget.props.endsAt : null;
const labelOf = (widget: PlayerWidget): string => (typeof widget.props.label === "string" ? widget.props.label.slice(0, 60) : "");

export function createCountdowns(deps: CountdownsDeps): Countdowns {
  const log = deps.logger.child("countdowns");
  const now = () => deps.clock.now().getTime();
  /** One timer per countdown widget that is running, for the end it was set for. */
  const timers = new Map<string, { endsAt: number; cancel: () => void }>();
  let stopFollowing: (() => void) | null = null;

  /** Every countdown in any layout, also of a game not picked now (decision 77): one that is in several is the same countdown, with the same end. */
  const countdowns = () => everyLayout(deps.overlay.saved()).flatMap((l) => l.widgets.filter((w) => w.type === COUNTDOWN_WIDGET_TYPE));

  function fire(id: string, endsAt: number): void {
    timers.delete(id);
    const widget = countdowns().find((w) => w.id === id);
    if (!widget || endsAtOf(widget) !== endsAt) return;
    const result = deps.bus.publish({ type: COUNTDOWN_FINISHED_EVENT, source: "overlay", payload: { widget: id, label: labelOf(widget) } });
    if (!result.ok) log.warn("the countdown's event was refused", { widget: id, reason: result.error });
    else log.info("a countdown reached zero", { widget: id });
  }

  function arm(id: string, endsAt: number): void {
    const wait = endsAt - now();
    const cancel = deps.schedule(
      () => {
        if (endsAt - now() > 0) arm(id, endsAt);
        else fire(id, endsAt);
      },
      Math.max(0, Math.min(wait, MAX_WAIT_MS)),
    );
    timers.set(id, { endsAt, cancel });
  }

  /** A timer for each countdown still to reach zero; none for the rest. */
  function sync(): void {
    const wanted = new Map<string, number>();
    for (const widget of countdowns()) {
      const endsAt = endsAtOf(widget);
      if (endsAt !== null && endsAt > now()) wanted.set(widget.id, endsAt);
    }
    for (const [id, timer] of timers) {
      if (wanted.get(id) === timer.endsAt) continue;
      timer.cancel();
      timers.delete(id);
    }
    for (const [id, endsAt] of wanted) if (!timers.has(id)) arm(id, endsAt);
  }

  /** In the layout showing first, then any other. */
  function resolve(idOrLabel: string): FoundWidget {
    const wanted = idOrLabel.trim().toLowerCase();
    const found =
      deps.overlay.find((w) => w.type === COUNTDOWN_WIDGET_TYPE && w.id === idOrLabel.trim()) ??
      deps.overlay.find((w) => w.type === COUNTDOWN_WIDGET_TYPE && labelOf(w).trim().toLowerCase() === wanted);
    if (!found) throw new Error(`There is no countdown called "${idOrLabel.slice(0, 60)}" on the overlay.`);
    return found;
  }

  async function set(idOrLabel: string, seconds: number | null, layout?: string): Promise<PlayerWidget> {
    const own = layout === undefined ? undefined : everyLayout(deps.overlay.saved()).find((l) => l.id === layout);
    const there = own?.widgets.find((w) => w.type === COUNTDOWN_WIDGET_TYPE && w.id === idOrLabel.trim());
    const found = own && there ? { layout: own.id, widget: there } : resolve(idOrLabel);
    const { widget } = found;
    if (seconds !== null && (!Number.isInteger(seconds) || seconds < 1 || seconds > COUNTDOWN_MAX_SECONDS)) {
      throw new Error(`A countdown runs for 1 second to ${COUNTDOWN_MAX_SECONDS / 86_400} days.`);
    }
    const startedAt = seconds === null ? null : now();
    const endsAt = seconds === null || startedAt === null ? null : startedAt + seconds * 1000;
    // updateWidget gives every layout with this countdown the same end.
    return deps.overlay.updateWidget(widget.id, { props: { ...widget.props, endsAt, startedAt } }, layout ?? found.layout);
  }

  const startAction: ActionDefinition<CountdownStartParams> = {
    name: COUNTDOWN_START_ACTION,
    label: "Start a countdown",
    outsideEffects: false,
    parse(params) {
      const countdown = params.countdown;
      if (typeof countdown !== "string" || !countdown.trim() || countdown.length > 64)
        throw new Error("countdown must be the name of a countdown on the overlay");
      const seconds = params.seconds;
      if (typeof seconds === "number") {
        if (!Number.isInteger(seconds) || seconds < 1 || seconds > COUNTDOWN_MAX_SECONDS)
          throw new Error(`seconds must be a whole number from 1 to ${COUNTDOWN_MAX_SECONDS}`);
        return { countdown: countdown.trim(), seconds };
      }
      if (typeof seconds === "string" && seconds.trim() && seconds.length <= MAX_TEMPLATE) return { countdown: countdown.trim(), seconds: seconds.trim() };
      throw new Error("seconds must be a whole number, or a placeholder such as {1} that gives one");
    },
    async run(params, ctx) {
      if (ctx.signal.aborted) return;
      let seconds: number;
      if (typeof params.seconds === "number") seconds = params.seconds;
      else {
        const text = ctx.render(params.seconds).trim();
        if (!/^\d{1,9}$/.test(text)) throw new Error(`The time came out as "${text.slice(0, 40)}", which is not a whole number of seconds.`);
        seconds = Number(text);
      }
      const { widget } = resolve(params.countdown);
      if (ctx.test) {
        ctx.logger.info("test run: the countdown was not started", { rule: ctx.rule.id, run: ctx.runId, countdown: widget.id, seconds });
        return;
      }
      await set(widget.id, seconds);
    },
  };

  return {
    start() {
      if (stopFollowing) return;
      stopFollowing = deps.overlay.subscribe(sync);
      sync();
    },
    stop() {
      stopFollowing?.();
      stopFollowing = null;
      for (const timer of timers.values()) timer.cancel();
      timers.clear();
    },
    set,
    startAction,
  };
}
