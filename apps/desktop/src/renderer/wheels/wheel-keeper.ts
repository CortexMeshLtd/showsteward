/**
 * Saves one wheel as it is changed (S-44), as the running order's keeper does (shows-keeper.ts): a
 * change shows at once, and goes to the Core with the revision it was made on, one save at a time. A
 * change waits while the Core is away, and one made on an older copy is made again on the newer one,
 * so two windows never undo each other and nothing typed is lost.
 */
import type { Wheel, WheelEntry, WheelsResult } from "@showsteward/protocol";
import { failureText } from "../commands/commands-format.js";
import { sameWheel, type WheelChange } from "./wheels-format.js";

/** Typing is sent this long after the last key. */
const TYPING_MS = 600;
/** Another window saving at the same moment, over and over, is given up on after this many goes. */
const MOST_TRIES = 5;
/** No answer, though the Core seems to be there: tried again this soon. */
const AGAIN_MS = 3_000;
const NO_ANSWER = "ShowSteward's background service isn't answering. It is saved when it is back.";

export interface WheelKeeperDeps {
  send: (rev: number, wheel: Wheel) => Promise<WheelsResult>;
  /** Something to draw again. */
  changed: () => void;
  typingMs?: number;
  /** A text box is half typed: what was typed waits for `left` (shell/typing.ts, decision 94). */
  typing?: () => boolean;
}

interface Waiting {
  key: string | null;
  change: WheelChange;
}

export interface WheelKeeper {
  /** The wheel to draw: the Core's, with every change made here. */
  now(): Wheel;
  /** The Core's newest. */
  follow(entry: WheelEntry): void;
  connected(on: boolean): void;
  /** `key`: the next change with the same key takes its place. `typing`: waits for the keys to stop and the box to be left. */
  change(change: WheelChange, options?: { key?: string; typing?: boolean }): void;
  /** Why the last save was refused, or null. */
  problem(): string | null;
  /** Anything the Core doesn't have yet. */
  dirty(): boolean;
  /** Sends everything: true once the Core has it, else why not. Never throws. */
  settle(): Promise<true | string>;
  /** Takes back the change that was refused, and sends what was made after it. */
  undo(): void;
  /** Throws away everything the Core doesn't have yet. */
  discard(): void;
  /** The box being typed in was left: what was typed goes now. */
  left(): void;
  stop(): void;
}

export function createWheelKeeper(first: WheelEntry, deps: WheelKeeperDeps): WheelKeeper {
  let core = { wheel: first.wheel, rev: first.rev };
  let waiting: Waiting[] = [];
  let problem: string | null = null;
  let online = true;
  /** The Core started again, and may count its revisions from the beginning. */
  let anew = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Something typed waits for its box to be left. */
  let typed = false;
  let sending: Promise<true | string> | null = null;
  let drawn: Wheel | null = null;

  const now = (): Wheel => (drawn ??= waiting.reduce((wheel, w) => w.change(wheel), core.wheel));
  const draw = (): void => {
    drawn = null;
    deps.changed();
  };

  const run = async (): Promise<true | string> => {
    let tries = 0;
    /** After a refusal fewer go at once, until the one that was refused is the first that waits. */
    let most = Infinity;
    while (waiting.length > 0) {
      const sent = waiting.slice(0, most);
      const wheel = sent.reduce((w, x) => x.change(w), core.wheel);
      if (sameWheel(wheel, core.wheel)) {
        waiting = waiting.filter((w) => !sent.includes(w));
        continue;
      }
      let result: WheelsResult | null = null;
      let refused = "";
      try {
        result = await deps.send(core.rev, wheel);
      } catch (err) {
        if ((err as { code?: unknown } | null)?.code !== "bad_request") return NO_ANSWER;
        refused = failureText(err, "save");
      }
      if (result) {
        const newest = result.state.wheels.find((e) => e.wheel.id === core.wheel.id);
        if (result.ok) waiting = waiting.filter((w) => !sent.includes(w));
        if (newest) core = { wheel: newest.wheel, rev: newest.rev };
        if (result.ok) {
          tries = 0;
          if (most === Infinity) problem = null;
          else most = 1;
          draw();
          continue;
        }
        if (!newest) return result.reason;
        if (result.changedElsewhere) {
          if (++tries >= MOST_TRIES) return result.reason;
          continue;
        }
        refused = result.reason;
      }
      // Taken back, or changed again, while it was on its way.
      if (!sent.some((w) => waiting.includes(w))) continue;
      if (sent.length === 1) return refused;
      most = sent.length - 1;
    }
    problem = null;
    return true;
  };
  const send = (): Promise<true | string> => {
    clearTimeout(timer);
    timer = undefined;
    typed = false;
    sending ??= run()
      .then((result) => {
        problem = result === true || result === NO_ANSWER ? null : result;
        if (result === NO_ANSWER && online) timer = setTimeout(() => void send(), AGAIN_MS);
        return result;
      })
      .finally(() => {
        sending = null;
        draw();
      });
    return sending;
  };
  const later = (typing: boolean): void => {
    clearTimeout(timer);
    timer = undefined;
    if (!online) return;
    typed = typing;
    if (typing) timer = setTimeout(() => void (deps.typing?.() || send()), deps.typingMs ?? TYPING_MS);
    else void send();
  };

  return {
    now,
    follow(entry) {
      if (entry.rev < core.rev && !anew) return;
      anew = false;
      core = { wheel: entry.wheel, rev: entry.rev };
      draw();
    },
    connected(on) {
      if (on === online) return;
      online = on;
      anew = on;
      if (on && waiting.length > 0) void send();
    },
    change(next, { key, typing = false } = {}) {
      const k = key ?? null;
      // Only the last one is replaced: those made after it start from what it did.
      const replaces = k !== null && waiting.at(-1)?.key === k;
      waiting = [...(replaces ? waiting.slice(0, -1) : waiting), { key: k, change: next }];
      draw();
      later(typing);
    },
    problem: () => problem,
    dirty: () => waiting.length > 0 || sending !== null,
    async settle() {
      while (waiting.length > 0 || sending) {
        const result = await send();
        if (result !== true) return result;
      }
      return true;
    },
    undo() {
      waiting = waiting.slice(1);
      problem = null;
      draw();
      later(false);
    },
    discard() {
      clearTimeout(timer);
      timer = undefined;
      waiting = [];
      problem = null;
      draw();
    },
    left() {
      if (typed && online) void send();
    },
    stop: () => clearTimeout(timer),
  };
}
