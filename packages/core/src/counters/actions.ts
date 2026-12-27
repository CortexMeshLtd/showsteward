/**
 * The counter actions for rules, hotkeys and deck buttons: "counter.add", "counter.subtract",
 * "counter.set", "counter.reset" (to the lowest value) and "counter.show" (on stream, off or the
 * other way round). Each names its counter by id or by name ("deaths" or "Deaths"), so a rule
 * written by hand or by an assistant reads naturally. Hotkeys and deck buttons (decision 36) run
 * them through a rule fired with `from: "hotkey"` or `"deck"`, which the counter's last change
 * records; a rule started by a viewer records the viewer.
 *
 * The amount (add, subtract) and the value (set) may be a whole number or a template filled from
 * the run, so "!setdeaths 12" can use "{1}". A template that does not come out as a whole number
 * fails the action with a plain reason.
 *
 * Test runs change nothing: the count is the streamer's real count, and a test that bumped it
 * would be wrong on stream. The action still checks the counter exists and logs what it would do.
 */
import { payloadOf, personOf, type ActionContext, type ActionDefinition } from "../engine/index.js";
import { COUNTER_LIMITS, type Counter } from "./definitions.js";
import type { CounterChangeBy } from "./counters.js";

export const COUNTER_ACTIONS = {
  add: "counter.add",
  subtract: "counter.subtract",
  set: "counter.set",
  reset: "counter.reset",
  show: "counter.show",
} as const;

/** A whole number, or a template to fill in when the action runs. */
export type NumberOrTemplate = number | string;

export interface CounterChangeParams {
  /** A counter's id or name. */
  counter: string;
  /** Add and subtract: how much; absent uses the counter's step. */
  amount?: NumberOrTemplate;
}

export interface CounterSetParams {
  counter: string;
  value: NumberOrTemplate;
}

export interface CounterResetParams {
  counter: string;
}

/** "on" shows it on stream, "off" takes it off, "toggle" the other way round. */
export interface CounterShowParams {
  counter: string;
  to: "on" | "off" | "toggle";
}

/** What "counter.show" needs: whether the counter is on stream, and a way to put it on or take it off. */
export interface CounterShowTarget {
  resolve(idOrName: string): Counter;
  /** On stream now, as a rehearsal has it while one runs. */
  isShown(id: string): boolean;
  /** `pretend`: a rehearsal's run asked (D-47), so it is only shown so until the rehearsal ends. */
  show(id: string, on: boolean, pretend: boolean): Promise<void>;
}

/** What the actions need from the counters module. */
export interface CounterActionTarget {
  /** By id, then by name (case ignored). Throws a plain error when there is none. */
  resolve(idOrName: string): Counter;
  add(id: string, n?: number, who?: CounterChangeBy): Promise<Counter>;
  subtract(id: string, n?: number, who?: CounterChangeBy): Promise<Counter>;
  set(id: string, value: number, who?: CounterChangeBy): Promise<Counter>;
  reset(id: string, who?: CounterChangeBy): Promise<Counter>;
}

/** Who a rule's change is from: a hotkey, a deck button, the viewer who started it, or the rule; and whether a rehearsal set it going. */
export function changeByOf(ctx: Pick<ActionContext, "event" | "rehearsal">): CounterChangeBy {
  const pretend = ctx.rehearsal === true ? { pretend: true } : {};
  if (ctx.event.type === "manual.fired") {
    const from = payloadOf(ctx.event).from;
    if (from === "hotkey" || from === "deck" || from === "assistant") return { via: from, ...pretend };
    if (from === "dashboard") return { via: "window", ...pretend };
    return { via: "rule", ...pretend };
  }
  const person = personOf(ctx.event);
  return person && (ctx.event.type === "chat.command" || ctx.event.type === "chat.message")
    ? { by: person.displayName, via: "chat", ...pretend }
    : { via: "rule", ...pretend };
}

const MAX_TEMPLATE = 100;

function counterRef(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > COUNTER_LIMITS.name) {
    throw new Error(`counter must be the id or name of a counter (1 to ${COUNTER_LIMITS.name} characters)`);
  }
  return value.trim();
}

