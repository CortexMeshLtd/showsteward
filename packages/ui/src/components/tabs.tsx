/**
 * Tabs (.tabs) and the segmented control (.seg), both single-choice groups with roving focus.
 * Selection follows focus: arrows move and select, as the ARIA practices recommend when
 * showing a panel is instant.
 */
import { useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { spellNode } from "../spelling.js";
import { nextIndex } from "./roving.js";
import { Tooltip } from "./tooltip.js";

interface ChoiceItem {
  disabled?: boolean;
  /** Shown and focusable, but cannot be chosen (aria-disabled); `tooltip` says why. */
  unavailable?: boolean;
}

/**
 * The state of a roving group: which item is selected (controlled through `value`, or kept here
 * from `defaultValue`), and the click and key handlers that move it. `value` -1 means none is
 * shown as chosen; the first item then holds the Tab stop.
 */
function useRovingGroup(items: readonly ChoiceItem[], value: number | undefined, defaultValue: number, onChange?: (index: number) => void) {
  const [own, setOwn] = useState(defaultValue);
  const chosen = value ?? own;
  const current = Math.max(0, chosen);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = items.map((item) => !item.disabled && !item.unavailable);
  const select = (index: number, focus = false): void => {
    if (focus) refs.current[index]?.focus();
    // Against what is chosen, not the Tab stop: with none chosen (-1), the first can still be picked.
    if (index === chosen) return;
    setOwn(index);
    onChange?.(index);
  };
  return {
    chosen,
    current,
    ref: (index: number) => (el: HTMLButtonElement | null) => {
      refs.current[index] = el;
    },
    onClick: (index: number) => () => {
      if (enabled[index]) select(index);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const at = refs.current.findIndex((el) => el !== null && el === document.activeElement);
      if (at < 0) return;
      const index = nextIndex(at, event.key, enabled);
      if (index === null) return;
      event.preventDefault();
      select(index, true);
    },
  };
}

const withTooltip = ({ tooltip, asWritten }: SegmentedOption, el: ReactElement<object>): ReactElement =>
  tooltip ? (
    <Tooltip key={el.key} text={tooltip} asWritten={asWritten}>
      {el}
    </Tooltip>
  ) : (
    el
  );

export interface SegmentedOption extends ChoiceItem {
  label: ReactNode;
  className?: string;
  tooltip?: string;
  /** The tooltip holds somebody's own name: left as written (spelling.ts). A name in the label goes in as an element. */
  asWritten?: boolean;
}

export interface SegmentedProps {
  /** The group's accessible name. */
  label: string;
  options: readonly SegmentedOption[];
  /** The chosen option (controlled); -1 for none. */
  value?: number;
  defaultValue?: number;
  onChange?: (index: number) => void;
  className?: string;
}

/** A `.seg` group, a radio group with roving focus. */
export function Segmented({ label, options, value, defaultValue = 0, onChange, className }: SegmentedProps): ReactElement {
  const group = useRovingGroup(options, value, defaultValue, onChange);
  return (
    <div className={className ? `seg ${className}` : "seg"} aria-label={label} role="radiogroup" onKeyDown={group.onKeyDown}>
      {options.map((option, i) =>
        withTooltip(
          option,
          <button
            key={i}
            ref={group.ref(i)}
            type="button"
            role="radio"
            aria-checked={i === group.chosen ? "true" : "false"}
            aria-disabled={option.unavailable ? "true" : undefined}
            disabled={option.disabled}
            className={[i === group.chosen && "on", option.className].filter(Boolean).join(" ") || undefined}
            tabIndex={i === group.current ? 0 : -1}
            onClick={group.onClick(i)}
          >
            {spellNode(option.label)}
          </button>,
        ),
      )}
    </div>
  );
}

export interface TabItem extends ChoiceItem {
  label: ReactNode;
  panel: ReactNode;
}

export interface TabsProps {
  /** The tab list's accessible name. */
  label: string;
  tabs: readonly TabItem[];
  value?: number;
  defaultValue?: number;
  onChange?: (index: number) => void;
  /** The class of each panel. */
  panelClassName?: string;
}

/** A `.tabs` list and its panels (the other panels are hidden). */
export function Tabs({ label, tabs, value, defaultValue = 0, onChange, panelClassName = "panel-body" }: TabsProps): ReactElement {
  const group = useRovingGroup(tabs, value, defaultValue, onChange);
  const base = useId();
  return (
    <>
      <div className="tabs" aria-label={label} role="tablist" onKeyDown={group.onKeyDown}>
        {tabs.map((tab, i) => (
          <button
            key={i}
            ref={group.ref(i)}
            type="button"
            role="tab"
            id={`${base}-tab-${i}`}
            aria-controls={`${base}-panel-${i}`}
            aria-selected={i === group.current ? "true" : "false"}
            aria-disabled={tab.unavailable ? "true" : undefined}
            disabled={tab.disabled}
            className={i === group.current ? "on" : undefined}
            tabIndex={i === group.current ? 0 : -1}
            onClick={group.onClick(i)}
          >
            {spellNode(tab.label)}
          </button>
        ))}
      </div>
      {tabs.map((tab, i) => (
        <div
          key={i}
          className={panelClassName}
          id={`${base}-panel-${i}`}
          role="tabpanel"
          aria-labelledby={`${base}-tab-${i}`}
          tabIndex={0}
          hidden={i !== group.current}
        >
          {tab.panel}
        </div>
      ))}
    </>
  );
}
