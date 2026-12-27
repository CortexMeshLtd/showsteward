/** What the rule editor's columns and its field files share: the editor's own state (EditorContext), the block each trigger, check and step is drawn in, its menu, and the inputs. */
import {
  createContext,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type AlertsCatalogue, NEEDS_LOOK_PROBLEM, NEXT_STREAM_VARIABLE, type RuleSample, type TwitchFeature } from "@showsteward/protocol";
import { Button, Icon, type IconName, useFloating } from "@showsteward/ui";
import { VarText } from "../shell/var-text.js";
import type { NodePath, RuleDraft } from "./rule-form.js";
import { readUsedEntries, type RuleLabels, stepVariables, USED_NEW_ENTRIES_KEY, variablesFor } from "./rule-words.js";
import type { OverlayParts } from "./overlay-parts.js";
import { usePopoverClose } from "../shell/popover-focus.js";
import { replyNote, webRequestStepNumber } from "./web-program-words.js";
import { loadRecent, matches, menuKind, saveRecent, variableChip } from "./step-tools.js";

// ---------- the editor's shared state ----------

export interface EditorApi {
  draft: RuleDraft;
  labels: RuleLabels;
  /** Animations a rule can play (the Alerts screens' catalogue). */
  catalogue: AlertsCatalogue | null;
  /** Actions installed in this copy (`rules.catalogue`). */
  installed: ReadonlySet<string>;
  events: readonly { type: string; label: string }[];
  limits: { maxTriggers: number; maxConditions: number };
  /** OBS scene names, top first, when OBS is connected. */
  scenes: readonly string[];
  /** `madeHere`: made by ShowSteward, so Twitch lets it mark redemptions as done (Update Redemption Status). */
  rewards: readonly { id: string; title: string; madeHere: boolean }[];
  /** Why the rewards could not be listed, or null. */
  rewardsNote: string | null;
  /** The streamer's commands and other rules, for "Run a command or another rule". */
  otherRules: readonly { id: string; name: string }[];
  /** What is on the overlay, for "Show or hide a widget"; null until it is read. */
  overlay: OverlayParts | null;
  /** The streamer's playlists, for "Play a playlist or a track"; null until they are read. */
  playlists: readonly { id: string; name: string }[] | null;
  /** What a message can put in, when no trigger says so (a part of a running order has no viewer). */
  variables?: readonly string[];
  change: (next: (draft: RuleDraft) => RuleDraft) => void;
  isOpen: (key: string) => boolean;
  setOpen: (key: string, open: boolean) => void;
  /** Moves focus to `[data-re-focus=<target>]` after the next render. */
  focusLater: (target: string) => void;
  announce: (text: string) => void;
  /** What is not finished or what the Core said, for a block (by its key), or null. */
  noteFor: (key: string) => string | null;
  /**
   * What would stop a step working now, as the Core says (a saved rule's or command's problems: "Connect Home Assistant
   * first, in Integrations."), or null: shown in amber as "Needs a look" (S-13-lights). Missing where there is none.
   */
  lookFor?: (key: string) => string | null;
  /** A box (by its element id) holds something that can't be read, and why; null once it can. */
  setUnreadable: (box: string, text: string | null) => void;
  pickAnimation: (current: string, onPick: (id: string) => void) => void;
  /** What the channel account lets ShowSteward do on Twitch; null when not signed in or not known. */
  twitchGranted: ReadonlySet<TwitchFeature> | null;
  /** Asks Twitch for one more permission (S-03's "Ask now"). */
  allowOnTwitch: (feature: TwitchFeature) => void;
  /** Reads the animations again (a copy made by Edit in Animation Studio); missing where nothing can. */
  refreshAnimations?: () => Promise<void>;
  /**
   * Reads the Core's notes on the saved steps again: something they depend on changed outside the rule
   * (a program chosen again for the same step, WEB5-2). Missing where the Core's notes aren't shown.
   */
  recheck?: () => void;
  /** Test this rule's sample data now, for a step's own Test (S-17-web, S-17-run); missing where there is none. */
  testSample?: () => RuleSample | undefined;
  /** Opens one of the Add menus (S-10's and S-13's "Add a …" buttons). */
  openMenu: string | null;
  setOpenMenu: (key: string | null) => void;
}