function numberOrTemplate(value: unknown, what: string, min: number, max: number): NumberOrTemplate {
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${what} must be a whole number from ${min} to ${max}`);
    return value;
  }
  if (typeof value === "string" && value.trim() && value.length <= MAX_TEMPLATE) return value.trim();
  throw new Error(`${what} must be a whole number, or a placeholder such as {1} that gives one`);
}

/** Fills a template amount and checks it is a whole number in range. */
function resolveNumber(value: NumberOrTemplate, what: string, min: number, max: number, ctx: ActionContext): number {
  if (typeof value === "number") return value;
  const text = ctx.render(value).trim();
  if (!/^[-+]?\d{1,12}$/.test(text)) throw new Error(`${what} came out as "${text.slice(0, 40)}", which is not a whole number.`);
  const n = Number(text);
  if (n < min || n > max) throw new Error(`${what} came out as ${n}; it must be from ${min} to ${max}.`);
  return n;
}

function parseChange(params: Record<string, unknown>): CounterChangeParams {
  const out: CounterChangeParams = { counter: counterRef(params.counter) };
  if (params.amount !== undefined) out.amount = numberOrTemplate(params.amount, "amount", 1, COUNTER_LIMITS.maxAmount);
  return out;
}

function logTest(ctx: ActionContext, counter: Counter, next: number): void {
  ctx.logger.info("test run: the counter was not changed", { rule: ctx.rule.id, run: ctx.runId, counter: counter.id, from: counter.value, wouldBe: next });
}

export function createCounterActions(target: CounterActionTarget) {
  const change = (direction: 1 | -1, name: string, label: string): ActionDefinition<CounterChangeParams> => ({
    name,
    label,
    outsideEffects: false,
    parse: parseChange,
    async run(params, ctx) {
      if (ctx.signal.aborted) return;
      const counter = target.resolve(params.counter);
      const n = params.amount === undefined ? counter.step : resolveNumber(params.amount, "The amount", 1, COUNTER_LIMITS.maxAmount, ctx);
      if (ctx.test) return logTest(ctx, counter, counter.value + direction * n);
      await (direction === 1 ? target.add(counter.id, n, changeByOf(ctx)) : target.subtract(counter.id, n, changeByOf(ctx)));
    },
  });

  const add = change(1, COUNTER_ACTIONS.add, "Add to a counter");
  const subtract = change(-1, COUNTER_ACTIONS.subtract, "Take away from a counter");

  const set: ActionDefinition<CounterSetParams> = {
    name: COUNTER_ACTIONS.set,
    label: "Set a counter to a number",
    outsideEffects: false,
    parse(params) {
      const { minValue, maxValue } = COUNTER_LIMITS;
      if (params.value === undefined) throw new Error("value is needed: the number to set the counter to");
      return { counter: counterRef(params.counter), value: numberOrTemplate(params.value, "value", minValue, maxValue) };
    },
    async run(params, ctx) {
      if (ctx.signal.aborted) return;
      const counter = target.resolve(params.counter);
      const value = resolveNumber(params.value, "The value", COUNTER_LIMITS.minValue, COUNTER_LIMITS.maxValue, ctx);
      if (ctx.test) return logTest(ctx, counter, value);
      await target.set(counter.id, value, changeByOf(ctx));
    },
  };

  const reset: ActionDefinition<CounterResetParams> = {
    name: COUNTER_ACTIONS.reset,
    label: "Reset a counter",
    outsideEffects: false,
    parse: (params) => ({ counter: counterRef(params.counter) }),
    async run(params, ctx) {
      if (ctx.signal.aborted) return;
      const counter = target.resolve(params.counter);
      if (ctx.test) return logTest(ctx, counter, counter.min);
      await target.reset(counter.id, changeByOf(ctx));
    },
  };

  return { add, subtract, set, reset };
}

const SHOW_TO = ["on", "off", "toggle"] as const;

/** "counter.show": puts a counter on stream or takes it off (S-28 "Show on stream"). A test run changes nothing. */
export function createCounterShowAction(target: CounterShowTarget): ActionDefinition<CounterShowParams> {
  return {
    name: COUNTER_ACTIONS.show,
    label: "Show or hide a counter on stream",
    outsideEffects: false,
    parse(params) {
      const to = params.to === undefined ? "toggle" : params.to;
      if (!SHOW_TO.includes(to as CounterShowParams["to"])) throw new Error('to must be "on", "off" or "toggle"');
      return { counter: counterRef(params.counter), to: to as CounterShowParams["to"] };
    },
    async run(params, ctx) {
      if (ctx.signal.aborted) return;
      const counter = target.resolve(params.counter);
      const on = params.to === "toggle" ? !target.isShown(counter.id) : params.to === "on";
      if (ctx.test) {
        ctx.note(`Test run: would ${on ? "show" : "hide"} ${counter.name} on stream`);
        return;
      }
      await target.show(counter.id, on, ctx.rehearsal === true);
    },
  };
}
