/**
 * The one drop-down menu and the one pop-over panel (decision 62, UX-004; lesson 33). Use these;
 * do not write another.
 *
 *   <MenuButton trigger={<button className="btn ghost sm">More</button>} label="More" items={() => [...]} />
 *       A button that opens a list of actions or choices (role menu). Arrows, Home and End move,
 *       Enter or Space chooses, Right opens an item's second list and Left comes back, Esc and Tab
 *       close. Focus starts on the current choice (or the first item) and goes back to the button
 *       as popover-close.ts says.
 *
 *   <Popover id trigger triggerClass triggerLabel label className>{(close) => panel}</Popover>
 *       A button that opens a panel of its own controls (role dialog, not modal): Esc closes it, Up
 *       and Down move between its controls, Tab past the end closes it.
 *
 * Both open in the browser's top layer (the popover attribute), so no scrolling box, panel or strip
 * can cut them off (OVL-03), and are placed by place.ts: inside the window, above the button when
 * there is no room below, and scrolling inside themselves when the window is short. They stay where
 * they are in the page, so a page's CSS and a test's `row.getByRole("menuitem")` still reach them.
 *
 * The panel an icon in the main window's bar opens beside itself is rail-panel.tsx's.
 */
import {
  cloneElement,
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { Icon, type IconName } from "../icons/icons.js";
import { placeBeside, placeFloating, type AnchorBox } from "./place.js";
import { isOver, useKeepsFocus, usePopoverClose } from "./popover-close.js";
import { mergeRefs } from "./tooltip.js";

// ---------- placing ----------

export type FloatingAlign = "left" | "right" | "beside";

/** The bar `el` is in: its right edge and its top. */
export function barOf(el: Element | null, at: AnchorBox): { right: number; top: number } {
  const bar = el?.closest(".rail")?.getBoundingClientRect();
  return { right: bar?.right ?? at.right, top: bar?.top ?? 0 };
}

/** What a menu or panel opens from: an element, or anything with a box (the clicked point on a chat line). */
export type FloatingAnchor = RefObject<{ getBoundingClientRect(): AnchorBox } | null>;

/**
 * Keeps `floating` in the top layer and inside the window, next to `anchor`, while `open`: under or over it, or in
 * place of it where there is no room (place.ts). "beside": to the right of the bar the button is in, for the main
 * window's (D-62).
 */
export function useFloating(open: boolean, anchor: FloatingAnchor, floating: RefObject<HTMLElement | null>, align: FloatingAlign = "right"): void {
  /** Where one beside the bar opened: choosing in it can move its own button down the bar, and it stays under the pointer. */
  const stays = useRef<{ top: number; tall: number } | null>(null);
  if (!open) stays.current = null;
  useTopLayer(open, anchor, floating, (el, at) => {
    // Its natural size, without losing how far it has been scrolled; a narrower max-width from its own class
    // (a page sets one, as Add to playlist does) is kept.
    el.style.maxWidth = "";
    const own = parseFloat(getComputedStyle(el).maxWidth);
    const height = el.scrollHeight + (el.offsetHeight - el.clientHeight);
    const size = { width: el.offsetWidth, height };
    const view = { width: window.innerWidth, height: window.innerHeight };
    if (align === "beside") {
      const to = placeBeside(at, barOf(anchor.current instanceof Element ? anchor.current : null, at), size, view);
      if (stays.current?.tall !== view.height) stays.current = { top: to.top, tall: view.height };
      const box = { left: `${to.left}px`, top: `${stays.current.top}px`, maxHeight: `${to.maxHeight}px`, overflowY: "auto", overflowX: "hidden" };
      Object.assign(el.style, { position: "fixed", inset: "auto", margin: "0", ...box });
      return;
    }
    const to = placeFloating(at, size, view, { align });
    Object.assign(el.style, {
      position: "fixed",
      inset: "auto",
      margin: "0",
      left: `${to.left}px`,
      top: `${to.top}px`,
      maxHeight: `${to.maxHeight}px`,
      maxWidth: `${Number.isFinite(own) ? Math.min(own, to.maxWidth) : to.maxWidth}px`,
      overflowY: "auto",
      overflowX: "hidden",
    });
    el.dataset.above = to.above ? "true" : "false";
  });
}

/**
 * Keeps `floating` in the top layer while `open`, and has it placed by `put`: again after every render (the button's
 * row can move in its list), when it or the window changes size, and when anything but the menu itself scrolls.
 */
export function useTopLayer(
  open: boolean,
  anchor: FloatingAnchor,
  floating: RefObject<HTMLElement | null>,
  put: (el: HTMLElement, at: AnchorBox) => void,
): void {
  const place = useRef<() => void>(() => undefined);
  place.current = (): void => {
    const el = floating.current;
    const at = anchor.current?.getBoundingClientRect();
    if (!el || !at) return;
    if (!el.matches(":popover-open")) {
      try {
        el.showPopover();
      } catch {
        // Not in the page yet, or no popover support (then it is placed as fixed, which most boxes don't cut off).
      }
    }
    put(el, at);
  };
  // After every render: its items, and the button's place, can change.
  useLayoutEffect(() => {
    if (open) place.current();
  });
  useEffect(() => {
    if (!open) return;
    const again = (): void => place.current();
    const scrolled = (event: Event): void => {
      if (!(event.target instanceof Node && floating.current?.contains(event.target))) place.current();
    };
    // Placed again when what it holds grows or shrinks (a question that loads after it opens), in the next frame
    // so placing it never resizes it inside the same observation.
    let frame = 0;
    const grew = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(again);
    });
    const el = floating.current;
    if (el) {
      grew.observe(el);
      for (const child of Array.from(el.children)) grew.observe(child);
    }
    window.addEventListener("resize", again);
    document.addEventListener("scroll", scrolled, true);
    return () => {
      cancelAnimationFrame(frame);
      grew.disconnect();
      window.removeEventListener("resize", again);
      document.removeEventListener("scroll", scrolled, true);
    };
  }, [open, floating]);
}

