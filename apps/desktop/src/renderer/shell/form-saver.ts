/**
 * How a form that saves by itself saves (the alert, variations, command and rule editors), apart from
 * React so it can be tested: one save at a time, of the form as it is when the save starts, a moment
 * after the last change. Everybody who asks while one is on its way waits for it, and only then is the
 * rest sent, so two saves never start from the same version.
 *
 * Each save names the version it was made from, so the Core refuses one that would cover a change made
 * somewhere else. `seen` is told of such a change (newer-version.tsx): the form follows it when nothing
 * here waits, and otherwise the person chooses (`take`, `keepMine`).
 */
import { useEffect, useReducer, useRef } from "react";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { useConnection } from "../connections/use-connection.js";
import { failureText } from "../commands/commands-format.js";
import { nextStep, useNewerVersion } from "./newer-version.js";
import { keptUnsaved } from "./why-not.js";

/**
 * "pending": waits for its moment. "held": waits for a Save of the person's own. "incomplete": can't be saved until
 * more is filled in. "failed": `problem` or the form itself says why.
 */
export type FormSaveState = "idle" | "pending" | "saving" | "saved" | "failed" | "held" | "incomplete";

/** The form was not saved. */
export interface NotSaved {
  /** One plain sentence, for the question on leaving. */
  why: string;
  /** "failed" when left out. */
  state?: "failed" | "incomplete" | "idle";
  /** The form shows it itself (beside a box), so it is not in `problem`. */
  shown?: boolean;
}
const isNotSaved = (answer: object): answer is NotSaved => "why" in answer && typeof answer.why === "string";

/** `V` is the thing as the Core has it. */
export interface FormSaverOptions<V extends object> {
  delayMs: number;
  /** As it was opened. Null: new, and not saved yet. */
  opened: V | null;
  /** When it was saved, for one that is shown as saved from the start. */
  savedAt?: number;
  /** Its stamp, and whether two versions are the same to this form. */
  stamp(version: V): number | undefined;
  same(a: V, b: V): boolean;
  /**
   * Sends the form as it is now, made from `from`. A form that can't be sent as it is answers why. `ask`: somebody
   * asked for this save (Done), so a box that is wrong is gone to.
   */
  send(from: V | null, ask: boolean): Promise<V> | NotSaved;
  /** What a refusal, or no answer, means for this form. Left out: its words. */
  refused?(err: unknown, ask: boolean): NotSaved;
  /** Saved. `newest`: nothing was changed meanwhile. `first`: it was new. */
  saved(version: V, now: { newest: boolean; first: boolean }): void;
  /** Shows this version in place of what is in the form. */
  show(version: V): void;
  /** Carries on from this version with what is in the form. `before` is the one it was made from. */
  adopt?(version: V, before: V | null): void;
  /** A text box is half typed: a save of its own waits for `soon`, which the editor calls as the box is left (typing.ts). */
  typing?(): boolean;
  /** Why changes to it wait for a Save of the person's own; null when they save by themselves. */
  held?(): string | null;
  /** Only shown, never changed here. */
  readOnly?(version: V | null): boolean;
  /** Changed and not saved, where that is more than "something was changed since the last save". */
  dirty?(): boolean;
  /** Why a save waits while both versions are shown. */
  clash: string;
}

export interface FormSaver<V extends object> {
  readonly state: FormSaveState;
  /** What the note in red says; null when there is nothing to say, or the form says it itself. */
  readonly problem: string | null;
  /** Why the last save did not happen. */
  readonly why: string;
  /** The version the form is working from. Null: new. */
  readonly version: V | null;
  /** The newer version, while the person is asked which to keep. */
  readonly clash: V | null;
  /** When it was saved last here. */
  readonly savedAt: number | null;
  /** The editor has gone. */
  readonly left: boolean;

