/**
 * Toasts in the window's bottom-right corner, following the queue's rules (toast-queue.ts).
 * A bar of buttons along the bottom of the page (`clearOf`, toast-place.ts) lifts them above it, so
 * a toast never covers a control; around the toasts themselves clicks reach the page.
 * While a dialog is open they are inside it: anything outside a modal dialog is covered and silent.
 * Its words are drawn and said as given, as most carry a name: spell your own (S-02) with spelt or
 * spell where you write them (spelling.ts).
 * They never take focus. Screen readers hear each one through a hidden live region (polite;
 * assertive for problems); the visible stack is a labelled region whose buttons are reachable
 * by keyboard.
 *
 * Put one <ToastProvider> around the window's content; anything inside calls useToaster().show().
 */
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../icons/icons.js";
import { openDialogs } from "./dialog.js";
import { createToastQueue, type Timers, type Toast, type ToastInput, type ToastKind, type ToastState } from "./toast-queue.js";
import { TOAST_GAP, TOASTS_CLEAR_OF, toastBottom } from "./toast-place.js";

const LOOK: Record<ToastKind, { cls: string; icon: IconName; spoken: string }> = {
  done: { cls: "good", icon: "check", spoken: "Done" },
  info: { cls: "info", icon: "info", spoken: "Note" },
  warning: { cls: "warn", icon: "alert", spoken: "Warning" },
  problem: { cls: "bad", icon: "alert", spoken: "Problem" },
};

/** What a screen reader is told: the words the toast shows, after what kind it is. */
export const heardWords = (input: ToastInput): string => `${LOOK[input.kind].spoken}: ${input.title}${input.text ? `. ${input.text}` : ""}`;

/** A live region that has just been put somewhere else needs a moment before what it says is heard. */
const HEARD_AFTER_MS = 120;

