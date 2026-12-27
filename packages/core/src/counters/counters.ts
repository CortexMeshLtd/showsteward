/**
 * Named counters (roadmap 6a.14): the store, the changes and the rule actions.
 *
 * Counters live in the `counters` settings area (definitions.ts). Every change goes through the
 * settings port, which updates memory and tells subscribers at once and then saves to disk,
 * coalescing rapid saves (one in flight, one queued that writes the latest value). So twenty
 * quick "+1"s each count, cost at most two writes, and the last value is the one on disk. stop()
 * waits for any save this module started, and the Core flushes settings before it exits.
 *
 * Values are whole numbers kept between the counter's own lowest value and a global ceiling
 * (COUNTER_LIMITS); a change that would pass either stops there.
 *
 * Rehearsal (D-47): a change a rehearsal made (`pretend`) is shown while it runs and never saved, and goes
 * when it ends. A real change during a rehearsal (the streamer's own, a real viewer's) is saved as ever, and
 * shown on top of the rehearsal's.
 */
import type { HealthStatus } from "../diagnostics/index.js";
import type { ActionRegistry } from "../engine/index.js";
import { systemClock, type Clock, type Logger } from "../ports/index.js";
import { SettingsError, type Settings } from "../settings/index.js";
import { createCounterActions } from "./actions.js";
import {
  clampValue,
  COUNTER_LIMITS,
  counterName,
  countersArea,
  CountersValidationError,
  idFromName,
  parseCounter,
  parseCounterList,
  type Counter,
  type CounterChatSettings,
  type CounterInput,
  type CounterLastChange,
  type CountersSettings,
} from "./definitions.js";

export type CountersErrorCode = "not-found" | "invalid" | "read-only" | "write-failed";

/** Every message is plain words a streamer can read. */
export class CountersError extends Error {
  readonly code: CountersErrorCode;
  constructor(code: CountersErrorCode, message: string) {
    super(message);
    this.name = "CountersError";
    this.code = code;
  }
}

export interface CountersDeps {
  /** Opened before use, with `countersArea` registered. */
  settings: Settings;
  logger: Logger;
  /** For the time of each change (D-27 "Last: ... 21:04"). Default: the system clock. */
  clock?: Clock;
  /** Rehearsal (D-47): its changes are dropped when it ends. Without it, a pretend change does nothing. */
  rehearsal?: { active(): boolean; subscribe(listener: (active: boolean) => void): () => void };
}

/** Changes to a counter's settings (not its value). `chat` changes only the fields given. */
export type CounterChanges = Partial<Pick<Counter, "name" | "label" | "step" | "min" | "startAt" | "inCompact">> & { chat?: Partial<CounterChatSettings> };

/** Who made a change and from where, kept as the counter's last change. Default: the window, nobody named. */
export interface CounterChangeBy {
  by?: string | null;
  via?: CounterLastChange["via"];
  /** A rehearsal made it (D-47): shown while it runs, never saved, gone when it ends. */
  pretend?: boolean;
}

export interface Counters {
  list(): readonly Counter[];
  /** By id, then by name (case ignored). Null when there is none. */
  get(idOrName: string): Counter | null;
  /** Adds a counter. With no id, one is made from the name ("Boss attempts" -> "boss_attempts"). */
  create(input: CounterInput): Promise<Counter>;
  /** Changes a counter's name, label, step or lowest value. The value is kept (raised to a new lowest value). */
  update(id: string, changes: CounterChanges): Promise<Counter>;
  rename(id: string, name: string): Promise<Counter>;
  remove(id: string): Promise<void>;
  /** Adds n (default: the counter's step). */
  add(id: string, n?: number, who?: CounterChangeBy): Promise<Counter>;
  /** Takes away n (default: the counter's step), stopping at the lowest value. */
  subtract(id: string, n?: number, who?: CounterChangeBy): Promise<Counter>;
  set(id: string, value: number, who?: CounterChangeBy): Promise<Counter>;
  /** Back to the lowest value (decision 36). */
  reset(id: string, who?: CounterChangeBy): Promise<Counter>;
  /** Called after every change with the whole list. */
  subscribe(listener: (counters: readonly Counter[]) => void): () => void;
  /** Adds the counter.* actions to the action registry. Returns a function that removes them. */
  registerActions(registry: Pick<ActionRegistry, "register">): () => void;
  /** Waits for every save this module started. */
  stop(): Promise<void>;
  health(): HealthStatus;
}

