/**
 * Tooltips for icon-only controls and short hints, meeting WCAG 1.4.13: they show on hover and
 * on keyboard focus, stay while the pointer moves onto them, and Esc hides them. They live in
 * the top layer (popover), so they also show over dialogs, and are positioned with CSSOM.
 */
import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent,
  type MouseEvent,
  type ReactElement,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { ownWords } from "../spelling.js";

export type TooltipPlacement = "bottom" | "top" | "right";

export interface TooltipOptions {
  placement?: TooltipPlacement;
  /** Pointer delay before showing; keyboard focus shows at once. */
  delayMs?: number;
}

/** What the target element gets from the tooltip (merged with its own props). */
interface TargetProps {
  ref?: Ref<HTMLElement>;
  "aria-label"?: string;
  "aria-describedby"?: string;
  /** A Button's: icon-only, its label is its accessible name. */
  label?: string;
  iconOnly?: boolean;
  onPointerEnter?: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave?: (event: PointerEvent<HTMLElement>) => void;
  onFocus?: (event: FocusEvent<HTMLElement>) => void;
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
}

export interface TooltipProps extends TooltipOptions {
  text: string;
  /** The words hold a name or a sentence from the Core: left as written (spelling.ts). */
  asWritten?: boolean;
  /** One element: the control the tooltip is for. */
  children: ReactElement<TargetProps>;
}

const GAP = 6;
const MARGIN = 4;

/** Sets every ref in `refs` to the same element. */
export function mergeRefs<T>(...refs: (Ref<T> | undefined)[]): (el: T | null) => void {
  return (el) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    }
  };
}

/** Wraps a control with a tooltip. */
export function Tooltip({ text: given, asWritten, placement = "bottom", delayMs = 350, children }: TooltipProps): ReactElement {
  const text = ownWords(given, asWritten);
  const tipId = `tip-${useId()}`;
  const target = useRef<HTMLElement | null>(null);
  const tip = useRef<HTMLDivElement | null>(null);
  // Hidden popovers are display: none, so the tip is in the page from the start and
  // aria-describedby always resolves. It goes to the body, and into the nearest theme box when it
  // shows, so a light area gets a light tooltip.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const showTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => setHost(document.body), []);

  const themeBox = (): HTMLElement => {
    const box = target.current?.closest<HTMLElement>("[data-theme]");
    return box && box !== document.documentElement ? box : document.body;
  };

  const show = useCallback((): void => {
    clearTimeout(hideTimer.current);
    // What it has opened says more than its tip, which would lie over it and take the first Escape. The pointer comes to a
    // button anew when what it opens is drawn.
    if (target.current?.matches("[aria-haspopup][aria-expanded=true]")) return;
    setHost(themeBox());
    setOpen(true);
  }, []);
  const hide = useCallback((): void => {
    clearTimeout(showTimer.current);
    clearTimeout(hideTimer.current);
    setOpen(false);
  }, []);
  const later = (): void => {
    clearTimeout(showTimer.current);
    hideTimer.current = setTimeout(hide, 120);
  };

  useLayoutEffect(() => {
    const el = tip.current;
    if (!el) return;
    if (!open) {
      if (el.matches(":popover-open")) el.hidePopover();
      return;
    }
    if (!el.matches(":popover-open")) el.showPopover();
    place(target.current, el, placement);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        hide();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, host, placement, hide]);

  useEffect(
    () => () => {
      clearTimeout(showTimer.current);
      clearTimeout(hideTimer.current);
    },
    [],
  );

  const own = children.props;
  // The text is the name already for icon-only buttons; only describe when it adds something.
  const name = own["aria-label"] ?? (own.iconOnly ? own.label : undefined);
  const describedBy = name !== text && name !== given ? [own["aria-describedby"], tipId].filter(Boolean).join(" ") : own["aria-describedby"];
  const control = cloneElement(children, {
    ref: mergeRefs(own.ref, target),
    "aria-describedby": describedBy,
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      own.onPointerEnter?.(event);
      clearTimeout(hideTimer.current);
      showTimer.current = setTimeout(show, delayMs);
    },
    onPointerLeave: (event: PointerEvent<HTMLElement>) => {
      own.onPointerLeave?.(event);
      later();
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      own.onFocus?.(event);
      if (event.target === event.currentTarget && event.currentTarget.matches(":focus-visible")) show();
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      own.onBlur?.(event);
      if (event.target === event.currentTarget) hide();
    },
    onClick: (event: MouseEvent<HTMLElement>) => {
      own.onClick?.(event);
      hide();
    },
  });

  return (
    <>
      {control}
      {host &&
        createPortal(
          <div
            ref={tip}
            className="tooltip"
            role="tooltip"
            id={tipId}
            popover="manual"
            onPointerEnter={() => clearTimeout(hideTimer.current)}
            onPointerLeave={later}
          >
            {text}
          </div>,
          host,
        )}
    </>
  );
}

function place(target: HTMLElement | null, tip: HTMLElement, placement: TooltipPlacement): void {
  if (!target) return;
  const t = target.getBoundingClientRect();
  const w = tip.offsetWidth;
  const ht = tip.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  let left: number;
  let top: number;
  if (placement === "right") {
    left = t.right + GAP;
    top = t.top + t.height / 2 - ht / 2;
    if (left + w > vw - MARGIN) left = t.left - GAP - w;
  } else {
    left = t.left + t.width / 2 - w / 2;
    top = placement === "top" ? t.top - GAP - ht : t.bottom + GAP;
    if (top + ht > vh - MARGIN) top = t.top - GAP - ht;
    if (top < MARGIN) top = t.bottom + GAP;
  }
  left = Math.min(Math.max(MARGIN, left), vw - w - MARGIN);
  top = Math.min(Math.max(MARGIN, top), vh - ht - MARGIN);
  tip.style.setProperty("left", `${Math.round(left)}px`);
  tip.style.setProperty("top", `${Math.round(top)}px`);
}