  /** Call after every change. `now`: save without waiting for the next one. */
  changed(now?: boolean): void;
  /** Something is to be saved, but not by itself (a new rule from a template nobody touched). */
  touch(): void;
  /** Whether anything was changed since the last save, or since it was opened. */
  readonly edited: () => boolean;
  /** The same, by the form's own measure, for the question on leaving. */
  readonly dirty: () => boolean;
  readonly busy: () => boolean;
  /** What waits is saved now rather than in a moment. */
  readonly soon: () => void;
  /** True when the Core has everything. Never throws. `confirmed`: the person pressed Save on one that is held. */
  save(ask: boolean, confirmed?: boolean): Promise<boolean>;
  /** Nothing is sent by itself any more until the next change, and the save on its way has ended. */
  settle(): Promise<void>;
  /** The Core is back: what could not be sent is tried again. */
  retry(): void;
  /** The Core has this version now. Says what the form did with it. */
  seen(version: V): ReturnType<typeof nextStep>;
  /** The same version, with the Core's notes on it as they are now. */
  renew(version: V): void;
  /** Shows this version, in place of anything in the form. */
  take(version: V): void;
  /** Puts the last saved version back in the form. */
  readonly discard: () => void;
  /** Saves the form over the newer version. */
  keepMine(): Promise<boolean>;
  open(): void;
  /** The editor goes, or what it edits was deleted: nothing more is sent by itself. */
  close(): void;
}

/** `redraw` is called when any of what it shows has changed; `over` after each save, with whether it was made. */
export function createFormSaver<V extends object>(
  options: FormSaverOptions<V>,
  redraw: () => void = () => undefined,
  over: (ok: boolean) => void = () => undefined,
): FormSaver<V> {
  let state: FormSaveState = options.savedAt === undefined ? "idle" : "saved";
  let problem: string | null = null;
  let why = "";
  let version = options.opened;
  let clash: V | null = null;
  let savedAt: number | null = options.savedAt ?? null;
  let left = false;
  /** Changes made, and how many of them the Core has. */
  let edits = 0;
  let savedEdits = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<boolean> | null = null;
  /** The changes the Core has in use though its disk wouldn't take them: the next version seen is this form's own. */
  let inUse: number | null = null;
  /** The last save got no yes from the Core, rather than being stopped here. */
  let unanswered = false;

  const stop = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const put = (next: FormSaveState): void => {
    state = next;
    redraw();
  };
  const notSaved = (answer: NotSaved): false => {
    why = answer.why;
    if (answer.state === undefined || answer.state === "failed") problem = answer.shown ? null : answer.why;
    put(answer.state ?? "failed");
    return false;
  };
  const dirty = (): boolean => !left && (options.dirty?.() ?? edits !== savedEdits);
  /** `finished`: the box was left, or the change was a finished one, so there is nothing half typed to wait for. */
  const schedule = (delay: number, finished = false): void => {
    stop();
    if (left) return;
    if (options.held?.()) return put("held");
    put("pending");
    timer = setTimeout(() => {
      timer = null;
      if (finished || !options.typing?.()) void save(false);
    }, delay);
  };

  async function sendNow(ask: boolean): Promise<boolean> {
    const startedAt = edits;
    const from = version;
    unanswered = false;
    try {
      const answer = options.send(from, ask);
      if (isNotSaved(answer)) return notSaved(answer);
      put("saving");
      version = await answer;
    } catch (err) {
      unanswered = true;
      if (from !== null && keptUnsaved(err)) inUse = startedAt;
      return notSaved(options.refused?.(err, ask) ?? { why: failureText(err, "save") });
    }
    savedEdits = startedAt;
    inUse = null;
    savedAt = Date.now();
    problem = null;
    const newest = edits === startedAt;
    options.saved(version, { newest, first: from === null });
    put(newest ? "saved" : "pending");
    return true;
  }

  async function save(ask: boolean, confirmed = false): Promise<boolean> {
    stop();
    // Again after each: somebody else who waited may have started the next one.
    while (running) await running;
    if (options.readOnly?.(version) || (version !== null && edits === savedEdits)) return true;
    if (clash) return notSaved({ why: options.clash });
    const held = confirmed ? null : options.held?.();
    if (held) {
      why = held;
      put("held");
      return false;
    }
    stop();
    running = sendNow(ask);
    let ok: boolean;
    try {
      ok = await running;
    } finally {
      running = null;
    }
    if (ok && edits !== savedEdits && !timer) schedule(options.delayMs);
    over(ok);
    return ok;
  }

  const adopt = (next: V): void => {
    const before = version;
    version = next;
    clash = null;
    options.adopt?.(next, before);
    redraw();
  };
  const take = (next: V): void => {
    stop();
    version = next;
    clash = null;
    problem = null;
    savedEdits = edits;
    savedAt = Date.now();
    options.show(next);
    put("saved");
  };

  return {
    get state() {
      return state;
    },
    get problem() {
      return problem;
    },
    get why() {
      return why;
    },
    get version() {
      return version;
    },
    get clash() {
      return clash;
    },
    get savedAt() {
      return savedAt;
    },
    get left() {
      return left;
    },
    changed(now = false) {
      edits += 1;
      schedule(now ? 0 : options.delayMs, now);
    },
    touch() {
      if (edits === savedEdits) edits += 1;
    },
    edited: () => edits !== savedEdits,
    dirty,
    busy: () => running !== null,
    soon() {
      if (edits !== savedEdits) schedule(0, true);
    },
    save,
    async settle() {
      stop();
      while (running) await running;
      stop();
    },
    retry() {
      if (unanswered && !clash && !running && !timer && edits !== savedEdits) schedule(0, true);
    },
    seen(next) {
      const step = nextStep({
        from: version === null ? undefined : options.stamp(version),
        saved: options.stamp(next),
        same: version !== null && options.same(version, next),
        dirty: dirty(),
      });
      if (version === null || step === "nothing") return "nothing";
      if (inUse !== null) {
        savedEdits = inUse;
        inUse = null;
        adopt(next);
        if (edits !== savedEdits) schedule(0);
        return "restamp";
      }
      if (step === "clash") {
        stop();
        clash = next;
        notSaved({ why: options.clash });
      } else if (step === "take") take(next);
      else {
        adopt(next);
        if (dirty() && edits !== savedEdits) schedule(0);
      }
      return step;
    },
    renew(next) {
      version = next;
      redraw();
    },
    take,
    discard() {
      if (version === null) return;
      stop();
      savedEdits = edits;
      problem = null;
      options.show(version);
      put("saved");
    },
    async keepMine() {
      if (!clash) return true;
      adopt(clash);
      problem = null;
      return save(true);
    },
    open() {
      left = false;
    },
    close() {
      left = true;
      stop();
    },
  };
}

