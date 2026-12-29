import type { HTMLAttributes, KeyboardEvent, MouseEvent, ReactElement, ReactNode, Ref } from "react";
import { Icon, type IconName } from "../icons/icons.js";
import { ownWords, spell } from "../spelling.js";
import type { RailPanelControl } from "./rail-panel.js";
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
  /** Can't be pressed for now; its label says why (D-69: "Running order. Wakes up when you go live"). */
  asleep?: boolean;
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
  const disabled = options.disabledReason !== undefined || options.asleep === true;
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

export interface RailItemOptions extends NavItemOptions {
  /** A small dot: something needs a look. */
  pip?: boolean;
  /** How many wait there, on the icon's corner; its label says it too. None at 0. */
  count?: number;
  /** Its label holds a name or a title: left as written (spelling.ts). */
  asWritten?: boolean;
  /** It opens a panel beside the bar (rail-panel.tsx). */
  panel?: RailPanelControl;
  /** Drawn in place of the icon (D-63's bars in a ring). */
  children?: ReactNode;
}

/** A rail item: icon only, its label as the accessible name and tooltip. */
export function RailItem(options: RailItemOptions): ReactElement {
  const { panel, count = 0 } = options;
  const label = ownWords(options.label, options.asWritten);
  return (
    <Tooltip text={options.disabledReason ? `${label}: ${spell(options.disabledReason)}` : label} asWritten placement="right">
      <NavBase
        className={options.asleep ? "rail-item asleep" : "rail-item"}
        options={panel ? { ...options, onSelect: panel.toggle } : options}
        aria-label={label}
        ref={panel?.button}
        aria-haspopup={panel ? "dialog" : undefined}
        aria-expanded={panel?.open}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !panel?.open) return;
          event.preventDefault();
          event.stopPropagation();
          panel.close("escape");
        }}
      >
        {options.children ?? <Icon name={options.icon} />}
        {options.pip && <span className="pip" aria-hidden="true" />}
        {count > 0 && (
          <span className="rail-count" aria-hidden="true">
            {count > 99 ? "99+" : count}
          </span>
        )}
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
