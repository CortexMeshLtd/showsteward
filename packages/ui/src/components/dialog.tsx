/**
 * Dialogs on the native <dialog> (top layer, focus trap, Esc). Adds what it lacks: focus goes
 * back to whatever opened the dialog, or to a fallback if that has gone, and the confirmation
 * pattern from the mock-ups (X-07): the title names the action, one sentence says what will
 * happen, the action is on the right and named by its verb, and the safe choice has focus.
 */
import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../icons/icons.js";
import { ownWords, spell } from "../spelling.js";
import { mergeRefs } from "./tooltip.js";

/** What focus can return to. An HTMLElement fits; tests pass plain objects. */
export interface FocusTarget {
  readonly isConnected: boolean;
  focus(): void;
  /** Present on buttons and inputs. */
  readonly disabled?: boolean;
}

/**
 * Remembers `opener` and returns a function that puts focus back on it, or on `fallback()` if
 * the opener has left the page or been disabled meanwhile. `goneOn`: the person is already in something
 * else, which keeps the focus.
 */
export function focusReturn(opener: FocusTarget | null, fallback?: () => FocusTarget | null, goneOn?: () => boolean): () => void {
  return () => {
    if (goneOn?.()) return;
    const usable = (t: FocusTarget | null | undefined): t is FocusTarget => !!t && t.isConnected && !t.disabled;
    if (usable(opener)) opener.focus();
    else {
      const other = fallback?.();
      if (usable(other)) other.focus();
    }
  };
}

/** Gives an element the autofocus attribute, which showModal() uses to place focus. */
export const autofocus = (el: HTMLElement | null): void => {
  el?.setAttribute("autofocus", "");
};

/** The dialogs open in the window, the newest last, and who wants to know when that changes. */
export interface DialogStack<D extends { readonly open: boolean }> {
  opened(dialog: D): void;
  /** It closed, or is about to leave the page. */
  closed(dialog: D): void;
  /** The one on top, or null. One told to close no longer counts, even before its close event. */
  top(): D | null;
  watch(listener: () => void): () => void;
}

