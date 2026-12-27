/**
 * Small pieces the editor's screens share: a link to another editor screen (dimmed with "comes in a
 * later version" until that screen is registered, editor-registry.ts), and the mock-ups' `.menu.pop`
 * with a hint on the right of each item (S-A07's "Add a layer" and layer menus).
 */
import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { Icon, useFloating, type IconName } from "@showsteward/ui";
import { Later } from "../../commands/commands-ui.js";
import { editorScreen, registryVersion, SCREEN_WORDS, subscribeRegistry, type EditorScreenId } from "./editor-registry.js";
import type { EditorApi } from "./use-editor.js";

/** Re-renders when a screen, section or decoration is registered. */
export const useRegistry = (): number => useSyncExternalStore(subscribeRegistry, registryVersion);

/**
 * A control that opens another editor screen (S-A05's "More", "Full preview", "Export"...). The
 * child is the mock-up's own control; until the screen is registered it is dimmed and says why.
 */
export function ScreenLink({
  editor,
  screen,
  children,
}: {
  editor: EditorApi;
  screen: EditorScreenId;
  children: ReactElement<{ onClick?: () => void; className?: string }>;
}): ReactElement {
  useRegistry();
  if (!editorScreen(screen)) return <Later what={SCREEN_WORDS[screen]}>{children}</Later>;
  return cloneElement(children, { onClick: () => editor.openScreen(screen) });
}

/** What a later item says at its right, in the words the Studio's other menus use (alerts-list.tsx, commands-list.tsx). */
const LATER_HINT = "later version";

export interface EditorMenuItem {
  label: string;
  icon?: IconName;
  /** On the right: a shortcut ("F2") or a few words ("words and names"). */
  hint?: string;
  danger?: boolean;
  /** A line above this item. */
  divider?: boolean;
  /** Cannot be chosen now: why (spoken, and shown as the hint). */
  disabled?: string;
  /** Comes in a later version: what (S-A07's Image, Video, Sound until the asset browser is there). */
  later?: string;
  onSelect?: () => void;
}

export interface EditorMenuProps {
  /** The menu's name for screen readers. */
  label: string;
  heading?: string;
  items: readonly EditorMenuItem[];
  onClose: (focusTrigger: boolean) => void;
  className?: string;
  /** Extra things at the end (S-A07's "Browse assets" link). */
  footer?: ReactNode;
  /** The button it opens from: it is placed under it (UX-004), above it when there is no room below. */
  opener: () => HTMLElement | null | undefined;
  /** Which edge lines up with the button's. */
  align?: "left" | "right";
}

/**
 * The mock-ups' `.menu.pop`, open: arrow keys move, Enter chooses, Escape and Tab close. Placed by the
 * shared useFloating (UX-004): in the window's top layer, so no panel cuts it off, and inside the window.
 */
export function EditorMenu({ label, heading, items, onClose, className, footer, opener, align = "right" }: EditorMenuProps): ReactElement {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const entries = useRef<(HTMLButtonElement | null)[]>([]);

  useLayoutEffect(() => {
    anchor.current = opener() ?? null;
  });
  useFloating(true, anchor, box, align);
  useLayoutEffect(() => {
    entries.current.find((b) => b && b.getAttribute("aria-disabled") !== "true")?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const outside = (event: Event): void => {
      if (!box.current?.contains(event.target as Node)) onClose(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const buttons = [...(box.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      buttons[(at + step + buttons.length) % buttons.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      buttons[event.key === "Home" ? 0 : buttons.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    } else if (event.key === "Tab") onClose(false);
  };

  return (
    <div
      ref={box}
      popover="manual"
      className={["menu pop ed-menu", className].filter(Boolean).join(" ")}
      id={`ed-menu-${id}`}
      role="menu"
      aria-label={label}
      onKeyDown={onKeyDown}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {heading && (
        <h4 role="presentation" aria-hidden="true">
          {heading}
        </h4>
      )}
      {items.map((item, i) => {
        const off = item.disabled ?? item.later;
        const button = (
          <button
            key={i}
            ref={(el) => {
              entries.current[i] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={[item.danger && "danger", item.later && "is-later"].filter(Boolean).join(" ") || undefined}
            aria-disabled={off ? "true" : undefined}
            title={item.later ? `${item.later} comes in a later version.` : item.disabled}
            onClick={() => {
              if (off) return;
              onClose(true);
              item.onSelect?.();
            }}
          >
            {item.icon && <Icon name={item.icon} />}
            {item.label}
            {/* AUD-4: a later item says so where it can be seen, as the shared menu's do, not only on hover. */}
            {item.later ? <span className="hint">{LATER_HINT}</span> : item.hint && <span className="hint">{item.hint}</span>}
          </button>
        );
        return item.divider ? [<hr key={`hr${i}`} role="separator" />, button] : button;
      })}
      {footer}
    </div>
  );
}
