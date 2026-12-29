/**
 * One setting row and one switch for every page (decision 62, UX-033). Use these instead of writing
 * `.setting` or `.switch` by hand.
 *
 *   <SettingRow title="Start with Windows" text="Opens quietly in the tray." control={(names) => <Switch {...names} on={x} onChange={setX} />} />
 *       The title and its line on the left (words at most 640 px), the control at the row's end. The
 *       control is given the ids of the title and the line, so a screen reader names and describes it.
 *       `more` holds what the setting opens when it is on; it goes under the row's words.
 *       `toggles` makes the row's words a label, so clicking them works the switch or tick, as a
 *       hand-written <label className="setting"> did. Use it only when the control is one switch or tick.
 *
 *   <Switch on={x} onChange={setX} label="Show badges" />
 *       An on/off that takes effect at once, or opens more settings (then it is always a switch, not a
 *       tick). A tick is only for one choice among a list. `words` writes its state beside it ("On").
 *
 *   <FoldRow title="Ad breaks" text="Tells you 1 minute before." open={open} onOpen={setOpen} controls={id} />
 *       The one line a part of a page is folded to (decision 99): what it is and how it is set now. Pressing it opens
 *       or folds the part with the id `controls`, which the page draws under it. In a `.setting`, or as an `.item` of a list.
 */
import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { Icon, type IconName } from "../icons/icons.js";
import { spell, spellNode } from "../spelling.js";

/** What a row's control is given, so it is named by the row's title and described by its line. */
export interface SettingNames {
  "aria-labelledby": string;
  "aria-describedby": string | undefined;
}

export interface SettingRowProps {
  title: ReactNode;
  /** The line under the title. */
  text?: ReactNode;
  /** The control at the row's end: a switch, a list, a button. A function is given the ids that name and describe it. */
  control?: ReactNode | ((names: SettingNames) => ReactNode);
  /** What the setting opens when it is on: more settings, drawn under the row's words. */
  more?: ReactNode;
  icon?: IconName;
  /** More classes on the row. */
  className?: string;
  /** The title's id, when something else must point at it (otherwise one is made). */
  id?: string;
  /** Clicking the row's words works its one switch or tick (the row is a <label>). */
  toggles?: boolean;
  /** data-* attributes (data-testid, data-hotkey) go on the row itself. */
  [data: `data-${string}`]: string | number | boolean | undefined;
}

export function SettingRow({ title, text, control, more, icon, className, id, toggles, ...data }: SettingRowProps): ReactElement {
  const auto = useId();
  const titleId = id ?? `${auto}-title`;
  const textId = `${auto}-text`;
  const names: SettingNames = { "aria-labelledby": titleId, "aria-describedby": text ? textId : undefined };
  const classes = ["setting", more ? "has-more" : null, className].filter(Boolean).join(" ");
  const main = (
    <>
      {icon && <Icon name={icon} />}
      <div className="grow">
        <b id={titleId}>{spellNode(title)}</b>
        {text && <span id={textId}>{spellNode(text)}</span>}
      </div>
      {typeof control === "function" ? control(names) : control}
    </>
  );
  // A label must not hold the settings it opens: a click on their words would work the switch.
  if (toggles && more)
    return (
      <div className={classes} {...data}>
        <label className="setting-main">{main}</label>
        <div className="setting-more">{more}</div>
      </div>
    );
  if (toggles)
    return (
      <label className={classes} {...data}>
        {main}
      </label>
    );
  return (
    <div className={classes} {...data}>
      {main}
      {more && <div className="setting-more">{more}</div>}
    </div>
  );
}

export interface FoldRowProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "type" | "aria-expanded" | "aria-controls"> {
  title: ReactNode;
  /** How the part is set now, so it need not be opened to know. */
  text?: ReactNode;
  /** An icon or a dot in front. */
  lead?: ReactNode;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** The id of the part it opens. */
  controls: string;
}

export function FoldRow({ title, text, lead, open, onOpen, controls, className, ...rest }: FoldRowProps): ReactElement {
  return (
    <button
      {...rest}
      type="button"
      className={className ? `fold-row ${className}` : "fold-row"}
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      onClick={() => onOpen(!open)}
    >
      {lead}
      <span className="grow">
        <b>{spellNode(title)}</b>
        {text && <span>{spellNode(text)}</span>}
      </span>
      <Icon name={open ? "up" : "down"} />
    </button>
  );
}

export interface SwitchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "role" | "checked" | "defaultChecked" | "onChange"> {
  on: boolean;
  onChange: (on: boolean) => void;
  /** Its spoken name, when no row names it (aria-labelledby). */
  label?: string;
  /** Writes the state beside it, as a page's own switch does: true for "On" and "Off", or the two words. */
  words?: true | readonly [on: string, off: string];
}

export function Switch({ on, onChange, label, words, className, ...rest }: SwitchProps): ReactElement {
  const input = (
    <input
      {...rest}
      className={className ? `switch ${className}` : "switch"}
      type="checkbox"
      role="switch"
      aria-label={label ?? rest["aria-label"]}
      checked={on}
      onChange={(event) => onChange(event.currentTarget.checked)}
    />
  );
  if (!words) return input;
  const [yes, no] = words === true ? (["On", "Off"] as const) : words;
  return (
    <span className="switch-with-words">
      {input}
      <span className="switch-words" aria-hidden="true">
        {spell(on ? yes : no)}
      </span>
    </span>
  );
}

/** One value a text box takes, such as {user}. */
export interface InsertValue {
  token: string;
  /** What it becomes, said on hover and to a screen reader. */
  help: string;
}

export interface InsertChipsProps {
  values: readonly InsertValue[];
  onInsert: (token: string) => void;
  disabled?: boolean;
  /** More classes on the row. */
  className?: string;
  /**
   * Show only this many chips, then "N more" that shows the rest (UX-122: the five most used, then
   * more). Leave it out to show every chip, as before.
   */
  first?: number;
  /** The words before the chips. Default "Click to insert:". */
  lead?: string;
}

/**
 * The "Click to insert" chips under a text box that takes values (UX-033): 24 px tall, the value in
 * monospace, the same in every editor. Put it straight under the box it fills.
 */
export function InsertChips({ values, onInsert, disabled, className, first, lead = "Click to insert:" }: InsertChipsProps): ReactElement {
  const [all, setAll] = useState(false);
  const hidden = first === undefined || all ? 0 : Math.max(0, values.length - first);
  const shown = hidden > 0 ? values.slice(0, first) : values;
  return (
    <div className={["row wrap insert-chips", className].filter(Boolean).join(" ")}>
      <span className="small muted">{lead}</span>
      {shown.map((v) => (
        <button
          key={v.token}
          className="var"
          type="button"
          title={v.help}
          aria-label={`Insert ${v.token}: ${v.help}`}
          disabled={disabled}
          onClick={() => onInsert(v.token)}
        >
          {v.token}
        </button>
      ))}
      {hidden > 0 && (
        <button className="insert-more" type="button" aria-expanded={false} onClick={() => setAll(true)}>
          {hidden} more
          <Icon name="down" size="sm" />
        </button>
      )}
    </div>
  );
}
