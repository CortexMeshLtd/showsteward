/**
 * The panel an icon in the main window's bar opens beside itself (decision 95, D-62). There is one, for every icon:
 *
 *   <RailPanels>                                         round the bar: one panel at a time
 *     const panel = useRailPanel("music");
 *     <RailItem label="Music" icon="music" panel={panel} />
 *     <RailPanel panel={panel} title="Music" icon="music" width={364} footer={…}>…</RailPanel>
 *
 * It stands to the right of the bar with its top level with its icon, moved up when there is no room below, and its
 * middle scrolls when the window is short (place.ts). Its icon, Close, Escape or a press outside closes it, and the
 * focus goes back to the icon, unless the press put it somewhere. Dialogs and toasts over it are not outside it.
 * The arrow keys are left to the sliders and lists inside.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { Icon, type IconName } from "../icons/icons.js";
import { ownWords } from "../spelling.js";
import { barOf, useTopLayer } from "./menu.js";
import { placeBeside, type BesidePlace } from "./place.js";
import { isOver, useKeepsFocus, usePopoverClose, type PopoverClose } from "./popover-close.js";

interface OpenPanel {
  open: string | null;
  setOpen: (change: (now: string | null) => string | null) => void;
}

const OpenPanelContext = createContext<OpenPanel | null>(null);

/** Round the bar's icons: opening one's panel closes any other. */
export function RailPanels({ children }: { children: ReactNode }): ReactElement {
  const [open, setOpen] = useState<string | null>(null);
  const value = useMemo(() => ({ open, setOpen }), [open]);
  return <OpenPanelContext.Provider value={value}>{children}</OpenPanelContext.Provider>;
}

/** One icon's panel: give it to its RailItem and its RailPanel. */
export interface RailPanelControl {
  open: boolean;
  toggle: () => void;
  /** "done" gives the focus back to the icon; "moved" when what was pressed takes it. */
  close: (why: PopoverClose) => void;
  button: RefObject<HTMLButtonElement | null>;
  panel: RefObject<HTMLDivElement | null>;
}

export function useRailPanel(id: string): RailPanelControl {
  const panels = useContext(OpenPanelContext);
  if (!panels) throw new Error("useRailPanel() needs <RailPanels> above it");
  const { setOpen } = panels;
  const open = panels.open === id;
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const shut = useCallback(() => setOpen((now) => (now === id ? null : now)), [id, setOpen]);
  const close = usePopoverClose({ open, inside: panel, opener: () => button.current, onClose: shut });
  // Its icon has left the bar: so has the panel.
  useEffect(() => shut, [shut]);
  // A press outside that puts the focus nowhere gives it back to the icon, so the keyboard carries on from there.
  useEffect(() => {
    if (!open) return;
    const pressed = (event: PointerEvent): void => {
      const to = event.target as Node;
      if (panel.current?.contains(to) || button.current?.contains(to) || isOver(to, panel.current)) return;
      const settled = (): void => {
        const at = document.activeElement;
        if (at === null || at === document.body) button.current?.focus({ preventScroll: true });
      };
      document.addEventListener("mouseup", settled, { capture: true, once: true });
    };
    const moved = (event: FocusEvent): void => {
      const to = event.target as Node;
      if (!panel.current?.contains(to) && !button.current?.contains(to) && !isOver(to, panel.current)) close("away");
    };
    document.addEventListener("pointerdown", pressed, true);
    document.addEventListener("focusin", moved);
    return () => {
      document.removeEventListener("pointerdown", pressed, true);
      document.removeEventListener("focusin", moved);
    };
  }, [open, close]);
  const toggle = (): void => (open ? close("escape") : setOpen(() => id));
  return { open, toggle, close, button, panel };
}

export interface RailPanelProps {
  panel: RailPanelControl;
  title: string;
  /** The title is somebody's own words or from the Core: left as written (spelling.ts). */
  asWritten?: boolean;
  icon: IconName;
  /** In pixels, 380 at most; narrower when the window is. */
  width?: number;
  /** Kept this tall whatever is in it, for one whose lists change as it is used. Shorter when the window is. */
  height?: number;
  /** Buttons before Close. */
  actions?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}

export const RAIL_PANEL_WIDEST = 380;

/** The panel itself. Nothing while it is closed, so what is in it only asks for anything while it is open. */
export function RailPanel(props: RailPanelProps): ReactElement | null {
  return props.panel.open ? <OpenRailPanel {...props} /> : null;
}

function OpenRailPanel({ panel, title, asWritten, icon, width = 340, height, actions, footer, className, children }: RailPanelProps): ReactElement {
  const titleId = `rail-panel-${useId()}`;
  const middle = useRef<HTMLDivElement>(null);
  useTopLayer(true, panel.button, panel.panel, (el, at) => {
    const bar = barOf(panel.button.current, at);
    const view = { width: window.innerWidth, height: window.innerHeight };
    const place = (tall: number): BesidePlace => placeBeside(at, bar, { width: Math.min(width, RAIL_PANEL_WIDEST), height: tall }, view);
    // Its width first: how tall it is follows from it. Then all it holds, the part scrolled out of sight included.
    const { left, width: wide } = place(0);
    Object.assign(el.style, { position: "fixed", inset: "auto", margin: "0", left: `${left}px`, width: `${wide}px` });
    const hidden = middle.current ? middle.current.scrollHeight - middle.current.clientHeight : 0;
    const to = place(height ?? el.offsetHeight + hidden);
    Object.assign(el.style, { top: `${to.top}px`, maxHeight: `${to.maxHeight}px`, height: height === undefined ? "" : `${Math.min(height, to.maxHeight)}px` });
  });
  const heard = useKeepsFocus(true, panel.panel);
  useLayoutEffect(() => {
    panel.panel.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it opens
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // Something in it had a use for the key. And React sends it a dialog's keys too, when the dialog was opened from in here.
    if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopPropagation();
    panel.close("escape");
  };
  return (
    <div
      ref={panel.panel}
      popover="manual"
      className={className ? `rail-panel ${className}` : "rail-panel"}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onFocus={heard}
    >
      <header className="rail-panel-head">
        <Icon name={icon} />
        <h2 id={titleId}>{ownWords(title, asWritten)}</h2>
        {actions}
        <button type="button" className="btn ghost icon sm" aria-label="Close" onClick={() => panel.close("escape")}>
          <Icon name="x" size="sm" />
        </button>
      </header>
      <div ref={middle} className="rail-panel-body">
        {children}
      </div>
      {footer && <footer className="rail-panel-foot">{footer}</footer>}
    </div>
  );
}