const notFound = (idOrName: string): CountersError =>
  new CountersError("not-found", `There is no counter called "${idOrName.slice(0, COUNTER_LIMITS.name)}". Check the name on the Counters screen.`);

export function createCounters(deps: CountersDeps): Counters {
  const { settings } = deps;
  const clock = deps.clock ?? systemClock;
  const log = deps.logger.child("counters");
  const current = (): CountersSettings => settings.get(countersArea);
  const pending = new Set<Promise<unknown>>();
  /** Memory is ahead of the disk: the settings module keeps trying to save, and this clears when it has. */
  const notSaved = (): boolean => settings.unsavedAreas().includes(countersArea.name);

  /** While a rehearsal runs: each counter it changed, as it has it now (real changes since on top). Never saved. */
  const pretend = new Map<string, Pick<Counter, "value" | "last">>();
  const listeners = new Set<(counters: readonly Counter[]) => void>();
  const shown = (list: readonly Counter[]): Counter[] =>
    pretend.size === 0 ? [...list] : list.map((c) => (pretend.has(c.id) ? { ...c, ...pretend.get(c.id)! } : c));
  const tell = (): void => {
    const list = shown(current().counters);
    for (const listener of [...listeners]) {
      try {
        listener(list);
      } catch (err) {
        log.warn("a counters listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  };
  // Starting or ending a rehearsal starts its changes afresh, or drops them.
  const stopRehearsal = deps.rehearsal?.subscribe(() => {
    if (pretend.size === 0) return;
    pretend.clear();
    tell();
  });

  const find = (idOrName: string): Counter | null => {
    const list = shown(current().counters);
    const key = idOrName.trim();
    return list.find((c) => c.id === key) ?? list.find((c) => c.name.toLowerCase() === key.toLowerCase()) ?? null;
  };

  const byId = (id: string): Counter => {
    const found = current().counters.find((c) => c.id === id);
    if (!found) throw notFound(id);
    return found;
  };

  function validate<T>(parse: () => T): T {
    try {
      return parse();
    } catch (err) {
      if (err instanceof CountersValidationError) throw new CountersError("invalid", err.message);
      throw err;
    }
  }

  async function write(counters: Counter[]): Promise<void> {
    const checked = validate(() => parseCounterList(counters));
    // settings.set updates memory before it saves, so the next change builds on this one.
    const saving = settings.set(countersArea, { counters: checked });
    pending.add(saving);
    try {
      await saving;
    } catch (err) {
      if (err instanceof SettingsError) {
        if (err.code === "read-only")
          throw new CountersError(
            "read-only",
            "Your counters were saved by a newer ShowSteward, so they cannot be changed here. Update ShowSteward to change them.",
          );
        if (err.code === "unreadable")
          throw new CountersError("read-only", "ShowSteward couldn't read your counters yet, so nothing was changed. It keeps trying: try again in a moment.");
        if (err.code === "write-failed")
          throw new CountersError("write-failed", "ShowSteward could not save your counters. The new count is in use, and it keeps trying to save it.");
        if (err.code === "invalid-value" || err.code === "credential-in-settings") throw new CountersError("invalid", "This counter is not valid.");
      }
      throw err;
    } finally {
      pending.delete(saving);
    }
  }

  const replace = (next: Counter): Counter[] => current().counters.map((c) => (c.id === next.id ? next : c));

  /**
   * Sets a counter's value (clamped) from what `to` makes of it, notes the change and saves. No save when
   * nothing changes. A rehearsal's change is only shown; a real one is saved, and made to the rehearsal's
   * value as well.
   */
  async function setValue(id: string, to: (counter: Counter) => number, kind: CounterLastChange["kind"], who: CounterChangeBy = {}): Promise<Counter> {
    const real = byId(id);
    const changed = (counter: Counter): Counter | null => {
      const value = clampValue(to(counter), counter.min);
      if (value === counter.value) return null;
      const last: CounterLastChange = {
        kind,
        delta: value - counter.value,
        to: value,
        by: who.by?.slice(0, 64) ?? null,
        via: who.via ?? "window",
        at: clock.now().getTime(),
      };
      return { ...counter, value, last };
    };
    const seen = pretend.get(id);
    const rehearsed = seen ? { ...real, ...seen } : real;
    if (who.pretend) {
      // Late, after its rehearsal ended: nothing to show it on.
      if (deps.rehearsal?.active() !== true) return rehearsed;
      const next = changed(rehearsed);
      if (!next) return rehearsed;
      pretend.set(id, { value: next.value, last: next.last });
      tell();
      return next;
    }
    const also = seen ? changed(rehearsed) : null;
    if (also) pretend.set(id, { value: also.value, last: also.last });
    const next = changed(real);
    if (next) await write(replace(next));
    else if (also) tell();
    const now = next ?? real;
    return pretend.has(id) ? { ...now, ...pretend.get(id)! } : now;
  }

  function amount(n: number | undefined, counter: Counter): number {
    if (n === undefined) return counter.step;
    if (!Number.isInteger(n) || n < 0 || n > COUNTER_LIMITS.maxAmount)
      throw new CountersError("invalid", `The amount must be a whole number from 0 to ${COUNTER_LIMITS.maxAmount}.`);
    return n;
  }

  const counters: Counters = {
    list: () => shown(current().counters),
    get: find,

    async create(input) {
      const list = current().counters;
      const name = validate(() => counterName(input.name));
      const id = input.id ?? idFromName(name, new Set(list.map((c) => c.id)));
      if (list.some((c) => c.id === id)) throw new CountersError("invalid", `There is already a counter with the id "${id}".`);
      if (list.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new CountersError("invalid", `There is already a counter called "${name}".`);
      const counter = validate(() => parseCounter({ ...input, id, name }));
      await write([...list, counter]);
      log.info("counter added", { id });
      return counter;
    },

    async update(id, changes) {
      const counter = byId(id);
      const { chat, ...rest } = changes;
      const given = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
      const chatGiven = Object.fromEntries(Object.entries(chat ?? {}).filter(([, v]) => v !== undefined));
      const next = validate(() => parseCounter({ ...counter, ...given, chat: { ...counter.chat, ...chatGiven }, id }));
      await write(replace(next));
      return next;
    },

    rename: (id, name) => counters.update(id, { name }),

    async remove(id) {
      byId(id);
      await write(current().counters.filter((c) => c.id !== id));
      log.info("counter removed", { id });
    },

    async add(id, n, who) {
      const by = amount(n, byId(id));
      return setValue(id, (c) => c.value + by, "add", who);
    },

    async subtract(id, n, who) {
      const by = amount(n, byId(id));
      return setValue(id, (c) => c.value - by, "subtract", who);
    },

    async set(id, value, who) {
      if (!Number.isInteger(value)) throw new CountersError("invalid", "A counter can only be set to a whole number.");
      return setValue(id, () => value, "set", who);
    },

    async reset(id, who) {
      return setValue(id, (c) => c.min, "reset", who);
    },

    subscribe(listener) {
      listeners.add(listener);
      const stop = settings.subscribe(countersArea, (value) => listener(shown(value.counters)));
      return () => {
        stop();
        listeners.delete(listener);
      };
    },

    registerActions(registry) {
      const actions = createCounterActions({
        resolve(idOrName) {
          const found = find(idOrName);
          if (!found) throw notFound(idOrName);
          return found;
        },
        add: (id, n, who) => counters.add(id, n, who),
        subtract: (id, n, who) => counters.subtract(id, n, who),
        set: (id, value, who) => counters.set(id, value, who),
        reset: (id, who) => counters.reset(id, who),
      });
      const removers = [registry.register(actions.add), registry.register(actions.subtract), registry.register(actions.set), registry.register(actions.reset)];
      return () => removers.forEach((remove) => remove());
    },

    async stop() {
      stopRehearsal?.();
      await Promise.allSettled([...pending]);
    },

    health() {
      const status = settings.status(countersArea);
      if (status.state === "too-new") return { state: "degraded", reason: "Your counters were saved by a newer ShowSteward, so they cannot be changed here." };
      if (status.state === "unreadable")
        return { state: "degraded", reason: "ShowSteward couldn't read your counters yet, so they can't be changed. It keeps trying." };
      if (notSaved()) return { state: "degraded", reason: "ShowSteward could not save your counters to disk. It keeps trying." };
      const count = current().counters.length;
      return { state: "ok", reason: count === 0 ? "No counters yet." : `${count} counter${count === 1 ? "" : "s"}.` };
    },
  };
  return counters;
}
