/** The rows a widget's settings are made of: text, numbers, sliders and choices that save as they are changed. */
import { createContext, type ComponentProps, type ReactElement, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Icon, type IconName, Segmented, SettingRow, sliderFill, useToaster } from "@showsteward/ui";
import { useDelayedSave } from "../shell/delayed-save.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { numberRange } from "./overlays-format.js";

export const ALIGNS = [
  { value: "left", label: "Left" },
  { value: "center", label: "Centre" },
  { value: "right", label: "Right" },
] as const;

/** Saves these settings (undefined takes one off). False when they were not saved: they go back, and the toast says why. */
export type Save = (patch: Record<string, unknown>) => Promise<boolean>;

// ---------------------------------------------------------------- HTML of the streamer's own (S-O77)

/** A widget's settings that its HTML can leave out. `label`: the words the widget is named by. */
export type UnusedSetting =
  | "label"
  | "align"
  | "size"
  // Chat's Name colours, and a text's own.
  | "colours"
  | "colour"
  | "card"
  | "amounts"
  // The leaderboard's "Light up someone who moves up", and Top of the stream's "Before anyone".
  | "moves"
  | "empty"
  // Next stream's switches, and the countdown's "At zero, show".
  | "title"
  | "category"
  | "zone"
  | "done"
  // The end credits' first line, last card, "How fast" and groups.
  | "first"
  | "last"
  | "speed"
  | "groups"
  // What a poll, a prediction and a hype train show: figures, time left, votes, points, people, and what is under the bar.
  | "share"
  | "time"
  | "total"
  | "points"
  | "people"
  | "under"
  | "shared"
  | "special"
  // A chat highlight's badges and emotes.
  | "badges"
  | "emotes"
  // The giveaway's and the heist's names, who can enter, the claim countdown, and how to join.
  | "names"
  | "who"
  | "claim"
  | "join"
  // How a sound's video fits its box, and the words under it.
  | "fit"
  | "caption";
/** The settings that the widget's HTML takes no notice of. They keep their values. */
export type UnusedByLook = Readonly<Partial<Record<UnusedSetting, boolean>>>;
/** Set round a widget's own settings while its theme has HTML for it; null with the built-in one, which uses them all. */
export const LookUses = createContext<UnusedByLook | null>(null);

/** A row's help line, and "Your HTML doesn't use this one" where that is so. `what`: for a row that has more than one setting. */
export function useHelp(help: ReactNode, setting: UnusedSetting | undefined, what = "this one"): ReactNode {
  const unused = useContext(LookUses);
  if (!setting || !unused?.[setting]) return help;
  return (
    <>
      {help}
      <span className="wl-unused">
        <Icon name="info" size="sm" /> Your HTML doesn't use {what}
      </span>
    </>
  );
}

/** The same for a row that is written out: `<Help uses="amounts">Months and money</Help>`. */
export const Help = ({ uses, children }: { uses: UnusedSetting; children?: ReactNode }): ReactElement => <>{useHelp(children, uses)}</>;

// ---------------------------------------------------------------- settings rows

/**
 * A number typed in a box, saved when it is left or on Enter. One that can't be used stays as typed,
 * with what can be said in its row, and leaving the page asks about it.
 */
export function useTypedNumber({
  name,
  value,
  min,
  max,
  whole,
  waits = true,
  onCommit,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  whole?: boolean;
  /** False while the box is off: nothing typed in it waits to be saved. */
  waits?: boolean;
  onCommit: (value: number) => void;
}): { box: { value: string; "aria-invalid"?: "true" } & Pick<ComponentProps<"input">, "onChange" | "onBlur" | "onKeyDown">; wrong: string | null } {
  const [draft, setDraft] = useState(String(value));
  const [left, setLeft] = useState(false);
  useFollow(value, setDraft, (now, before, shown) => (shown === String(before) || Number(shown) === now ? String(now) : shown));
  const n = Number(draft.trim());
  const good = draft.trim() !== "" && Number.isFinite(n) && n >= min && n <= max && (!whole || Number.isInteger(n));
  const range = numberRange(min, max, whole === true);
  const commit = (): void => {
    if (good && n !== value) onCommit(n);
    setLeft(!good);
  };
  const toaster = useToaster();
  /** Thrown away when the leave guard asked, so nothing more is said of it. */
  const given = useRef(false);
  useLeaveGuard({
    name: () => `"${name}"`,
    dirty: () => waits && !good,
    save: () => Promise.resolve(range),
    discard: () => void (given.current = true),
    quiet: true,
  });
  useCommitOnLeave(() => {
    if (!waits || given.current) return;
    if (!good) toaster.show({ kind: "problem", title: `"${name}" wasn't changed`, text: range });
    else if (n !== value) onCommit(n);
  });
  return {
    box: {
      value: draft,
      ...(good ? {} : { "aria-invalid": "true" as const }),
      onChange: (e) => setDraft(e.currentTarget.value),
      onBlur: commit,
      onKeyDown: (e) => {
        if (e.key === "Enter") commit();
      },
    },
    wrong: left && !good ? range : null,
  };
}

/** A box follows its setting when that changes elsewhere (a donation moving a goal on), but never over what is being typed in it. */
function useFollow<T>(value: T, setDraft: (next: (shown: string) => string) => void, follow: (now: T, before: T, shown: string) => string): void {
  const was = useRef(value);
  useEffect(() => {
    const before = was.current;
    if (before === value) return;
    was.current = value;
    setDraft((shown) => follow(value, before, shown));
  });
}

/** Runs `commit` when the row goes while its box still has the focus, so what was typed is not lost. */
export function useCommitOnLeave(commit: () => unknown): void {
  const latest = useRef(commit);
  latest.current = commit;
  useEffect(() => () => void latest.current(), []);
}

