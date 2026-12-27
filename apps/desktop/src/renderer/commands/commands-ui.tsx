/**
 * Small pieces the Commands screens share: the mock-up icons the design system does not have yet,
 * the "not built yet" marking, an error line under a field, and a drop-down menu.
 */
import { cloneElement, type KeyboardEvent, type MouseEvent, type ReactElement } from "react";
import { Tooltip } from "@showsteward/ui";
import { LATER } from "./commands-format.js";

// ---------- icons from the mock-ups (docs/v2/mockups/assets/ds.js) not yet in @showsteward/ui ----------

const EXTRA_ICONS = {
  chat: "M4 5h16v11H9l-5 4z",
  sort: "M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5",
  volume: "M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12",
  play: "M7 5v14l12-7z",
  filter: "M3 5h18l-7 8.5V20l-4-2v-4.5z",
} as const;
export type ExtraIconName = keyof typeof EXTRA_ICONS;

/** Same markup and classes as the design system's Icon: decorative, sized by `size`. */
export function ExtraIcon({ name, size = "md" }: { name: ExtraIconName; size?: "sm" | "md" | "lg" }): ReactElement {
  return (
    <svg viewBox="0 0 24 24" className={size === "md" ? "i" : `i ${size}`} aria-hidden="true" focusable="false">
      <path d={EXTRA_ICONS[name]} />
    </svg>
  );
}

// ---------- not built yet ----------

interface LaterTarget {
  "aria-label"?: string;
  className?: string;
  href?: string;
  "aria-disabled"?: boolean | "true" | "false";
  onClickCapture?: (event: MouseEvent<HTMLElement>) => void;
  onKeyDownCapture?: (event: KeyboardEvent<HTMLElement>) => void;
}

/**
 * Marks a control from the mock-up whose feature is not built yet: it stays visible and
 * focusable, does nothing, and says why on hover and focus (as the rail's later items do).
 */
export function Later({
  what,
  reason,
  asWritten,
  children,
}: {
  what: string;
  reason?: string;
  /** The words hold a name: left as written. */
  asWritten?: boolean;
  children: ReactElement<LaterTarget>;
}): ReactElement {
  const stop = (event: { preventDefault(): void; stopPropagation(): void }): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  const control = cloneElement(children, {
    "aria-disabled": "true",
    className: [children.props.className, "is-later"].filter(Boolean).join(" "),
    href: undefined,
    onClickCapture: stop,
    // A checkbox or switch would toggle on Space.
    onKeyDownCapture: children.type === "input" ? (event: KeyboardEvent<HTMLElement>) => event.key === " " && stop(event) : undefined,
  });
  return (
    <Tooltip text={reason ?? `${what} ${LATER}.`} asWritten={asWritten}>
      {control}
    </Tooltip>
  );
}

/** The "not built yet" marking for one option of a Segmented group. */
export const laterOption = (what: string): { unavailable: true; className: string; tooltip: string } => ({
  unavailable: true,
  className: "is-later",
  tooltip: `${what} ${LATER}.`,
});

// ---------- an error line that comes and goes ----------

/** The props a control gets while `error` shows in the line with id `errorId` (after `base`, its own description). */
export function invalidProps(errorId: string, error: string | null | undefined, base?: string): { "aria-invalid"?: "true"; "aria-describedby"?: string } {
  return {
    "aria-invalid": error ? "true" : undefined,
    "aria-describedby": [error && errorId, base].filter(Boolean).join(" ") || undefined,
  };
}

export function ErrorLine({ id, text }: { id: string; text: string | null | undefined }): ReactElement | null {
  return text ? (
    <span className="error" id={id}>
      {text}
    </span>
  ) : null;
}

// ---------- drop-down menu ----------

// The one shared menu lives in the design system now (decision 62, UX-004); these names stay for the pages that import them from here.
export { MenuButton, type MenuFilter, type MenuItem } from "@showsteward/ui";
