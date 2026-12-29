/**
 * A text box that saves itself: when focus leaves it, on Enter, and when the screen goes, so nothing
 * half-typed is ever on stream (decision 94). A value a button put in it, with the focus elsewhere, is
 * saved a moment later. Shared by the editors that work this way (counters, built-in commands).
 *
 * "Editing" means typed, not focused: until something is typed the box follows the Core, and only
 * what the person changed, compared with the value they started from, is ever sent. So clicking in and
 * out of "Count now" while chat moves the count never puts the old one back.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useLeaveGuard } from "./leave-guard.js";

/** For words put in by a button while the box doesn't have the focus. */
const AUTOSAVE_MS = 700;

/** What a box's save says: null when saved, else why not, in plain words. Never throws. */
export type SaveText = (text: string) => Promise<string | null>;

export interface SavedTextLook {
  value: string;
  /** Why the last save was refused; the box keeps what was typed. */
  error: string | null;
}

export interface SavedTextBox {
  /** The Core's value, now. */
  follow(server: string): void;
  type(text: string): void;
  focus(): void;
  /** Focus left: sends what was typed. A refused text waits for Enter or a change. */
  blur(): void;
  enter(): void;
  /** Typed and not saved yet (or refused). */
  dirty(): boolean;
  /** Sends what is typed; true once nothing is left to save, else why not. */
  settle(): Promise<true | string>;
  /** Goes back to the Core's value. */
  discard(): void;
}

export function createSavedText({
  server,
  save,
  show,
  delayMs = AUTOSAVE_MS,
}: {
  server: string;
  save: SaveText;
  show: (look: SavedTextLook) => void;
  delayMs?: number;
}): SavedTextBox {
  let core = server;
  /** What was last saved, until the Core's own copy of it arrives. */
  let sent: string | null = null;
  /** The value typing started from; null once something was sent since. */
  let from: string | null = null;
  let typed: string | null = null;
  /** Saved, and still shown as it was typed while the caret is in the box ("Deaths " before "Deaths today"). */
  let kept: string | null = null;
  let error: string | null = null;
  /** The text the error is about. */
  let refused: string | null = null;
  let focused = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<void> | null = null;
  let again = false;

  const draw = (): void => show({ value: typed ?? kept ?? core, error });
  const unchanged = (text: string): boolean => text === (sent ?? core) || text === from;

  const send = async (): Promise<void> => {
    let text: string | null;
    do {
      again = false;
      text = typed;
      if (text === null) break;
      if (unchanged(text)) {
        typed = null;
        error = null;
        break;
      }
      from = null;
      error = await save(text);
      refused = error === null ? null : text;
      if (error === null) {
        sent = text;
        if (typed === text) {
          typed = null;
          kept = focused ? text : null;
        }
      }
      // Typed on meanwhile, and that was to be sent too.
    } while (again && typed !== text);
    draw();
  };
  const commit = (): Promise<void> => {
    clearTimeout(timer);
    if (sending) again = true;
    else
      sending = send().finally(() => {
        sending = null;
      });
    return sending;
  };

  return {
    follow(next) {
      if (next === core) return;
      core = next;
      sent = null;
      if (kept !== null && kept.trim() !== next.trim()) kept = null;
      draw();
    },
    type(text) {
      if (typed === null) from = sent ?? core;
      typed = text;
      kept = null;
      clearTimeout(timer);
      if (!focused) timer = setTimeout(() => void commit(), delayMs);
      draw();
    },
    focus() {
      focused = true;
    },
    blur() {
      focused = false;
      kept = null;
      if (typed !== null && typed !== refused) void commit();
      else draw();
    },
    enter() {
      if (typed !== null) void commit();
    },
    dirty: () => typed !== null && (sending !== null || !unchanged(typed)),
    async settle() {
      while (typed !== null) {
        await commit();
        if (error !== null) return error;
      }
      return true;
    },
    discard() {
      clearTimeout(timer);
      again = false;
      typed = null;
      error = null;
      draw();
    },
  };
}

/** The box for a component. `name` is what is being edited, for the question asked when leaving and it can't be saved. */
export function useSavedText(server: string, save: SaveText, name: string) {
  const latest = useRef(save);
  latest.current = save;
  const [look, setLook] = useState<SavedTextLook>({ value: server, error: null });
  const ref = useRef<SavedTextBox | null>(null);
  ref.current ??= createSavedText({ server, save: (text) => latest.current(text), show: setLook });
  const box = ref.current;
  useEffect(() => box.follow(server), [box, server]);
  // The screen goes (another page was asked for from outside): what was typed is sent, not dropped.
  useEffect(() => () => void (box.dirty() && box.settle()), [box]);
  useLeaveGuard({ name: () => name, dirty: () => box.dirty(), save: () => box.settle(), discard: () => box.discard(), quiet: true });
  return {
    value: look.value,
    error: look.error,
    /** As if typed: for a value put in by a button. */
    set: (text: string): void => box.type(text),
    /** The props the input gets. */
    bind: {
      value: look.value,
      onChange: (event: { currentTarget: { value: string } }): void => box.type(event.currentTarget.value),
      onFocus: (): void => box.focus(),
      onBlur: (): void => box.blur(),
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>): void => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        box.enter();
      },
    },
  };
}

export type SavedTextField = ReturnType<typeof useSavedText>;