/** A row's help line, or what is wrong with what was typed (said at once). */
export function helpOrWrong(help: ReactNode, wrong: string | null | undefined): ReactNode {
  return wrong ? (
    <span className="ovs-wrong" role="alert">
      {wrong}
    </span>
  ) : (
    help
  );
}

/** A text box that saves when it loses focus or on Enter. */
export function TextRow({
  title,
  help,
  value,
  max,
  placeholder,
  disabled,
  multiline,
  naming,
  uses,
  onCommit,
}: {
  title: string;
  /** A function is given what is typed so far. */
  help?: ReactNode | ((typed: string) => ReactNode);
  value: string;
  max: number;
  placeholder?: string;
  disabled: boolean;
  multiline?: boolean;
  /** These are the words the widget is named by, which its HTML may leave out. */
  naming?: boolean;
  /** Which setting this is, where the widget's HTML may leave it out. */
  uses?: UnusedSetting;
  onCommit: (value: string) => void;
}): ReactElement {
  const [draft, setDraft] = useState(value);
  const text = useHelp(typeof help === "function" ? help(draft) : help, naming ? "label" : uses);
  useFollow(value, setDraft, (now, before, shown) => (shown === before ? now : shown));
  const commit = (): void => {
    if (draft !== value) onCommit(draft);
  };
  useCommitOnLeave(commit);
  const common = {
    value: draft,
    maxLength: max,
    placeholder,
    disabled,
    onBlur: commit,
  };
  return (
    <SettingRow
      className={multiline ? "ovs-tall" : undefined}
      title={title}
      text={text}
      control={(names) =>
        multiline ? (
          <textarea className="input ovs-text-in ovs-area" rows={3} {...names} {...common} onChange={(e) => setDraft(e.currentTarget.value)} />
        ) : (
          <input
            className="input ovs-text-in"
            {...names}
            {...common}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
            }}
          />
        )
      }
    />
  );
}

/** A number box that saves when it loses focus or on Enter; says the range when it can't be used. */
export function NumberRow({
  title,
  help,
  value,
  min,
  max,
  whole,
  unit,
  after,
  disabled,
  onCommit,
}: {
  title: string;
  /** One that names a layout or anything else of the streamer's goes in as an element, left as written. */
  help: ReactNode;
  value: number;
  min: number;
  max: number;
  whole?: boolean;
  unit?: string;
  /** Another control beside the box, such as the goal's currency. */
  after?: ReactNode;
  disabled: boolean;
  onCommit: (value: number) => void;
}): ReactElement {
  const { box, wrong } = useTypedNumber({ name: title, value, min, max, whole, onCommit });
  return (
    <SettingRow
      title={title}
      text={helpOrWrong(help, wrong)}
      control={(names) => (
        <>
          <input className="input num-in ovs-num" inputMode="decimal" {...names} disabled={disabled} {...box} />
          {unit && <span className="small muted">{unit}</span>}
          {after}
        </>
      )}
    />
  );
}

/** How long a slider or a colour waits after the last move before it saves. */
export const MOVE_SAVE_DELAY_MS = 300;

/** A slider that saves a moment after it stops moving, or at once when its page goes. */
export function SliderRow({
  title,
  help,
  value,
  min,
  max,
  disabled,
  onCommit,
  icon = "type",
  unit = "px",
  uses,
}: {
  title: string;
  help: ReactNode;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onCommit: (value: number) => void;
  icon?: IconName;
  /** After the number: "px" for sizes, "" for a count. */
  unit?: string;
  uses?: UnusedSetting;
}): ReactElement {
  const text = useHelp(help, uses);
  const [moving, setMoving] = useState<number | null>(null);
  const saver = useDelayedSave<"value", number>(MOVE_SAVE_DELAY_MS, (_key, v) => {
    setMoving(null);
    if (v !== value) onCommit(v);
  });
  const shown = moving ?? value;
  return (
    <SettingRow
      title={title}
      text={text}
      control={(names) => (
        <div className="row small ovs-slider">
          <Icon name={icon} size="sm" />
          <input
            type="range"
            className="slider accent"
            min={min}
            max={max}
            value={shown}
            {...names}
            aria-valuetext={unit === "px" ? `${shown} pixels` : `${shown}${unit}`}
            style={sliderFill(shown, min, max)}
            disabled={disabled}
            onChange={(e) => {
              const v = Number(e.currentTarget.value);
              setMoving(v);
              saver.later("value", v);
            }}
          />
          <span className="num">{unit ? `${shown} ${unit}` : shown}</span>
        </div>
      )}
    />
  );
}

export function ChoiceRow<V extends string>({
  title,
  help,
  value,
  choices,
  disabled,
  onChange,
}: {
  title: string;
  help?: ReactNode;
  value: V;
  choices: readonly { value: V; label: string }[];
  disabled: boolean;
  onChange: (value: V) => void;
}): ReactElement {
  return (
    <SettingRow
      title={title}
      text={help}
      control={
        <Segmented
          label={title}
          value={choices.findIndex((c) => c.value === value)}
          options={choices.map((c) => ({ label: c.label, disabled }))}
          onChange={(i) => {
            const next = choices[i]?.value;
            if (next !== undefined && next !== value) onChange(next);
          }}
        />
      }
    />
  );
}

export const AlignRow = ({
  value,
  disabled,
  save,
  help = "Where the card sits in its box",
}: {
  value: string;
  disabled: boolean;
  save: Save;
  help?: string;
}): ReactElement => (
  <ChoiceRow
    title="Line up"
    help={useHelp(help, "align")}
    value={value as (typeof ALIGNS)[number]["value"]}
    choices={ALIGNS}
    disabled={disabled}
    onChange={(align) => void save({ align })}
  />
);
