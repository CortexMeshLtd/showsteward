import type { HTMLAttributes, KeyboardEvent, MouseEvent, ReactElement, ReactNode, Ref } from "react";
import { Icon, type IconName } from "../icons/icons.js";
import { spell } from "../spelling.js";
import { nextIndex } from "./roving.js";
import { Chip, type Tone } from "./status.js";
import { Tooltip } from "./tooltip.js";

export interface NavItemOptions {
  label: string;
  icon: IconName;
  /** A route (#status). Items without one are buttons. */
  href?: string;
  current?: boolean;
  /** For screens that do not exist yet: still focusable, says why in the tooltip. */
  disabledReason?: string;
  onSelect?: () => void;
  /** Forced look for the gallery ("hover"). */
  "data-preview"?: string;
}

interface NavBaseProps extends Omit<HTMLAttributes<HTMLElement>, "className"> {
  className: string;
  options: NavItemOptions;
  children: ReactNode;
  ref?: Ref<HTMLElement>;
}

function NavBase({ className, options, children, onClick, ref, ...rest }: NavBaseProps): ReactElement {
  const disabled = options.disabledReason !== undefined;
  const common = {
    ...rest,
    className,
    "aria-current": options.current ? ("page" as const) : undefined,
    "aria-disabled": disabled ? ("true" as const) : undefined,
    "data-preview": options["data-preview"],
    onClick: (event: MouseEvent<HTMLElement>): void => {
      onClick?.(event);
      if (disabled) {
        event.preventDefault();
        return;
      }
      options.onSelect?.();
    },
  };
  return options.href && !disabled ? (
    <a href={options.href} ref={ref as Ref<HTMLAnchorElement>} {...common}>
      {children}
    </a>
  ) : (
    <button type="button" ref={ref as Ref<HTMLButtonElement>} {...common}>
      {children}
    </button>
  );
}

/** A rail item: icon only, its label as the accessible name and tooltip. */
export function RailItem(options: NavItemOptions & { pip?: boolean }): ReactElement {
  return (
    <Tooltip text={spell(options.disabledReason ? `${options.label}: ${options.disabledReason}` : options.label)} placement="right">
      <NavBase className="rail-item" options={options} aria-label={spell(options.label)}>
        <Icon name={options.icon} />
        {options.pip && <span className="pip" aria-hidden="true" />}
      </NavBase>
    </Tooltip>
  );
}

/** A sidebar item: icon, label, and an optional count or status chip. */
export function NavItem(options: NavItemOptions & { chip?: { text: string; tone?: Tone }; external?: boolean | string }): ReactElement {
  const item = (
    <NavBase className="nav-item" options={options}>
      <Icon name={options.icon} />
      <span className="grow truncate">{spell(options.label)}</span>
      {options.chip && <Chip tone={options.chip.tone}>{options.chip.text}</Chip>}
      {options.external && (
        <Icon name="external" size="sm" className="ext" label={typeof options.external === "string" ? options.external : "opens another window"} />
      )}
    </NavBase>
  );
  return options.disabledReason ? (
    <Tooltip text={spell(options.disabledReason)} placement="right">
      {item}
    </Tooltip>
  ) : (
    item
  );
}

/**
 * Arrow keys in a rail or sidebar (put it on the <nav>'s onKeyDown): Up and Down move between its
 * items, Home and End jump to the ends. Every item stays in the Tab order too, and items for
 * screens that do not exist yet are stopped at, so they can be found by keyboard.
 */
export function navKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(".rail-item, .nav-item")];
  const at = items.findIndex((el) => el === document.activeElement);
  if (at < 0) return;
  const index = nextIndex(
    at,
    event.key,
    items.map(() => true),
    "vertical",
  );
  if (index === null) return;
  event.preventDefault();
  items[index]?.focus();
}