// ---------- menu ----------

export interface MenuItem {
  label: string;
  /** What it is known by in a list that can change while it is open, so the focus stays on it (lessons 46, 104). Else its place. */
  id?: string;
  /** For a choice menu: whether this is the current choice. With `toggle`: whether it is on. */
  checked?: boolean;
  /** An on/off item (role menuitemcheckbox), not one of a set of choices: "Show on stream" in a counter's menu. */
  toggle?: boolean;
  danger?: boolean;
  /** Not built yet: shown, cannot be chosen; the reason is spoken and shown. */
  later?: string;
  /** A line above this item (mock-up `<hr>`), between groups. */
  divider?: boolean;
  /** An icon where a choice's tick would be. */
  icon?: IconName;
  /** A coloured dot before the label (a CSS colour): a viewer role's colour (decision record 63). */
  dot?: string;
  /** A short note at the right of a choosable item, e.g. "about 1 min" (mock-up `.menu .hint`). */
  hint?: string;
  /** The note is a warning ("Can't be taken back"). */
  hintWarn?: boolean;
  /** A line of explanation under the item (mock-up `.menu .desc`). */
  description?: string;
  /** A second line in the item itself, under its label in bold: what a window has in it (D-60, mock-up `.menu .two`). Empty: an item as tall as those, with one line. */
  second?: string;
  /** The whole label on hover, where a long one is cut short (a playlist's or a layout's name). */
  title?: string;
  /** A small heading above this item, which starts a group of them ("Recently used"). */
  group?: string;
  onSelect?: () => void;
  /** Choosing it leaves the menu open (a list of ticks given or taken one at a time: S-13 "+ Role", D-09 "Add a role"). */
  stayOpen?: boolean;
  /** Opens a second list in the menu's place ("Add to playlist"), made again with what is typed in its filter box; Left goes back. */
  submenu?: (query: string) => MenuItem[];
  /** A box in the second list that narrows it as you type. */
  submenuFilter?: MenuFilter;
}