/** Puts `el` last inside `parent`, keeping its animations and focus where the browser can. True when it moved. */
function moveInto(parent: Element, el: HTMLElement): boolean {
  if (el.parentElement === parent) return false;
  const keeping = (parent as { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
  if (keeping && el.isConnected && parent.isConnected) keeping.call(parent, el, null);
  else parent.append(el);
  return true;
}

export interface Toaster {
  show(input: ToastInput): number;
  dismiss(id: number): void;
}

/** What `useToaster` reads. For a page drawn as text in a test, where <ToastProvider> has nowhere to put its messages. */
export const ToasterContext = createContext<Toaster | null>(null);

/** The window's toaster. Needs a <ToastProvider> above. */
export function useToaster(): Toaster {
  const toaster = useContext(ToasterContext);
  if (!toaster) throw new Error("useToaster() needs a <ToastProvider> above it");
  return toaster;
}

const asGiven = (input: ToastInput): ToastInput => input;

export interface ToastProviderProps {
  children?: ReactNode;
  /** Where the toasts go (default: the body). */
  host?: HTMLElement;
  timers?: Timers;
  /** The bars along the bottom of a page that toasts sit above (a CSS selector; default TOASTS_CLEAR_OF). */
  clearOf?: string;
  /** A last look at each toast before it is shown, for words that take the place of a title a page wrote itself. */
  reword?: (input: ToastInput) => ToastInput;
  /** How long a problem stays (ToastQueueOptions); left out, until it is acted on or put away. */
  problemLifetimeMs?: number;
}

export function ToastProvider({ children, host, timers, clearOf = TOASTS_CLEAR_OF, reword = asGiven, problemLifetimeMs }: ToastProviderProps): ReactElement {
  const [state, setState] = useState<ToastState>({ visible: [], folded: 0, expanded: false });
  const polite = useRef<HTMLDivElement>(null);
  const assertive = useRef<HTMLDivElement>(null);
  const stack = useRef<HTMLElement>(null);
  // One box holds the toasts and the live regions, so they can move into a dialog and back as they are.
  const [box] = useState(() => {
    const el = document.createElement("div");
    el.style.display = "contents";
    return el;
  });
  const place = useRef((): boolean => false);
  place.current = () => moveInto(openDialogs.top() ?? host ?? document.body, box);
  useLayoutEffect(() => {
    place.current();
    const stop = openDialogs.watch(() => place.current());
    return () => {
      stop();
      box.remove();
    };
  }, [box]);
  const queue = useMemo(() => createToastQueue({ timers, onChange: setState, problemLifetimeMs }), [timers, problemLifetimeMs]);
  const toaster = useMemo<Toaster>(
    () => ({
      show(given) {
        const input = reword(given);
        const id = queue.push(input);
        // Set directly, so the same words said twice are heard twice.
        const region = input.kind === "problem" ? assertive.current : polite.current;
        const words = heardWords(input);
        const say = (): void => {
          if (region) region.textContent = words;
        };
        if (place.current()) setTimeout(say, HEARD_AFTER_MS);
        else say();
        return id;
      },
      dismiss: (id) => queue.dismiss(id),
    }),
    [queue, reword],
  );

  // While toasts show: above any bar of buttons along the bottom, again whenever the page changes.
  const showing = state.visible.length > 0 || state.folded > 0;
  useLayoutEffect(() => {
    const el = stack.current;
    if (!el) return;
    if (!showing) {
      el.style.bottom = "";
      return;
    }
    let frame = 0;
    let watched: Element[] = [];
    const soon = (): void => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const sizes = new ResizeObserver(soon);
    function place(): void {
      frame = 0;
      if (!el) return;
      const bars = [...document.querySelectorAll(clearOf)].filter((bar) => !el.contains(bar));
      if (bars.length !== watched.length || bars.some((bar, i) => bar !== watched[i])) {
        sizes.disconnect();
        for (const bar of bars) sizes.observe(bar);
        watched = bars;
      }
      const box = el.getBoundingClientRect();
      const bottom = toastBottom(
        bars.map((bar) => bar.getBoundingClientRect()),
        box,
        { width: window.innerWidth, height: window.innerHeight },
      );
      const next = bottom === TOAST_GAP ? "" : `${bottom}px`;
      if (el.style.bottom !== next) el.style.bottom = next;
    }
    place();
    // Pages come and go (a route change, a bar that appears), and they scroll.
    const pages = new MutationObserver(soon);
    pages.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", soon);
    window.addEventListener("scroll", soon, true);
    return () => {
      cancelAnimationFrame(frame);
      pages.disconnect();
      sizes.disconnect();
      window.removeEventListener("resize", soon);
      window.removeEventListener("scroll", soon, true);
    };
  }, [showing, state, clearOf]);

  return (
    <ToasterContext.Provider value={toaster}>
      {children}
      {createPortal(
        <>
          <section
            ref={stack}
            className="toasts"
            aria-label="Notifications"
            onPointerEnter={() => queue.pause()}
            onPointerLeave={() => queue.resume()}
            onFocus={() => queue.pause()}
            onBlur={(event) => {
              if (!stack.current?.contains(event.relatedTarget)) queue.resume();
            }}
          >
            {state.folded > 0 && (
              <button className="btn sm toast-more" type="button" onClick={() => queue.expand()}>
                {`${state.folded} more`}
              </button>
            )}
            {state.visible.map((toast) => (
              <ToastView key={toast.id} toast={toast} dismiss={() => queue.dismiss(toast.id)} />
            ))}
          </section>
          <div ref={polite} className="sr-only" aria-live="polite" />
          <div ref={assertive} className="sr-only" aria-live="assertive" />
        </>,
        box,
      )}
    </ToasterContext.Provider>
  );
}

export function ToastView({ toast, dismiss }: { toast: Toast; dismiss: () => void }): ReactElement {
  const look = LOOK[toast.kind];
  const { action } = toast;
  return (
    <div className={`toast ${look.cls}`} data-kind={toast.kind}>
      <Icon name={toast.icon ?? look.icon} />
      <div className="grow">
        <b>{toast.title}</b>
        {toast.text && <span>{toast.text}</span>}
      </div>
      {action && (
        <button
          className="btn sm"
          type="button"
          onClick={() => {
            action.run();
            dismiss();
          }}
        >
          {action.label}
        </button>
      )}
      {(toast.kind === "problem" || toast.kind === "warning") && (
        <button className="btn ghost icon sm" type="button" aria-label={`Dismiss: ${toast.title}`} onClick={dismiss}>
          <Icon name="x" size="sm" />
        </button>
      )}
    </div>
  );
}