export const EditorContext = createContext<EditorApi | null>(null);

export function useEditor(): EditorApi {
  const api = useContext(EditorContext);
  if (!api) throw new Error("The rule editor's blocks need the editor around them.");
  return api;
}

export const pathKey = (path: NodePath): string => `s:${path.join(".")}`;
export const listKey = (list: NodePath): string => `l:${list.join(".")}`;

// ---------- a menu with headed groups (mock-up #act-menu) ----------

export interface MenuEntry {
  label: string;
  icon?: IconName;
  /** Cannot be chosen: why, spoken and shown. */
  unavailable?: string;
  /** Can be chosen; a short line under it, spoken and shown (S-17 "Asks you on the dashboard each time."). */
  note?: string;
  /** A marker after the label (S-17 "New"). */
  tag?: string;
  onSelect?: () => void;
  /** Decision record 38: says "New" until it has been chosen once; the key it is remembered by. */
  newKey?: string;
}

/** The new entries already chosen once, kept on this computer (S-17: "New until you have used them once"). */
function loadUsedEntries(): Set<string> {
  try {
    return readUsedEntries(window.localStorage.getItem(USED_NEW_ENTRIES_KEY));
  } catch {
    return new Set();
  }
}
function saveUsedEntries(used: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(USED_NEW_ENTRIES_KEY, JSON.stringify([...used]));
  } catch {
    // Not kept: the tag shows again next time, which is harmless.
  }
}

