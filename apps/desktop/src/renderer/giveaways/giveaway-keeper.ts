/**
 * Saves one giveaway as it is changed (S-63), as the wheels' keeper does (wheel-keeper.ts): a change shows at once
 * and goes to the Core with the version it was made on (`base`), one save at a time. A change waits while the Core is
 * away. A mod can change the same giveaway from the mod view (decision 68): the Core then refuses the save as
 * `changedElsewhere`, the keeper reads the newest copy, makes the streamer's change again on top of it, and says so
 * (`elsewhere`), so neither undoes the other and nothing typed is lost (lessons 1 to 5).
 *
 * A giveaway that isn't saved yet (New giveaway) is held here until it can be: its first save has no `base`, and
 * while it can't pass the contract (no prize yet) nothing is sent and `held` says why (lesson 195).
 */
import type { GiveawaySetup, GiveawaysResult } from "@showsteward/protocol";
import { failureText } from "../commands/commands-format.js";
import { saveProblem } from "./giveaways-format.js";

/** Typing is sent this long after the last key. */
const TYPING_MS = 600;
/** Another window saving at the same moment, over and over, is given up on after this many goes. */
const MOST_TRIES = 5;
/** No answer, though the Core seems to be there: tried again this soon. */
const AGAIN_MS = 3_000;
export const NO_ANSWER = "ShowSteward's background service isn't answering. It is saved when it is back.";

export type GiveawayChange = (g: GiveawaySetup) => GiveawaySetup;

export interface GiveawayKeeperDeps {
  send: (base: number | null, giveaway: GiveawaySetup) => Promise<GiveawaysResult>;
  /** Something to draw again. */
  changed: () => void;
  typingMs?: number;
  /** A text box is half typed: what was typed waits for `left` (shell/typing.ts, decision 94). */
  typing?: () => boolean;
}

export interface GiveawayKeeper {
  /** The giveaway to draw: the Core's, with every change made here. */
  now(): GiveawaySetup;
  /** The Core has it (false for a New giveaway not saved yet). */
  saved(): boolean;
  /** The Core's newest copy; null once it isn't in the Core's list (deleted somewhere else). */
  follow(giveaway: GiveawaySetup | null): void;
  connected(on: boolean): void;
  /** `key`: the next change with the same key takes its place. `typing`: waits for the keys to stop and the box to be left. */
  change(change: GiveawayChange, options?: { key?: string; typing?: boolean }): void;
  /** Why the last save was refused, or null. */
  problem(): string | null;
  /** Why a New giveaway isn't sent yet ("Write the prize."), or null. */
  held(): string | null;
  /** It was changed somewhere else (a mod, another window) since this page showed it. */
  elsewhere(): boolean;
  /** The streamer has read that it was changed elsewhere. */
  seen(): void;
  /** It was deleted somewhere else. */
  gone(): boolean;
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

interface Waiting {
  key: string | null;
  change: GiveawayChange;
}

const same = (a: GiveawaySetup, b: GiveawaySetup): boolean => JSON.stringify(a) === JSON.stringify(b);

export function createGiveawayKeeper(first: GiveawaySetup, saved: boolean, deps: GiveawayKeeperDeps): GiveawayKeeper {
  let core = { giveaway: first, saved };
  let waiting: Waiting[] = [];
  let problem: string | null = null;
  let held: string | null = null;
  let elsewhere = false;
  let gone = false;
  let online = true;
  /** The Core started again, and may count its versions from the beginning. */
  let anew = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Something typed waits for its box to be left. */
  let typed = false;
  let sending: Promise<true | string> | null = null;
  let drawn: GiveawaySetup | null = null;
  /** Says why a New giveaway can't go yet: not a refusal, so the waiting changes stay. */
  const HELD = Symbol("held");

  const now = (): GiveawaySetup => (drawn ??= waiting.reduce((g, w) => w.change(g), core.giveaway));
  const draw = (): void => {
    drawn = null;
    deps.changed();
  };

  const run = async (): Promise<true | string | typeof HELD> => {
    let tries = 0;
    /** After a refusal fewer go at once, until the one that was refused is the first that waits. */
    let most = Infinity;
    held = null;
    while (waiting.length > 0) {
      if (gone) return "This giveaway has been deleted.";
      const sent = waiting.slice(0, most);
      const giveaway = sent.reduce((g, x) => x.change(g), core.giveaway);
      if (core.saved && same(giveaway, core.giveaway)) {
        waiting = waiting.filter((w) => !sent.includes(w));
        continue;
      }
      // Not sendable as it is (a New giveaway with no prize yet): wait for the next change.
      const unready = saveProblem(giveaway);
      if (unready && sent.length === waiting.length) {
        held = unready;
        return HELD;
      }
      let result: GiveawaysResult | null = null;
      let refused = unready ?? "";
      if (!unready) {
        try {
          result = await deps.send(core.saved ? core.giveaway.version : null, giveaway);
        } catch (err) {
          if ((err as { code?: unknown } | null)?.code !== "bad_request") return NO_ANSWER;
          refused = failureText(err, "save");
        }
      }
      if (result) {
        const newest = result.state.saved.find((g) => g.id === giveaway.id);
        if (result.ok) waiting = waiting.filter((w) => !sent.includes(w));
        if (newest) core = { giveaway: newest, saved: true };
        if (result.ok) {
          tries = 0;
          if (most === Infinity) problem = null;
          else most = 1;
          draw();
          continue;
        }
        if (result.changedElsewhere) {
          if (!newest) {
            gone = core.saved;
            return result.reason;
          }
          // Changed somewhere else meanwhile: read again, and make these changes again on top of it.
          elsewhere = true;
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
        if (result === HELD) {
          problem = null;
          return held ?? "Not saved yet.";
        }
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
    saved: () => core.saved,
    follow(giveaway) {
      if (!giveaway) {
        // Only a saved one can be deleted; a New one isn't in the Core's list yet.
        if (core.saved && !gone) {
          gone = true;
          draw();
        }
        return;
      }
      if (core.saved && giveaway.version < core.giveaway.version && !anew) return;
      if (core.saved && !anew && sending === null && giveaway.version > core.giveaway.version) elsewhere = true;
      anew = false;
      gone = false;
      core = { giveaway, saved: true };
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
    held: () => (waiting.length > 0 ? held : null),
    elsewhere: () => elsewhere,
    seen() {
      elsewhere = false;
      draw();
    },
    gone: () => gone,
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
      held = null;
      draw();
    },
    left() {
      if (typed && online) void send();
    },
    stop: () => clearTimeout(timer),
  };
}