/** `createFormSaver` for an editor that stays while it is open. The options are those of the last drawing. */
export function useFormSaver<V extends object>(
  bridge: ShowStewardBridge,
  options: FormSaverOptions<V> & {
    /** The saved version, read again after each change to the rules. Null: there is none. */
    read(): Promise<V | null>;
    /** What was read, when that is more than `seen`. */
    got?(version: V): void;
  },
): { saver: FormSaver<V>; checkNewer: (readNow?: boolean) => void } {
  const latest = useRef(options);
  latest.current = options;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const check = useRef<(readNow?: boolean) => void>(() => undefined);
  const ref = useRef<FormSaver<V> | null>(null);
  ref.current ??= createFormSaver<V>(
    {
      delayMs: options.delayMs,
      opened: options.opened,
      ...(options.savedAt === undefined ? {} : { savedAt: options.savedAt }),
      clash: options.clash,
      stamp: (version) => latest.current.stamp(version),
      same: (a, b) => latest.current.same(a, b),
      send: (from, ask) => latest.current.send(from, ask),
      refused: (err, ask) => latest.current.refused?.(err, ask) ?? { why: failureText(err, "save") },
      saved: (version, now) => latest.current.saved(version, now),
      show: (version) => latest.current.show(version),
      adopt: (version, before) => latest.current.adopt?.(version, before),
      typing: () => latest.current.typing?.() ?? false,
      held: () => latest.current.held?.() ?? null,
      readOnly: (version) => latest.current.readOnly?.(version) ?? false,
      ...(options.dirty ? { dirty: () => latest.current.dirty!() } : {}),
    },
    redraw,
    // Refused: read again whatever happened, since that may be why.
    (ok) => check.current(!ok),
  );
  const saver = ref.current;
  check.current = useNewerVersion<V>(bridge, {
    read: () => latest.current.read(),
    busy: saver.busy,
    got: (version) => (latest.current.got ? latest.current.got(version) : void saver.seen(version)),
  });
  useEffect(() => {
    saver.open();
    return () => saver.close();
  }, [saver]);
  const connection = useConnection();
  useEffect(() => {
    if (connection === "connected") saver.retry();
  }, [connection, saver]);
  return { saver, checkNewer: check.current };
}
