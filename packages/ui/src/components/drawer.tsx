/**
 * A drawer (mock-up `.drawer`): a panel that slides over the right of a screen, for a closer look
 * at one thing (S-A01's preview) without leaving the screen. Not modal: the screen behind stays
 * usable. Focus moves to the drawer's title when it opens and back to whatever opened it when it
 * closes; Escape closes it.
 */
import { useLayoutEffect, useRef, type ReactElement, type ReactNode } from "react";
import { Icon } from "../icons/icons.js";
import { focusReturn } from "./dialog.js";

export interface DrawerProps {
  /** The drawer's title (also its accessible name). */
  title: string;
  /** Shown after the title (a chip saying which group the thing is in). */
  aside?: ReactNode;
  /** Shown before the title (a back button, as in D-09). */
  lead?: ReactNode;
  /** Buttons at the right, before Close (D-11's Refresh). */
  actions?: ReactNode;
  /** Called on the close button and on Escape. Unmount the drawer then. */
  onClose: () => void;
  /** Where focus goes if the opener has gone when the drawer closes. */
  fallbackFocus?: () => HTMLElement | null;
  wide?: boolean;
  id?: string;
  children: ReactNode;
}

export function Drawer({ title, aside, lead, actions, onClose, fallbackFocus, wide, id, children }: DrawerProps): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  const latest = useRef({ onClose, fallbackFocus });
  latest.current = { onClose, fallbackFocus };

  useLayoutEffect(() => {
    const restore = focusReturn(document.activeElement instanceof HTMLElement ? document.activeElement : null, () => latest.current.fallbackFocus?.() ?? null);
    heading.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      // An open menu or dialog takes Escape first.
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      latest.current.onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // After React has taken the drawer out, so focus does not land in it again.
      queueMicrotask(restore);
    };
  }, []);

  const headingId = id ? `${id}-title` : undefined;
  return (
    <aside
      className={wide ? "drawer wide" : "drawer"}
      id={id}
      role="dialog"
      aria-modal="false"
      aria-labelledby={headingId}
      aria-label={headingId ? undefined : title}
    >
      <div className="drawer-head">
        {lead}
        <h3 id={headingId} ref={heading} tabIndex={-1} className="truncate">
          {title}
        </h3>
        {aside}
        <span className="spacer" />
        {actions}
        <button type="button" className="btn ghost icon sm" aria-label="Close" onClick={() => latest.current.onClose()}>
          <Icon name="x" size="sm" />
        </button>
      </div>
      <div className="drawer-body">{children}</div>
    </aside>
  );
}