export function createDialogStack<D extends { readonly open: boolean }>(): DialogStack<D> {
  let list: D[] = [];
  const listeners = new Set<() => void>();
  const tell = (): void => listeners.forEach((listener) => listener());
  return {
    opened(dialog) {
      list = [...list.filter((d) => d !== dialog), dialog];
      tell();
    },
    closed(dialog) {
      if (!list.includes(dialog)) return;
      list = list.filter((d) => d !== dialog);
      tell();
    },
    top: () => list.findLast((d) => d.open) ?? null,
    watch(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/**
 * A modal dialog is in the browser's top layer and makes everything outside it inert, so what must
 * be seen and heard over it (the toasts) has to be inside the one on top.
 */
export const openDialogs = createDialogStack<HTMLDialogElement>();

/** A question takes no press for this long after it opens, or after one over it closes. */
export const QUESTION_SETTLE_MS = 500;

/** A press on an open question, as its click or keydown event has it. `typing`: in a text box. */
export interface QuestionPress {
  type: string;
  detail?: number;
  key?: string;
  repeat?: boolean;
  typing?: boolean;
}

/**
 * Whether a press was meant for this question. One made as it opens, the second click of a double click,
 * or a key held down belongs to what was on the screen before it.
 */
export function meantForQuestion(press: QuestionPress, settling: boolean): boolean {
  if (press.type === "click") return !settling && (press.detail ?? 0) <= 1;
  const presses = press.key === "Enter" || press.key === "Escape" || (press.key === " " && !press.typing);
  return !presses || (!settling && !press.repeat);
}

const SETTLING = "data-settling";

/** Holds back the presses that were not meant for the question. Returns how to stop. */
function guardQuestion(dialog: HTMLDialogElement): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onTop = false;
  const look = (): void => {
    const was = onTop;
    onTop = openDialogs.top() === dialog;
    if (!onTop || was) return;
    dialog.setAttribute(SETTLING, "");
    clearTimeout(timer);
    timer = setTimeout(() => dialog.removeAttribute(SETTLING), QUESTION_SETTLE_MS);
  };
  const hold = (event: Event, press: QuestionPress): void => {
    if (meantForQuestion(press, dialog.hasAttribute(SETTLING))) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const click = (event: MouseEvent): void => hold(event, event);
  const key = (event: KeyboardEvent): void => {
    const typing = event.target instanceof Element && event.target.matches("textarea, input:not([type=checkbox], [type=radio])");
    hold(event, { type: event.type, key: event.key, repeat: event.repeat, typing });
  };
  // Such a press must not take the keyboard off the safe answer either.
  const down = (event: MouseEvent): void => {
    if (dialog.hasAttribute(SETTLING)) event.preventDefault();
  };
  dialog.addEventListener("click", click, true);
  dialog.addEventListener("keydown", key, true);
  dialog.addEventListener("mousedown", down, true);
  const stopWatching = openDialogs.watch(look);
  return () => {
    stopWatching();
    clearTimeout(timer);
    dialog.removeEventListener("click", click, true);
    dialog.removeEventListener("keydown", key, true);
    dialog.removeEventListener("mousedown", down, true);
  };
}

export interface DialogProps {
  className?: string;
  /**
   * One of three widths (decision 62, UX-104): "narrow" 460 px (the default, as before), "wide" 680 px,
   * "xwide" 900 px; narrower when the window is. Nothing inside may be wider (no sideways scroll bar).
   */
  size?: "narrow" | "wide" | "xwide";
  /** It asks something: a press that was meant for what was there before it does nothing. */
  question?: boolean;
  /** Id of the dialog's title. */
  labelledBy?: string;
  describedBy?: string;
  /** Where the <dialog> element goes (default: the body). A themed box gives it that theme. */
  host?: Element | null;
  /** Where focus goes if the opener has gone when the dialog closes. */
  fallbackFocus?: () => HTMLElement | null;
  /** Called once the dialog has closed, with its returnValue ("" for Esc). Unmount it then. */
  onClose: (returnValue: string) => void;
  children: ReactNode;
  ref?: Ref<HTMLDialogElement>;
}

/**
 * A modal <dialog>, open while it is mounted. Close it with the element's close(value) (or Esc);
 * focus then returns to the element that had it when the dialog opened.
 */
export function Dialog({
  className = "dialog",
  size = "narrow",
  question = false,
  labelledBy,
  describedBy,
  host,
  fallbackFocus,
  onClose,
  children,
  ref,
}: DialogProps): ReactElement {
  const own = useRef<HTMLDialogElement | null>(null);
  const latest = useRef({ onClose, fallbackFocus });
  latest.current = { onClose, fallbackFocus };

  useLayoutEffect(() => {
    const dialog = own.current;
    if (!dialog) return;
    const restore = focusReturn(
      document.activeElement instanceof HTMLElement ? document.activeElement : null,
      () => latest.current.fallbackFocus?.() ?? null,
      // The browser says it closed a moment after it did, on a busy computer long enough to have pressed another box.
      () => {
        const at = document.activeElement;
        return at !== null && at !== document.body && !dialog.contains(at);
      },
    );
    dialog.returnValue = "";
    const closed = (): void => {
      openDialogs.closed(dialog);
      restore();
      latest.current.onClose(dialog.returnValue);
    };
    dialog.addEventListener("close", closed, { once: true });
    const stopGuarding = question ? guardQuestion(dialog) : undefined;
    dialog.showModal();
    openDialogs.opened(dialog);
    return () => {
      stopGuarding?.();
      dialog.removeEventListener("close", closed);
      if (dialog.open) dialog.close();
      openDialogs.closed(dialog);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a dialog stays what it opened as
  }, []);

  return createPortal(
    <dialog
      ref={mergeRefs(own, ref)}
      className={size === "narrow" ? className : `${className} ${size}`}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
    >
      {children}
    </dialog>,
    host ?? document.body,
  );
}

export interface ConfirmOptions {
  /** Names the action and the thing: "Ban mossy_owl?", never "Are you sure?". It and the body are drawn as given: spell your own words with spelt (spelling.ts). */
  title: string;
  /** One sentence: what will happen, whether it can be undone, who will notice. */
  body: string;
  /** The verb: "Ban", "Delete command". */
  confirmLabel: string;
  /** The button's words hold somebody's own name ("Delete Mossy coins"): left as written (spelling.ts). */
  asWritten?: boolean;
  cancelLabel?: string;
  /** danger (red) when it removes something; primary (pink) when it only starts something. */
  tone?: "danger" | "primary";
  icon?: IconName;
  host?: HTMLElement;
  fallbackFocus?: () => HTMLElement | null;
}

/** The confirmation dialog. `onDone(true)` only if the action button was pressed. */
export function ConfirmDialog({ options, onDone }: { options: ConfirmOptions; onDone: (confirmed: boolean) => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = (value: string) => () => dialog.current?.close(value);
  return (
    <Dialog
      ref={dialog}
      question
      labelledBy={`dlg-title-${id}`}
      describedBy={`dlg-body-${id}`}
      host={options.host}
      fallbackFocus={options.fallbackFocus}
      onClose={(value) => onDone(value === "confirm")}
    >
      <h2 id={`dlg-title-${id}`}>{options.title}</h2>
      <p id={`dlg-body-${id}`}>{options.body}</p>
      <div className="row end">
        <button className="btn ghost" type="button" ref={autofocus} onClick={close("cancel")}>
          {spell(options.cancelLabel ?? "Cancel")}
        </button>
        <button className={`btn ${options.tone ?? "danger"}`} type="button" onClick={close("confirm")}>
          {options.icon && <Icon name={options.icon} size="sm" />}
          {ownWords(options.confirmLabel, options.asWritten)}
        </button>
      </div>
    </Dialog>
  );
}

/**
 * Asks for confirmation from a component: `const [confirm, dialog] = useConfirm()`, render
 * `{dialog}`, then `if (await confirm({...}))`. Resolves true only if the action was pressed.
 */
export function useConfirm(): [confirm: (options: ConfirmOptions) => Promise<boolean>, dialog: ReactNode] {
  const [pending, setPending] = useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);
  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ options, resolve })), []);
  const dialog = pending && (
    <ConfirmDialog
      options={pending.options}
      onDone={(ok) => {
        setPending(null);
        pending.resolve(ok);
      }}
    />
  );
  return [confirm, dialog];
}
