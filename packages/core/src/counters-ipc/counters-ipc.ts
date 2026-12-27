/**
 * Counters as windows see them (S-27, S-28, D-27): the `counters.*` methods, and the list the
 * `counters.state` topic carries (wired in app/core.ts).
 *
 * A counter's place on stream is its widget in the overlay layout (counters/placement.ts), so the
 * list joins the counters module and the overlay. A change from a window is recorded as one, for
 * D-27's "Last:" line, and never waits (the wait is for chat). Deleting a counter takes its widget
 * off the overlay first, so a deleted counter never leaves an empty card behind.
 */
import { COUNTERS_LIMITS, type AppMethodHandlers, type CounterView, type CountersList } from "@showsteward/protocol";
import type { CommandWords } from "../commands/index.js";
import { CountersError, type Counter, type CounterPlacer, type Counters } from "../counters/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { Logger } from "../ports/index.js";

export type CountersMethod = "counters.list" | "counters.create" | "counters.update" | "counters.remove" | "counters.change" | "counters.place";

export interface CountersHandlerDeps {
  counters: Counters;
  placer: CounterPlacer;
  /** What viewers type before a command ("!"). */
  prefix: () => string;
  /** Every command word in use: a counter's command must not be one, or two things would answer. */
  words?: Pick<CommandWords, "owner">;
  logger: Logger;
}

export function counterView(counter: Counter, placer: Pick<CounterPlacer, "placement">): CounterView {
  return { ...counter, chat: { ...counter.chat }, onStream: placer.placement(counter.id) };
}

/** Every counter as the windows show it. */
export function countersView(counters: Pick<Counters, "list">, placer: Pick<CounterPlacer, "placement">, prefix: string): CountersList {
  return { counters: counters.list().map((c) => counterView(c, placer)), max: COUNTERS_LIMITS.max, prefix };
}

/** CountersError messages are plain words with no secrets in them, so they cross IPC as they are. */
function ipcError(err: unknown): unknown {
  if (err instanceof IpcMethodError) return err;
  if (err instanceof CountersError) return new IpcMethodError(err.code === "write-failed" ? "internal" : "bad_request", err.message);
  const message = err instanceof Error && err.message ? err.message : "The counter could not be changed. Try again.";
  return new IpcMethodError("internal", message);
}

async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw ipcError(err);
  }
}

export function createCountersHandlers(deps: CountersHandlerDeps): Pick<AppMethodHandlers, CountersMethod> {
  const { counters, placer } = deps;
  const log = deps.logger.child("counters-ipc");
  const view = (counter: Counter): CounterView => counterView(counter, placer);

  const exists = (id: string): Counter => {
    const counter = counters.list().find((c) => c.id === id);
    if (!counter) throw new IpcMethodError("bad_request", "That counter has been deleted.");
    return counter;
  };

  /** Who else answers to a counter's command, in words; null when it is free. Two counters are checked where they are kept. */
  const takenBy = (command: string): string | null => {
    const owner = deps.words?.owner(command, { kinds: ["command", "rule", "wheel", "builtin"] });
    if (!owner) return null;
    const where = owner.kind === "builtin" ? "a built-in command of ShowSteward's" : "a command in Commands";
    return `${deps.prefix()}${command} is already ${where}. Choose another command for this counter.`;
  };

  /** A counter's command must not also be a command in Commands or a built-in: both would answer. */
  const checkCommand = (counter: Counter, before: Counter | null): void => {
    if (!counter.chat.enabled || (before?.chat.enabled && before.chat.command === counter.chat.command)) return;
    const taken = takenBy(counter.chat.command);
    if (taken) throw new IpcMethodError("bad_request", taken);
  };

  return {
    "counters.list": () => countersView(counters, placer, deps.prefix()),

    "counters.create": ({ onStream, chat, ...input }) =>
      call(async () => {
        if (counters.list().length >= COUNTERS_LIMITS.max)
          throw new CountersError("invalid", `ShowSteward keeps up to ${COUNTERS_LIMITS.max} counters. Delete one you no longer use first.`);
        const command = chat?.command ?? null;
        const taken = command === null ? null : takenBy(command.trim().replace(/^!/, "").toLowerCase());
        if (taken) throw new IpcMethodError("bad_request", taken);
        let counter = await counters.create({ ...input, ...(chat ? { chat } : {}) });
        // A command made from the name that something else already uses starts switched off rather than answering twice.
        if (counter.chat.enabled && takenBy(counter.chat.command)) counter = await counters.update(counter.id, { chat: { enabled: false } });
        if (onStream !== false) {
          await placer.place(counter.id, { show: true }).catch((err: unknown) => {
            log.warn("a new counter could not be put on stream", { counter: counter.id, error: err instanceof Error ? err.message : String(err) });
          });
        }
        return view(counter);
      }),

    "counters.update": ({ id, changes }) =>
      call(async () => {
        const before = exists(id);
        const { chat, ...rest } = changes;
        const defined = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
        const next = await counters.update(id, { ...defined, ...(chat ? { chat } : {}) });
        try {
          checkCommand(next, before);
        } catch (err) {
          // Put the chat settings back: the command clashes with one in Commands.
          await counters.update(id, { chat: before.chat });
          throw err;
        }
        return view(next);
      }),

    "counters.remove": ({ id }) =>
      call(async () => {
        exists(id);
        await placer.removeAll(id);
        await counters.remove(id);
        return null;
      }),

    "counters.change": (params) =>
      call(async () => {
        exists(params.id);
        const who = { via: params.via ?? ("window" as const) };
        switch (params.op) {
          case "add":
            return view(await counters.add(params.id, params.amount, who));
          case "subtract":
            return view(await counters.subtract(params.id, params.amount, who));
          case "set":
            return view(await counters.set(params.id, params.value, who));
          case "reset":
            return view(await counters.reset(params.id, who));
        }
      }),

    "counters.place": ({ id, ...request }) =>
      call(async () => {
        exists(id);
        await placer.place(id, request);
        return view(exists(id));
      }),
  };
}