export function RuleMenu({
  id,
  label,
  buttonLabel,
  icon = "plus",
  groups,
  disabled,
  disabledWhy,
  focusKey,
  opener,
}: {
  /** Which menu this is, for opening it from outside (EditorApi.openMenu). */
  id: string;
  label: string;
  buttonLabel: string;
  icon?: IconName;
  /** `column` (0 to 2) lays the menu out in three columns, as S-17's trigger and action menus are. */
  groups: readonly { heading: string | null; entries: readonly MenuEntry[]; column?: number }[];
  disabled?: boolean;
  disabledWhy?: string;
  focusKey: string;
  /** Opened from another button (S-38's "Everything a rule can do…", a branch's "Add"): no button of its own, and it opens by that one. */
  opener?: () => HTMLElement | null;
}): ReactElement {
  const api = useEditor();
  const open = api.openMenu === id;
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const search = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = `re-menu-${useId()}`;
  const kind = menuKind(id);
  const [used, setUsed] = useState<Set<string>>(loadUsedEntries);
  // UX-120: what is typed in the search box, and what was chosen lately in this kind of menu.
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>(() => loadRecent(kind));
  const columns = groups.some((g) => g.column !== undefined);

  // While searching: the recently chosen that match first, then each group's matches under its heading.
  const typed = query.trim() !== "";
  const headingOf = new Map(groups.flatMap((g) => g.entries.map((e) => [e.label, g.heading] as const)));
  const byLabel = new Map(groups.flatMap((g) => g.entries.map((e) => [e.label, e] as const)));
  const recentShown = typed
    ? recent.flatMap((l) => {
        const e = byLabel.get(l);
        return e && !e.unavailable && matches(query, e.label, headingOf.get(l) ?? null) ? [e] : [];
      })
    : [];
  const recentLabels = new Set(recentShown.map((e) => e.label));
  const found: { heading: string | null; entries: readonly MenuEntry[]; column?: number }[] = [
    ...(recentShown.length > 0 ? [{ heading: "Recently used", entries: recentShown }] : []),
    ...groups
      .map((g) => ({ ...g, entries: g.entries.filter((e) => matches(query, e.label, g.heading) && !recentLabels.has(e.label)) }))
      .filter((g) => g.entries.length > 0),
  ];
  // What is found fills the columns from the left, in the menu's order, so no column stands empty before it.
  const shown = typed && columns ? found.map((g, i) => ({ ...g, column: i % 3 })) : found;
  // In columns the groups are read column by column, so the arrow keys follow what is seen.
  const ordered = columns ? [...shown].sort((a, b) => (a.column ?? 0) - (b.column ?? 0)) : shown;
  const flat = ordered.flatMap((g) => g.entries);
  const columnOf = ordered.flatMap((g) => g.entries.map(() => g.column ?? 0));

  const from = (): HTMLElement | null => (opener ? opener() : button.current);
  const close = usePopoverClose({ open, inside: wrap, opener: from, onClose: () => api.setOpenMenu(null) });

  // Decision record 38: the menu in columns spans the rule's three columns, as in S-17-triggers. Its
  // width is set before it is placed (this effect runs before useFloating's).
  useLayoutEffect(() => {
    const el = menu.current;
    const rule = open && columns ? from()?.closest(".re-rule") : null;
    if (el && rule) el.style.width = `${rule.getBoundingClientRect().width}px`;
  });
  // The shared placing (decision 62, UX-004): in the browser's top layer, so no panel or footer cuts it
  // off; below its button, or above it when there is more room there; inside the window, scrolling
  // when the window is short. A menu in columns lines up with the rule's left edge.
  const anchor: RefObject<HTMLElement | null> = {
    get current(): HTMLElement | null {
      const by = from();
      const rule = columns ? by?.closest<HTMLElement>(".re-rule") : null;
      if (!by || !rule) return by;
      // The rule's sides, the button's top and bottom: the menu opens next to its button.
      const side = rule.getBoundingClientRect();
      const row = by.getBoundingClientRect();
      return { getBoundingClientRect: () => new DOMRect(side.left, row.top, side.width, row.height) } as HTMLElement;
    },
  };
  useFloating(open, anchor, menu, "left");

  // Opening starts in the search box, empty, so typing finds an entry at once (UX-120).
  useLayoutEffect(() => {
    if (!open) return;
    setQuery("");
    setRecent(loadRecent(kind));
    search.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens: the keys move the focus after that
  }, [open]);

  const choose = (entry: MenuEntry): void => {
    if (entry.newKey && !used.has(entry.newKey)) {
      const next = new Set(used).add(entry.newKey);
      setUsed(next);
      saveUsedEntries(next);
    }
    setRecent(saveRecent(kind, entry.label));
    entry.onSelect?.();
  };
  const pick = (entry: MenuEntry): void => {
    if (entry.unavailable) return;
    // What was added takes focus itself.
    close("moved");
    choose(entry);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const list = items.current.slice(0, flat.length).filter((b): b is HTMLButtonElement => b !== null);
    const inSearch = event.target === search.current;
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    // The search box is the first stop, above the entries.
    const stops: HTMLElement[] = [...(search.current ? [search.current] : []), ...list];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const now = stops.indexOf(document.activeElement as HTMLElement);
      stops[(now + (event.key === "ArrowDown" ? 1 : -1) + stops.length) % stops.length]?.focus();
    } else if (inSearch && event.key === "Enter") {
      // The first that can be chosen, as the list shows it.
      event.preventDefault();
      const first = flat.find((e) => !e.unavailable);
      if (first) pick(first);
    } else if (inSearch && (event.key === "Home" || event.key === "End" || event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      return;
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      list[event.key === "Home" ? 0 : list.length - 1]?.focus();
    } else if (columns && (event.key === "ArrowLeft" || event.key === "ArrowRight") && at >= 0) {
      // Across to the same place in the next column (S-17-triggers' keyboard).
      event.preventDefault();
      const column = columnOf[at] ?? 0;
      const row = columnOf.slice(0, at).filter((c) => c === column).length;
      const target = column + (event.key === "ArrowRight" ? 1 : -1);
      const inTarget = columnOf.flatMap((c, i) => (c === target ? [i] : []));
      if (inTarget.length > 0) list[inTarget[Math.min(row, inTarget.length - 1)] ?? 0]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close("escape");
    } else if (event.key === "Tab") close("away");
    else if (!inSearch && event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Typing on an entry goes on in the search box, where the letter lands.
      search.current?.focus();
    }
  };
  const renderGroup = (group: (typeof ordered)[number], g: number): ReactElement => (
    <div key={`${group.heading ?? ""}-${g}`} role="group" aria-label={group.heading ?? undefined}>
      {group.heading && <h4 aria-hidden="true">{group.heading}</h4>}
      {group.entries.map((entry) => {
        const at = n++;
        const fresh = entry.newKey !== undefined && !used.has(entry.newKey);
        return (
          <button
            key={entry.label}
            ref={(el) => {
              items.current[at] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="cmd-menu-item"
            aria-disabled={entry.unavailable ? "true" : undefined}
            aria-describedby={entry.unavailable || entry.note ? `${menuId}-why-${at}` : undefined}
            onClick={() => pick(entry)}
          >
            <span className="cmd-menu-tick" aria-hidden="true">
              {entry.icon && <Icon name={entry.icon} size="sm" />}
            </span>
            <span className="grow">{entry.label}</span>
            {fresh && <span className="tag re-new">New</span>}
            {(entry.unavailable ?? entry.note) && (
              <span className="hint" id={`${menuId}-why-${at}`}>
                {entry.unavailable ?? entry.note}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  let n = 0;
  const what = label.replace(/^Add /, "");
  return (
    <div ref={wrap} className="re-menu-wrap">
      {!opener && (
        <button
          ref={button}
          className="btn ghost sm"
          type="button"
          data-re-focus={focusKey}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-disabled={disabled ? "true" : undefined}
          title={disabled ? disabledWhy : undefined}
          // A heading's short "Add" is still spoken as "Add a trigger".
          aria-label={buttonLabel === label ? undefined : label}
          onClick={() => (disabled ? undefined : open ? close("escape") : api.setOpenMenu(id))}
          onKeyDown={(event) => {
            if (!disabled && !open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              api.setOpenMenu(id);
            }
          }}
        >
          <Icon name={icon} size="sm" />
          <span>{buttonLabel}</span>
        </button>
      )}
      {open && (
        <div
          ref={menu}
          popover="manual"
          className={columns ? "menu pop re-menu cols" : "menu pop re-menu"}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
        >
          <div className="cmd-menu-filter re-menu-find" role="none">
            <Icon name="search" size="sm" />
            <input
              ref={search}
              type="search"
              className="input"
              aria-label={`Find ${what}`}
              placeholder={`Find ${what}`}
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </div>
          {flat.length === 0 && <p className="small muted re-menu-none">{`Nothing here matches "${query.trim()}".`}</p>}
          {columns ? (
            <div className="re-menu-cols">
              {[0, 1, 2].map((c) => (
                <div key={c} className="re-menu-col">
                  {ordered.map((group, g) => ((group.column ?? 0) === c ? renderGroup(group, g) : null))}
                </div>
              ))}
            </div>
          ) : (
            ordered.map(renderGroup)
          )}
        </div>
      )}
    </div>
  );
}

// ---------- small fields ----------

/** A whole number box that keeps what is typed and changes the rule only when it reads as a number in range. */
export function NumberBox({
  label,
  value,
  onCommit,
  min,
  max,
  unit,
  allowEmpty = false,
  decimals = false,
  focusKey,
}: {
  label: string;
  value: number | null;
  onCommit: (value: number | null) => void;
  min: number;
  max: number;
  unit?: string;
  allowEmpty?: boolean;
  decimals?: boolean;
  focusKey?: string;
}): ReactElement {
  const id = useId();
  const { setUnreadable } = useEditor();
  const [text, setText] = useState(value === null ? "" : String(value));
  const [error, setError] = useState<string | null>(null);
  // The foot says it is not saved, and leaving asks, while this box can't be read.
  useEffect(() => {
    setUnreadable(id, error);
    return () => setUnreadable(id, null);
  }, [id, error, setUnreadable]);
  const shown = useRef(value);
  useEffect(() => {
    if (shown.current !== value) {
      shown.current = value;
      setText(value === null ? "" : String(value));
      setError(null);
    }
  }, [value]);
  const read = (raw: string): void => {
    setText(raw);
    const t = raw.trim().replace(/^[£$€]/, "");
    if (!t && allowEmpty) {
      setError(null);
      shown.current = null;
      return onCommit(null);
    }
    const n = Number(t);
    const ok = t !== "" && Number.isFinite(n) && (decimals || Number.isInteger(n)) && n >= min && n <= max;
    if (!ok) return setError(`Type ${decimals ? "a number" : "a whole number"} from ${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}.`);
    setError(null);
    shown.current = n;
    onCommit(n);
  };
  return (
    <span className="re-num">
      <span className="row re-num-row">
        <input
          className="input num"
          id={id}
          type="text"
          inputMode={decimals ? "decimal" : "numeric"}
          autoComplete="off"
          aria-label={label}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? `${id}-e` : undefined}
          data-re-focus={focusKey}
          value={text}
          onChange={(event) => read(event.currentTarget.value)}
        />
        {unit && (
          <span className="small muted" aria-hidden="true">
            {unit}
          </span>
        )}
      </span>
      {error && (
        <span className="error" id={`${id}-e`}>
          {error}
        </span>
      )}
    </span>
  );
}

export function SelectBox<T extends string>({
  label,
  value,
  choices,
  onChange,
  focusKey,
  wide,
}: {
  label: string;
  value: T;
  choices: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  focusKey?: string;
  /** "line": under its label, the whole width, for names that would be cut off beside it. */
  wide?: boolean | "line";
}): ReactElement {
  const known = choices.some((c) => c.value === value);
  return (
    <select
      className={wide === "line" ? "select re-select wide re-own-line" : wide ? "select re-select wide" : "select re-select"}
      aria-label={label}
      data-re-focus={focusKey}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value as T)}
    >
      {!known && <option value={value}>{value || "Choose…"}</option>}
      {choices.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

export function Labelled({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="row re-line">
      <span className="small muted re-line-label" aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

/**
 * A text box. What is typed stays as typed while the rule holds its tidied form ("!Hi" is kept as
 * "hi"): `tidy` says what the box would show for the typed text once the rule has it, so the box
 * is only reset when the rule changes from elsewhere.
 */
export function TextBox({
  label,
  value,
  onChange,
  tidy = (raw) => raw,
  placeholder,
  focusKey,
  mono,
  list,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  tidy?: (raw: string) => string;
  placeholder?: string;
  focusKey?: string;
  mono?: boolean;
  list?: string;
}): ReactElement {
  const [text, setText] = useState(value);
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(value);
    }
  }, [value]);
  return (
    <input
      className={mono ? "input mono re-text" : "input re-text"}
      type="text"
      autoComplete="off"
      aria-label={label}
      placeholder={placeholder}
      data-re-focus={focusKey}
      list={list}
      value={text}
      onChange={(event) => {
        const raw = event.currentTarget.value;
        setText(raw);
        last.current = tidy(raw);
        onChange(raw);
      }}
    />
  );
}

/**
 * A message box with the variables a rule's triggers offer, as Insert chips that put themselves in at
 * the caret (S-17 `.var`): the shared VarText (UX-122), keeping the rule's own list of variables.
 */
export function MessageBox({
  label,
  value,
  onChange,
  focusKey,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  focusKey?: string;
}): ReactElement {
  const api = useEditor();
  const made = stepVariables(api.draft.actions);
  // Decision record 63 (S-17-web): a web request's {reply} comes first.
  const names = [...new Set([...made.filter((v) => v === "reply"), ...(api.variables ?? variablesFor(api.draft.triggers)), ...made, NEXT_STREAM_VARIABLE])];
  return (
    <div className="col re-message">
      <VarText label={label} data-re-focus={focusKey} value={value} onChange={onChange} values={names.map(variableChip)} />
      {made.includes("reply") && value.includes("{reply}") && <span className="small dim">{replyNote(webRequestStepNumber(api.draft.actions))}</span>}
    </div>
  );
}

// ---------- a block ----------

export function Block({
  blockKey,
  icon,
  number,
  title,
  detail,
  fields,
  removeLabel,
  onRemove,
  menu,
  onToggle,
  detailRepeats,
  grip,
  className,
  children,
}: {
  blockKey: string;
  icon?: IconName;
  number?: number;
  title: string;
  detail: string | null;
  /** Its settings; null when it has none. */
  fields: ReactNode | null;
  /** The cross at the end of the row (triggers and checks). A step has its ⋯ menu instead. */
  removeLabel?: string;
  onRemove?: () => void;
  /** A step's ⋯ menu (UX-058), in place of the cross. */
  menu?: ReactNode;
  /** Opening or closing it, when the list decides what else closes (one step open at a time). */
  onToggle?: (open: boolean) => void;
  /** The detail only repeats what its open fields show (a message's words): hidden while it is open (UX-058). */
  detailRepeats?: boolean;
  grip?: ReactNode;
  className?: string;
  /** Inside a group: its lists. */
  children?: ReactNode;
}): ReactElement {
  const api = useEditor();
  const id = useId();
  const open = fields !== null && api.isOpen(blockKey);
  const note = api.noteFor(blockKey);
  const look = note ? null : (api.lookFor?.(blockKey) ?? null);
  // An open step held for a look says so above its fields, with Use this step (NeedsLookNotice): not twice.
  const shownNote = open && note === NEEDS_LOOK_PROBLEM ? null : note;
  const shownLook = open && look === NEEDS_LOOK_PROBLEM ? null : look;
  return (
    <div
      className={["blk re-blk", open ? "sel" : "", note ? "re-has-note" : "", look ? "re-needs-look" : "", className].filter(Boolean).join(" ")}
      role="group"
      aria-labelledby={`${id}-t`}
      data-re-key={blockKey}
    >
      {grip}
      {number !== undefined && (
        <span className="n" aria-hidden="true">
          {number}
        </span>
      )}
      {icon && <Icon name={icon} size="sm" />}
      <div className="grow col re-blk-main">
        {fields === null ? (
          <div className="re-blk-head static" data-re-focus={`${blockKey}:head`} tabIndex={-1}>
            <b id={`${id}-t`}>{title}</b>
            {detail && <span className={detailRepeats ? "small muted re-detail-repeats" : "small muted"}>{detail}</span>}
          </div>
        ) : (
          <button
            className="re-blk-head"
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-f`}
            data-re-focus={`${blockKey}:head`}
            onClick={() => (onToggle ? onToggle(!open) : api.setOpen(blockKey, !open))}
          >
            <b id={`${id}-t`}>{title}</b>
            {detail && <span className={detailRepeats ? "small muted re-detail-repeats" : "small muted"}>{detail}</span>}
          </button>
        )}
        {fields !== null && (
          <div className="col re-fields" id={`${id}-f`} hidden={!open}>
            {open && fields}
          </div>
        )}
        {shownNote && (
          <span className="error" role="note">
            {shownNote}
          </span>
        )}
        {shownLook && (
          <span className="small re-step-look" role="note">
            Needs a look: {shownLook}
          </span>
        )}
        {children}
      </div>
      {menu ??
        (onRemove && (
          <Button
            label={removeLabel ?? `Remove ${title}`}
            asWritten
            icon="x"
            iconOnly
            variant="ghost"
            size="sm"
            className="re-remove"
            title="Remove"
            onClick={onRemove}
          />
        ))}
    </div>
  );
}

/** Asks for a Twitch permission the action needs, when the channel account has not given it. */
export function PermissionNote({ feature, what }: { feature: TwitchFeature; what: string }): ReactElement | null {
  const api = useEditor();
  if (api.twitchGranted === null) return <p className="small dim">{`Connect Twitch on the Twitch page in the Studio so ShowSteward can ${what}.`}</p>;
  if (api.twitchGranted.has(feature)) return null;
  return (
    <div className="row wrap re-permission" role="note">
      <Icon name="alert" size="sm" />
      <span className="small grow">{`ShowSteward needs Twitch's permission to ${what}.`}</span>
      <Button label="Allow on Twitch" size="sm" onClick={() => api.allowOnTwitch(feature)} />
    </div>
  );
}