/** A box in a menu that narrows its list as you type (Add to playlist with many playlists). */
export interface MenuFilter {
  /** Its spoken name: "Find a playlist". */
  label: string;
  placeholder: string;
  /** It goes after this many items: 1 keeps "New playlist…" above it. */
  after: number;
  /** Said when nothing matches what is typed. */
  none: string;
}

interface TriggerProps {
  ref?: Ref<HTMLButtonElement>;
  "aria-haspopup"?: "menu";
  "aria-expanded"?: boolean;
  "aria-controls"?: string;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

export interface MenuButtonProps {
  trigger: ReactElement<TriggerProps>;
  /** The list, made again with what is typed in the filter box when there is one. */
  items: (query: string) => MenuItem[];
  /** A box in the list that narrows it as you type. */
  filter?: MenuFilter;
  /** The menu's spoken name. */
  label: string;
  /** Which edge lines up with the button's, or beside the bar the button is in. */
  align?: FloatingAlign;
  /** A small heading at the top of the menu (mock-up `.menu h4`). */
  heading?: string;
  /** A line at the bottom that says something and does nothing. */
  footer?: string;
  /** Extra classes on the menu (a page's own width: "ol-add-menu"). */
  className?: string;
  /** Kept for older callers: every menu is placed against the window now. */
  floating?: boolean;
}

/** A button that opens a menu (mock-up `.menu.pop`). */
export function MenuButton({ trigger, items, label, align = "right", heading, footer, className, filter }: MenuButtonProps): ReactElement {
  const [open, setOpen] = useState(false);
  // The item whose second list shows in the menu's place, or null.
  const [inside, setInside] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const entries = useRef<(HTMLButtonElement | null)[]>([]);
  const filterBox = useRef<HTMLInputElement>(null);
  // What is typed in the filter box of the list on show.
  const [query, setQuery] = useState("");
  const menuId = `cmd-menu-${useId()}`;
  const top = open ? items(inside === null ? query : "") : [];
  const parent = inside === null ? null : (top[inside] ?? null);
  const list = parent?.submenu ? parent.submenu(query) : top;
  const title = parent?.submenu ? parent.label : heading;
  const choice = list.some((i) => i.checked !== undefined && !i.toggle);
  const box = parent ? parent.submenuFilter : filter;
  const boxAt = box ? Math.min(box.after, list.length) : -1;

  const close = usePopoverClose({ open, inside: wrap, opener: () => button.current, onClose: () => setOpen(false) });
  useFloating(open, button, menu, align);

  // An item can go while it has the focus (a program that closed): the one in its place takes it, or Esc would reach nothing (lesson 168).
  const focused = useRef<HTMLElement | null>(null);
  const focusedAt = useRef(0);
  useLayoutEffect(() => {
    if (!open) focused.current = null;
    else if (focused.current && !focused.current.isConnected) entries.current[Math.min(focusedAt.current, list.length - 1)]?.focus({ preventScroll: true });
    else
      focusedAt.current = Math.max(
        0,
        entries.current.findIndex((entry) => entry !== null && entry === focused.current),
      );
  });

  // Back from a second list: on the item it belongs to.
  const back = useRef<number | null>(null);
  useLayoutEffect(() => {
    setQuery("");
    if (!open) {
      setInside(null);
      return;
    }
    if (inside === null && back.current !== null) {
      entries.current[back.current]?.focus();
      back.current = null;
      return;
    }
    const at = list.findIndex((i) => i.checked && !i.toggle);
    const first = at >= 0 ? at : list.findIndex((i) => !i.later);
    entries.current[first >= 0 ? first : 0]?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens, or its list changes: the keys move the focus after that
  }, [open, inside]);

  const filterField = (f: MenuFilter): ReactElement => (
    <div key="filter" className="cmd-menu-filter" role="none">
      <input
        ref={filterBox}
        type="search"
        className="input"
        aria-label={f.label}
        placeholder={f.placeholder}
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
    </div>
  );

  const control = cloneElement(trigger, {
    ref: mergeRefs(trigger.props.ref, button),
    "aria-haspopup": "menu",
    "aria-expanded": open,
    "aria-controls": menuId,
    onClick: () => (open ? close("escape") : setOpen(true)),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !open) {
        event.preventDefault();
        setOpen(true);
      }
    },
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const buttons = entries.current.slice(0, list.length);
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    // The filter box is a stop of its own between the items; keys that edit what is typed stay its own.
    const typing = filterBox.current !== null && event.target === filterBox.current;
    const stops: (HTMLElement | null)[] = [...buttons];
    if (box && filterBox.current) stops.splice(boxAt, 0, filterBox.current);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const from = stops.indexOf(document.activeElement as HTMLElement);
      stops[(from + step + stops.length) % stops.length]?.focus();
    } else if (typing && event.key === "Enter") {
      // The first that matches, as the list shows it.
      event.preventDefault();
      buttons
        .slice(boxAt)
        .find((b, i) => b && !list[boxAt + i]?.later)
        ?.click();
    } else if (typing && (event.key === "Home" || event.key === "End" || event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      return;
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      buttons[event.key === "Home" ? 0 : buttons.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close("escape");
    } else if (event.key === "Tab") {
      close("away");
    } else if (event.key === "ArrowLeft" && parent) {
      event.preventDefault();
      back.current = inside;
      setInside(null);
    } else if (event.key === "ArrowRight" && at >= 0 && list[at]?.submenu) {
      event.preventDefault();
      setInside(at);
    }
  };

  return (
    <div ref={wrap} className="cmd-menu-wrap">
      {control}
      {open && (
        <div
          ref={menu}
          popover="manual"
          className={["menu pop cmd-menu", align, className].filter(Boolean).join(" ")}
          id={menuId}
          role="menu"
          aria-label={parent?.submenu ? parent.label : label}
          onKeyDown={onKeyDown}
          onFocus={(event) => {
            focused.current = event.target;
            focusedAt.current = Math.max(
              0,
              entries.current.findIndex((entry) => entry === focused.current),
            );
          }}
        >
          {title && (
            <h4 role="presentation" aria-hidden="true" className="truncate">
              {title}
            </h4>
          )}
          {list.map((item, i) => (
            <Fragment key={item.id ?? i}>
              {i === boxAt && box ? filterField(box) : null}
              {item.divider ? <hr role="separator" /> : null}
              {item.group ? (
                <h4 role="presentation" aria-hidden="true" className="cmd-menu-group truncate">
                  {item.group}
                </h4>
              ) : null}
              <button
                ref={(el) => {
                  entries.current[i] = el;
                }}
                className={["cmd-menu-item", item.danger && "danger", item.second !== undefined && "two"].filter(Boolean).join(" ")}
                type="button"
                role={item.toggle ? "menuitemcheckbox" : choice && item.checked !== undefined ? "menuitemradio" : "menuitem"}
                aria-checked={item.toggle || (choice && item.checked !== undefined) ? (item.checked ? "true" : "false") : undefined}
                aria-disabled={item.later ? "true" : undefined}
                aria-haspopup={item.submenu ? "menu" : undefined}
                aria-describedby={item.description ? `${menuId}-desc-${i}` : undefined}
                tabIndex={-1}
                title={item.title}
                onClick={() => {
                  if (item.later) return;
                  if (item.submenu) {
                    setInside(i);
                    return;
                  }
                  if (!item.stayOpen) close("done");
                  item.onSelect?.();
                }}
              >
                <span className="cmd-menu-tick" aria-hidden="true">
                  {item.checked ? <Icon name="check" size="sm" /> : item.icon ? <Icon name={item.icon} size="sm" /> : null}
                </span>
                {item.dot && <span className="cmd-menu-dot" style={{ background: item.dot }} aria-hidden="true" />}
                {item.second === undefined ? (
                  <span className="grow truncate">{item.label}</span>
                ) : (
                  <span className="grow cmd-menu-lines">
                    <b>{item.label}</b> {item.second && <small>{item.second}</small>}
                  </span>
                )}
                {item.submenu ? (
                  <span className="hint">
                    <Icon name="right" size="sm" />
                  </span>
                ) : item.later ? (
                  <span className="hint">{item.later}</span>
                ) : item.hint ? (
                  <span className={item.hintWarn ? "hint warn" : "hint"}>{item.hint}</span>
                ) : null}
              </button>
              {item.description ? (
                <div className="desc" id={`${menuId}-desc-${i}`}>
                  {item.description}
                </div>
              ) : null}
            </Fragment>
          ))}
          {box && boxAt === list.length && filterField(box)}
          {box && query.trim() && list.length <= boxAt && <div className="cmd-menu-foot small muted">{box.none}</div>}
          {footer && !parent && (
            <>
              <hr role="separator" />
              <div className="cmd-menu-foot small muted">{footer}</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- pop-over panel ----------

export interface PopoverProps {
  /** The button's id (tips can point at it). */
  id: string;
  /** The button's own content. */
  trigger: ReactNode;
  triggerClass: string;
  /** Spoken name of the button. */
  triggerLabel: string;
  /** Spoken name of the panel. */
  label: string;
  className: string;
  /** Which edge lines up with the button's. */
  align?: "left" | "right";
  children: (close: () => void) => ReactNode;
}

/**
 * A button that opens a panel of controls (mock-up `.menu.pop`): D-04's connections, D-21's test
 * menu, the ads and chat modes pop-overs. Not modal: a click outside, Esc or Tab past the end closes
 * it. When the control that has the focus goes away (a Fix that worked), the panel keeps the focus,
 * so Esc still closes it (lesson 168).
 */
export function Popover({ id, trigger, triggerClass, triggerLabel, label, className, align = "right", children }: PopoverProps): ReactElement {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = `pop-${useId()}`;

  const close = usePopoverClose({ open, inside: wrap, opener: () => button.current, onClose: () => setOpen(false) });
  useFloating(open, button, panel, align);

  useLayoutEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>("button, a, input, [tabindex='0']")?.focus({ preventScroll: true });
  }, [open]);

  const heard = useKeepsFocus(open, panel);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // A dialog opened from in here is elsewhere in the page, but React sends its keys here too: they are its own.
    if (!event.currentTarget.contains(event.target as Node)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close("escape");
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const items = [...(panel.current?.querySelectorAll<HTMLElement>("button:not(:disabled), a, input:not(:disabled)") ?? [])];
      const at = items.indexOf(document.activeElement as HTMLElement);
      if (items.length === 0) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    }
  };

  return (
    <div className="pop-wrap" ref={wrap}>
      <button
        ref={button}
        id={id}
        type="button"
        className={triggerClass}
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? close("escape") : setOpen(true))}
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={panel}
          id={panelId}
          popover="manual"
          className={`menu pop shell-pop ${className}`}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          onKeyDown={onKeyDown}
          onFocus={heard}
          onBlur={(event) => {
            // Tab past the end closes it; a click on its own text (no new focus) does not, nor a dialog opened from it.
            const to = event.relatedTarget as Node | null;
            if (event.currentTarget.contains(event.target) && to && !panel.current?.contains(to) && to !== button.current && !isOver(to, panel.current))
              setOpen(false);
          }}
        >
          {children(() => close("done"))}
        </div>
      )}
    </div>
  );
}
