/**
 * Automation, mock-up S-16 (docs/v2/mockups/studio.html, section "S-16 automation"): Timers (the
 * Core's timed messages) with On, Timer, Message, Every, After, when each is next due and a More
 * menu, the note under them, and Your rules (the streamer's own rules, kind "custom", which can be
 * switched on and off here). New rule, a rule's name and Edit open the rule editor (S-17,
 * rules/rule-editor.tsx); from the dashboard it opens in the Studio window. "Start from a template"
 * lists the mock-up's five templates and the two for ad breaks (protocol RULE_TEMPLATES); each opens
 * the rule editor on a new, unsaved rule for the streamer to finish.
 *
 * UX-059 (docs/v2/audit/mockups/commands-automation.html): Timers fold to one line (how many, how
 * many on, the next one due), and the page remembers open or folded. Your rules get a search, a
 * "Starts on" filter and On, Off and Needs a look filters with counts. Each rule shows its place in
 * the running order (the engine's one order: rules.move) with a grip to drag it or move it with the
 * arrow keys; its ⋯ menu (the shared MenuButton) moves it to the top, up, down or to the bottom,
 * duplicates it or deletes it. "Needs a look" says what ("Step 12 is missing"). UX-060: each rule's
 * line is in the rule editor's words (rule-words.ts, commands-format ruleSummary).
 *
 * The mock-up adds a timer with one click and has no timer editor. A timer needs a message before
 * the Core accepts it, so New timer and the More menu's Edit open a small dialog (listed as a
 * difference in the report). The More menu also offers V1's "Post now".
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type DragEvent, type ReactElement, type ReactNode } from "react";
import { RULE_TEMPLATES, type CommandsList, type RuleView, type TimedMessageMessage } from "@showsteward/protocol";
import { Banner, Button, Dialog, EmptyState, Icon, PageHeader, Segmented, Switch, useConfirm, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import {
  countText,
  failureText,
  problemWords,
  ranText,
  readNumber,
  RULE_FILTERS,
  ruleFilterCounts,
  ruleSummary,
  startsOnChoices,
  timedErrorField,
  timerMessageCell,
  timerNextText,
  timersCount,
  timersLine,
  timersNote,
  timersOpen,
  TIMERS_OPEN_KEY,
  visibleRules,
  type RuleFilter,
  type TimedField,
} from "./commands-format.js";
import { ErrorLine, ExtraIcon, invalidProps, MenuButton } from "./commands-ui.js";
import { copyRuleName } from "../rules/rule-form.js";
import { useRuleNames } from "../rules/rule-names.js";
import { openRuleEditor, ruleRoute, templateRoute } from "../rules/rule-routes.js";
import { deleteRuleWords, whoRuns, type RuleLabels } from "../rules/rule-words.js";
import type { LoadState } from "./commands-view.js";

type NumberKey = "intervalMinutes" | "minChatLines";

/** The time now, updated every second while the screen shows (for "next in 8:12"). */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  return now;
}

function NumberCell({
  timer,
  field,
  unit,
  label,
  reload,
}: {
  timer: TimedMessageMessage;
  field: NumberKey;
  unit: string;
  label: string;
  reload: () => Promise<void>;
}): ReactElement {
  const bridge = useBridge();
  const input = useRef<HTMLInputElement>(null);
  const errorId = `cmd-error-${useId()}`;
  /** What is being typed, or was refused; null shows what the Core has. Fresh rows leave it alone. */
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The native change event: on leaving the box after a change, and on Enter.
  const latest = useRef({ timer, reload });
  latest.current = { timer, reload };
  useEffect(() => {
    const box = input.current;
    if (!box) return;
    const changed = (): void => {
      const { timer: current, reload: again } = latest.current;
      const read = readNumber(box.value, field === "intervalMinutes" ? "a number of minutes" : "a number of chat lines");
      if (!read.ok) return setError(read.error);
      if (read.value === current[field]) {
        setTyped(null);
        return setError(null);
      }
      const sent = box.value;
      void (async () => {
        try {
          // Fields left out keep what the Core has saved.
          await bridge.request("timedMessages.save", { timedMessage: { id: current.id, name: current.name, messages: current.messages, [field]: read.value } });
          setError(null);
          await again();
          // Unless it was typed in again meanwhile.
          setTyped((t) => (t === sent ? null : t));
        } catch (err) {
          setError(failureText(err, "save"));
        }
      })();
    };
    box.addEventListener("change", changed);
    return () => box.removeEventListener("change", changed);
  }, [bridge, field]);

  return (
    <div className="cmd-cell">
      <div className="row cmd-cell-row">
        <input
          ref={input}
          className="input num cmd-cell-num"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label={`${label} for ${timer.name}`}
          data-focus-key={`${field}:${timer.id}`}
          disabled={timer.editable === false}
          value={typed ?? String(timer[field])}
          onChange={(event) => setTyped(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.dispatchEvent(new Event("change"));
          }}
          {...invalidProps(errorId, error)}
        />
        <span className="small muted" aria-hidden="true">
          {unit}
        </span>
      </div>
      <ErrorLine id={errorId} text={error} />
    </div>
  );
}

function TimerRow({
  timer,
  now,
  reload,
  onEdit,
  onDelete,
}: {
  timer: TimedMessageMessage;
  now: number;
  reload: () => Promise<void>;
  onEdit: () => void;
  onDelete: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const off = !timer.enabled;
  const next = timerNextText(timer, now);

  async function postNow(): Promise<void> {
    try {
      const result = await bridge.request("timedMessages.postNow", { id: timer.id });
      if (result.posted) toaster.show({ kind: "done", title: `Posted ${timer.name}` });
      else toaster.show({ kind: "warning", title: `${timer.name} was not posted`, text: result.message });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not post ${timer.name}`, text: failureText(err, "change") });
    }
    await reload();
  }
  const [on, setOn] = useState(timer.enabled);
  useEffect(() => setOn(timer.enabled), [timer]);

  async function setEnabled(enabled: boolean): Promise<void> {
    setOn(enabled);
    try {
      await bridge.request("timedMessages.setEnabled", { id: timer.id, enabled });
    } catch (err) {
      setOn(!enabled);
      toaster.show({
        kind: "problem",
        title: enabled ? `Could not switch ${timer.name} on` : `Could not switch ${timer.name} off`,
        text: failureText(err, "change"),
      });
    }
    await reload();
  }

  const message = timerMessageCell(timer);
  return (
    <tr className={off ? "off" : undefined}>
      <td>
        <Switch label={`${timer.name} on`} data-focus-key={`switch:${timer.id}`} on={on} onChange={(next) => void setEnabled(next)} />
      </td>
      <td className="auto-cut">
        <b className={off ? "dim" : undefined} title={timer.name}>
          {timer.name}
        </b>
      </td>
      <td className={off ? "small dim auto-msg" : "small auto-msg"}>
        <span className="auto-cut-line" title={timer.messages.join("\n")}>
          {message.first}
        </span>
        {message.more && <span className="auto-more">{message.more}</span>}
      </td>
      <td>
        <NumberCell timer={timer} field="intervalMinutes" unit="min" label="Posts every, in minutes," reload={reload} />
      </td>
      <td>
        <NumberCell timer={timer} field="minChatLines" unit="lines" label="Only after this many chat lines," reload={reload} />
      </td>
      <td className={off ? "small dim auto-next" : "small num auto-next"}>{next}</td>
      <td>
        <div className="row end cmd-row-actions">
          <MenuButton
            label={timer.name}
            align="right"
            trigger={
              <Button
                label={`More for ${timer.name}`}
                icon="more"
                iconOnly
                variant="ghost"
                size="sm"
                title="More"
                asWritten
                data-focus-key={`more:${timer.id}`}
              />
            }
            items={() => [
              { label: "Post now", onSelect: () => void postNow(), ...(off ? { later: "switched off" } : {}) },
              { label: "Edit", onSelect: onEdit, ...(timer.editable === false ? { later: "changed in the rule editor" } : {}) },
              { label: "Delete", danger: true, divider: true, onSelect: onDelete },
            ]}
          />
        </div>
      </td>
    </tr>
  );
}

// ---------- the timer dialog (New timer, and Edit from the More menu) ----------

interface MessageDraft {
  key: number;
  text: string;
  error: string | null;
}

function TimerDialog({
  timer,
  limits,
  reload,
  newTimer,
  onDone,
}: {
  timer: TimedMessageMessage | null;
  limits: CommandsList["limits"];
  reload: () => Promise<void>;
  newTimer: () => HTMLElement | null;
  onDone: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const everyBox = useRef<HTMLInputElement>(null);
  const linesBox = useRef<HTMLInputElement>(null);
  const liveBox = useRef<HTMLInputElement>(null);
  const messageBoxes = useRef(new Map<number, HTMLTextAreaElement>());
  const addButton = useRef<HTMLButtonElement>(null);
  const nextKey = useRef(0);
  const [asNew] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(timer?.name ?? "");
  const [every, setEvery] = useState(String(timer?.intervalMinutes ?? 20));
  const [lines, setLines] = useState(String(timer?.minChatLines ?? 15));
  const [live, setLive] = useState(timer?.onlyWhenLive ?? true);
  const [atStart, setAtStart] = useState(timer?.atStreamStart ?? true);
  const [messages, setMessages] = useState<MessageDraft[]>(() => (timer?.messages ?? [""]).map((text) => ({ key: nextKey.current++, text, error: null })));
  const [errors, setErrors] = useState<Partial<Record<Exclude<TimedField, "messages">, string>>>({});
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [focusNext, setFocusNext] = useState<{ to: () => HTMLElement | null | undefined } | null>(null);
  const ids = { title: `timer-title-${id}`, name: `timer-field-name-${id}`, every: `timer-field-every-${id}`, lines: `timer-field-lines-${id}` };
  const err = (key: string): string => `cmd-error-${key}-${id}`;

  useLayoutEffect(() => {
    nameBox.current?.focus();
  }, []);
  useLayoutEffect(() => {
    focusNext?.to()?.focus();
  }, [focusNext]);
  const focusLater = (to: () => HTMLElement | null | undefined): void => setFocusNext({ to });

  const save = async (): Promise<void> => {
    if (busy) return;
    setErrors({});
    setMessages((list) => list.map((m) => ({ ...m, error: null })));
    setProblem("");
    const a = readNumber(every, "a number of minutes");
    const b = readNumber(lines, "a number of chat lines");
    if (!a.ok) return (setErrors({ interval: a.error }), everyBox.current?.focus());
    if (!b.ok) return (setErrors({ minChatLines: b.error }), linesBox.current?.focus());
    setBusy(true);
    try {
      const saved = await bridge.request("timedMessages.save", {
        timedMessage: {
          ...(timer ? { id: timer.id } : {}),
          name,
          messages: messages.map((m) => m.text),
          intervalMinutes: a.value,
          minChatLines: b.value,
          onlyWhenLive: live,
          atStreamStart: atStart,
          enabled: timer?.enabled ?? true,
        },
        ...(timer ? {} : { asNew }),
      });
      dialog.current?.close();
      toaster.show({ kind: "done", title: timer ? `Saved ${saved.name}` : `Added ${saved.name}` });
      await reload();
    } catch (e) {
      setBusy(false);
      const text = failureText(e, "save");
      const where = timedErrorField(text);
      if (where?.field === "messages") {
        const at = Math.min(where.index ?? 0, messages.length - 1);
        const key = messages[at]?.key;
        setMessages((list) => list.map((m, i) => (i === at ? { ...m, error: text } : m)));
        if (key !== undefined) messageBoxes.current.get(key)?.focus();
      } else if (where) {
        setErrors({ [where.field]: text });
        ({ name: nameBox, interval: everyBox, minChatLines: linesBox, onlyWhenLive: liveBox })[where.field].current?.focus();
      } else setProblem(text);
    }
  };

  const remove = (at: number): void => {
    const rest = messages.filter((_, i) => i !== at);
    setMessages(rest);
    const next = rest[Math.min(at, rest.length - 1)]?.key;
    focusLater(() => (next !== undefined ? messageBoxes.current.get(next) : addButton.current));
  };

  const fieldWithRow = (label: string, controlId: string, row: ReactNode, error: ReactNode): ReactElement => (
    <div className="field">
      <label htmlFor={controlId}>{label}</label>
      {row}
      {error}
    </div>
  );

  return (
    <Dialog ref={dialog} className="dialog wide cmd-timer-dialog" labelledBy={ids.title} fallbackFocus={newTimer} onClose={onDone}>
      <form
        className="col"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 id={ids.title}>{timer ? `Edit ${timer.name}` : "New timer"}</h2>
        <div className="field">
          <label htmlFor={ids.name}>Timer</label>
          <input
            ref={nameBox}
            className="input"
            id={ids.name}
            type="text"
            autoComplete="off"
            maxLength={200}
            placeholder="Socials reminder"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            {...invalidProps(err("name"), errors.name)}
          />
          <ErrorLine id={err("name")} text={errors.name} />
        </div>
        <fieldset className="cmd-fieldset">
          <legend className="label">Message</legend>
          <p className="small dim">With more than one, ShowSteward posts them in turn.</p>
          <div className="col cmd-messages">
            {messages.map((m, i) => (
              <div key={m.key} className="row top cmd-message">
                <div className="grow col cmd-message-box">
                  <textarea
                    ref={(el) => {
                      if (el) messageBoxes.current.set(m.key, el);
                      else messageBoxes.current.delete(m.key);
                    }}
                    className="input"
                    rows={2}
                    spellCheck="true"
                    aria-label={messages.length === 1 ? "Message" : `Message ${i + 1}`}
                    value={m.text}
                    onChange={(event) => {
                      const text = event.currentTarget.value;
                      setMessages((list) => list.map((x) => (x.key === m.key ? { ...x, text } : x)));
                    }}
                    {...invalidProps(err(`m${m.key}`), m.error)}
                  />
                  <ErrorLine id={err(`m${m.key}`)} text={m.error} />
                </div>
                <Button
                  label={`Remove message ${i + 1}`}
                  icon="x"
                  iconOnly
                  variant="ghost"
                  size="sm"
                  className="cmd-remove"
                  hidden={messages.length === 1}
                  onClick={() => remove(i)}
                />
              </div>
            ))}
          </div>
          <div className="row">
            <Button
              ref={addButton}
              label="Add another message"
              icon="plus"
              variant="ghost"
              size="sm"
              disabled={messages.length >= limits.maxRotation}
              onClick={() => {
                const key = nextKey.current++;
                setMessages((list) => [...list, { key, text: "", error: null }]);
                focusLater(() => messageBoxes.current.get(key));
              }}
            />
          </div>
        </fieldset>
        <div className="grid g2">
          {fieldWithRow(
            "Posts every",
            ids.every,
            <div className="row cmd-cell-row">
              <input
                ref={everyBox}
                className="input num cmd-cell-num"
                id={ids.every}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={every}
                onChange={(event) => setEvery(event.currentTarget.value)}
                {...invalidProps(err("every"), errors.interval)}
              />
              <span className="small muted">min</span>
            </div>,
            <ErrorLine id={err("every")} text={errors.interval} />,
          )}
          {fieldWithRow(
            "Only after",
            ids.lines,
            <div className="row cmd-cell-row">
              <input
                ref={linesBox}
                className="input num cmd-cell-num"
                id={ids.lines}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={lines}
                onChange={(event) => setLines(event.currentTarget.value)}
                {...invalidProps(err("lines"), errors.minChatLines)}
              />
              <span className="small muted">chat lines</span>
            </div>,
            <ErrorLine id={err("lines")} text={errors.minChatLines} />,
          )}
        </div>
        <label className="check">
          <input
            ref={liveBox}
            className="box"
            type="checkbox"
            checked={live}
            onChange={(event) => setLive(event.currentTarget.checked)}
            {...invalidProps(err("live"), errors.onlyWhenLive)}
          />
          <span>Only while I'm live</span>
        </label>
        <ErrorLine id={err("live")} text={errors.onlyWhenLive} />
        <label className="check">
          <input className="box" type="checkbox" checked={atStart} onChange={(event) => setAtStart(event.currentTarget.checked)} />
          <span>Also post when the stream starts, whatever the chat lines</span>
        </label>
        <p className="error cmd-problem-line" role="alert">
          {problem || null}
        </p>
        <div className="row end">
          <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close()} />
          <Button label={timer ? "Save" : "Add timer"} variant="primary" type="submit" busy={busy} />
        </div>
      </form>
    </Dialog>
  );
}

// ---------- your rules ----------

/** Where a rule goes from its ⋯ menu, its grip's arrow keys, or a drop: a place in the running order of your rules (0 is first). */
type MoveTo = { place: number; words: string; from: "menu" | "keys" | "drop" };

function RuleRow({
  view,
  labels,
  reload,
  order,
  count,
  over,
  onMove,
  onDuplicate,
  onDelete,
  drag,
}: {
  view: RuleView;
  labels: RuleLabels;
  reload: () => Promise<void>;
  /** Its place in the running order of your rules (0 is first), and how many there are. */
  order: number;
  count: number;
  /** A rule is dragged over this one: where it would go. */
  over: "above" | "below" | undefined;
  onMove: (to: MoveTo) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  drag: {
    start: (event: DragEvent<HTMLButtonElement>) => void;
    end: () => void;
    over: (event: DragEvent<HTMLDivElement>) => void;
    drop: (event: DragEvent<HTMLDivElement>) => void;
  };
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { rule, stats } = view;
  const open = (): void => void openRuleEditor(bridge.windows, ruleRoute(rule.id));
  const href = location.pathname.endsWith("/studio.html") ? ruleRoute(rule.id) : undefined;
  const [on, setOn] = useState(rule.enabled);
  useEffect(() => setOn(rule.enabled), [rule.enabled]);
  const summary = ruleSummary(rule, labels);
  const problem = problemWords(view.problems, rule.actions);

  async function setEnabled(enabled: boolean): Promise<void> {
    setOn(enabled);
    try {
      await bridge.request("rules.setEnabled", { id: rule.id, enabled });
    } catch (err) {
      setOn(!enabled);
      toaster.show({
        kind: "problem",
        title: enabled ? `Could not switch ${rule.name} on` : `Could not switch ${rule.name} off`,
        text: failureText(err, "change"),
      });
    }
    await reload();
  }

  const first = order === 0;
  const last = order === count - 1;
  return (
    <div className={on ? "auto-rule" : "auto-rule off"} role="listitem" data-rule={rule.id} data-over={over} onDragOver={drag.over} onDrop={drag.drop}>
      <span className="auto-rule-order">
        <button
          className="alerts-grip hit"
          type="button"
          draggable
          aria-label={`Move ${rule.name}, ${order + 1} of ${count} in the running order`}
          title="Drag to move, or use the up and down arrow keys"
          data-focus-key={`rule-grip:${rule.id}`}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            const up = event.key === "ArrowUp";
            if (up ? first : last) return;
            onMove({ place: order + (up ? -1 : 1), words: up ? "up" : "down", from: "keys" });
          }}
          onDragStart={drag.start}
          onDragEnd={drag.end}
        >
          <Icon name="grip" size="sm" />
        </button>
        <span className="num auto-rule-n" aria-hidden="true">
          {order + 1}
        </span>
      </span>
      <Switch label={`${rule.name} on`} data-focus-key={`rule-switch:${rule.id}`} on={on} onChange={(next) => void setEnabled(next)} />
      <a
        className={on ? "t cmd-rule-name auto-rule-name" : "t cmd-rule-name auto-rule-name dim"}
        href={href ?? "#automation"}
        title={rule.name}
        data-focus-key={`rule-name:${rule.id}`}
        onClick={(event) => {
          if (href) return;
          event.preventDefault();
          open();
        }}
      >
        {rule.name}
      </a>
      <div className={on ? "s auto-rule-line" : "s auto-rule-line dim"} title={summary.text}>
        {summary.when ? (
          <>
            <b>{summary.when}</b>
            {summary.rest ? ` · ${summary.rest}` : ""}
          </>
        ) : (
          summary.rest
        )}
      </div>
      <span className="auto-rule-state">
        {problem.text ? (
          <span className="chip warn" title={problem.title}>
            <Icon name="alert" size="sm" /> {problem.text}
          </span>
        ) : (
          <span className="small dim">{ranText(on, stats.runs)}</span>
        )}
      </span>
      <Button label="Edit" size="sm" aria-label={`Edit ${rule.name}`} data-focus-key={`rule-edit:${rule.id}`} onClick={open} />
      <MenuButton
        label={rule.name}
        align="right"
        trigger={
          <Button
            label={`More for ${rule.name}`}
            icon="more"
            iconOnly
            variant="ghost"
            size="sm"
            title="More"
            asWritten
            data-focus-key={`rule-more:${rule.id}`}
          />
        }
        items={() => [
          {
            label: "Move to the top",
            icon: "up",
            onSelect: () => onMove({ place: 0, words: "to the top", from: "menu" }),
            ...(first ? { later: "already first" } : {}),
          },
          {
            label: "Move up",
            icon: "up",
            onSelect: () => onMove({ place: order - 1, words: "up", from: "menu" }),
            ...(first ? { later: "already first" } : {}),
          },
          {
            label: "Move down",
            icon: "down",
            onSelect: () => onMove({ place: order + 1, words: "down", from: "menu" }),
            ...(last ? { later: "already last" } : {}),
          },
          {
            label: "Move to the bottom",
            icon: "down",
            onSelect: () => onMove({ place: count - 1, words: "to the bottom", from: "menu" }),
            ...(last ? { later: "already last" } : {}),
          },
          { label: "Duplicate", icon: "copy", onSelect: onDuplicate },
          { label: "Delete", danger: true, divider: true, onSelect: onDelete },
        ]}
      />
    </div>
  );
}

/** The rules' search, "Starts on" and filters (UX-059), and the list in running order with a grip on each. */
function YourRules({
  views,
  labels,
  reload,
  onDelete,
}: {
  views: RuleView[];
  labels: RuleLabels;
  reload: () => Promise<void>;
  onDelete: (view: RuleView) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const list = useRef<HTMLDivElement>(null);
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<{ id: string; below: boolean } | null>(null);
  const [said, setSaid] = useState("");
  const [focusGrip, setFocusGrip] = useState<{ id: string } | null>(null);
  const [search, setSearch] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [filter, setFilter] = useState<RuleFilter>("all");

  // A rule moved from the keyboard keeps the focus on its grip, wherever it is now (lesson 104).
  useLayoutEffect(() => {
    if (focusGrip) list.current?.querySelector<HTMLElement>(`[data-rule="${CSS.escape(focusGrip.id)}"] .alerts-grip`)?.focus();
  }, [focusGrip, views]);

  const order = new Map(views.map((v, i) => [v.rule.id, i]));
  const line = (v: RuleView): string => ruleSummary(v.rule, labels).text;
  const counts = ruleFilterCounts(views);
  const choices = startsOnChoices(views, labels);
  // A "Starts on" whose rules have all gone shows them all again.
  const starts = choices.some((c) => c.value === startsOn) ? startsOn : "";
  const shown = visibleRules(views, { filter, startsOn: starts, search, line });
  const filterWords = (f: (typeof RULE_FILTERS)[number]): string => `${f.label} ${countText(counts[f.value])}`;

  /** Moves a rule to a place among your rules. Rules of every kind run in one order (the engine's); yours move past yours. */
  async function move(view: RuleView, to: MoveTo): Promise<void> {
    const { rule } = view;
    try {
      const all = (await bridge.request("rules.list", {})).rules.map((v) => v.rule);
      const mine = all.filter((r) => r.kind === rule.kind);
      const from = mine.findIndex((r) => r.id === rule.id);
      const target = mine[Math.max(0, Math.min(to.place, mine.length - 1))];
      if (from < 0 || !target || target.id === rule.id) return;
      await bridge.request("rules.move", { id: rule.id, toIndex: all.findIndex((r) => r.id === target.id) });
      const words = `Moved ${rule.name} ${to.words}`;
      if (to.from === "menu") toaster.show({ kind: "done", title: words });
      else setSaid(`${words}, ${mine.indexOf(target) + 1} of ${mine.length}`);
      if (to.from === "keys") setFocusGrip({ id: rule.id });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not move ${rule.name}`, text: failureText(err, "change") });
    }
    await reload();
  }

  /** A copy, named as the rule editor names one ("Raid welcome 2"), just under the rule it copies. */
  async function duplicate(view: RuleView): Promise<void> {
    const { rule } = view;
    try {
      const all = (await bridge.request("rules.list", {})).rules.map((v) => v.rule);
      const { id: _id, meta, ...rest } = rule;
      const name = copyRuleName(rule.name, new Set(all.map((r) => r.name)));
      const copy = await bridge.request("rules.save", { rule: { ...rest, name, meta: { description: meta.description, group: meta.group, tags: meta.tags } } });
      const at = all.findIndex((r) => r.id === rule.id);
      if (at >= 0) await bridge.request("rules.move", { id: copy.rule.id, toIndex: at + 1 });
      toaster.show({ kind: "done", title: `Copied as "${copy.rule.name}"` });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not copy ${rule.name}`, text: failureText(err, "save") });
    }
    await reload();
  }

  const dragFor = (view: RuleView): Parameters<typeof RuleRow>[0]["drag"] => ({
    start: (event) => {
      dragged.current = view.rule.id;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", view.rule.name);
      const row = event.currentTarget.closest("[role=listitem]");
      if (row) event.dataTransfer.setDragImage(row, 12, 12);
    },
    end: () => {
      dragged.current = null;
      setOver(null);
    },
    over: (event) => {
      const from = dragged.current;
      if (from === null) return;
      event.preventDefault();
      const next = from === view.rule.id ? null : { id: view.rule.id, below: (order.get(from) ?? 0) < (order.get(view.rule.id) ?? 0) };
      if (next?.id !== over?.id || next?.below !== over?.below) setOver(next);
    },
    drop: (event) => {
      const from = dragged.current;
      const moving = views.find((v) => v.rule.id === from);
      if (!moving) return;
      event.preventDefault();
      dragged.current = null;
      setOver(null);
      const place = order.get(view.rule.id) ?? 0;
      void move(moving, { place, words: `to ${place + 1} of ${views.length}`, from: "drop" });
    },
  });

  return (
    <>
      <div className="row auto-tools">
        <div className="search grow">
          <Icon name="search" size="sm" />
          <input
            className="input"
            type="search"
            placeholder={`Search ${countText(views.length)} ${views.length === 1 ? "rule" : "rules"} by name, trigger or step`}
            aria-label="Search rules"
            autoComplete="off"
            spellCheck="false"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        </div>
        <select className="select auto-starts" aria-label="Starts on" value={starts} onChange={(event) => setStartsOn(event.currentTarget.value)}>
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {`Starts on: ${c.label}`}
            </option>
          ))}
        </select>
        {/* The filters; in a narrow page the same choice as a drop-down (app.css). */}
        <Segmented
          label="Show rules"
          className="auto-filter-tabs"
          value={RULE_FILTERS.findIndex((f) => f.value === filter)}
          onChange={(i) => setFilter(RULE_FILTERS[i]?.value ?? "all")}
          options={RULE_FILTERS.map((f) => ({ label: filterWords(f) }))}
        />
        <select
          className="select auto-filter-pick"
          aria-label="Which rules"
          value={filter}
          onChange={(event) => setFilter(event.currentTarget.value as RuleFilter)}
        >
          {RULE_FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {filterWords(f)}
            </option>
          ))}
        </select>
        <span className="small muted auto-order-note">
          <ExtraIcon name="sort" size="sm" /> Running order
        </span>
      </div>
      <div className="panel auto-rules">
        <div className="auto-rule auto-rule-head" aria-hidden="true">
          <span>Order</span>
          <span>On</span>
          <span>Rule</span>
          <span className="auto-rule-line">When, and what it does</span>
        </div>
        {shown.length === 0 ? (
          <EmptyState
            icon="search"
            title="No rules match"
            text={search.trim() ? `Nothing matches "${search.trim()}".` : "None of your rules are in this group."}
            asWritten
            action={
              <Button
                label="Show all"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setStartsOn("");
                  setFilter("all");
                }}
              />
            }
          />
        ) : (
          <div className="list" role="list" aria-label="Your rules" ref={list}>
            {shown.map((view) => (
              <RuleRow
                key={view.rule.id}
                view={view}
                labels={labels}
                reload={reload}
                order={order.get(view.rule.id) ?? 0}
                count={views.length}
                over={over?.id === view.rule.id ? (over.below ? "below" : "above") : undefined}
                onMove={(to) => void move(view, to)}
                onDuplicate={() => void duplicate(view)}
                onDelete={() => onDelete(view)}
                drag={dragFor(view)}
              />
            ))}
          </div>
        )}
      </div>
      <span className="sr-only" role="status">
        {said}
      </span>
    </>
  );
}

// ---------- the page ----------

export function AutomationView({ state, reload, stale }: { state: LoadState; reload: () => Promise<void>; stale: string | undefined }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState<{ timer: TimedMessageMessage | null } | null>(null);
  const newTimer = useRef<HTMLButtonElement>(null);
  const ready = useRef<CommandsList | null>(null);
  if (state.kind === "ready") ready.current = state.data;
  const now = useNow();
  // Timers open or folded (UX-059): as the streamer last left them, kept for next time.
  const [timersChoice, setTimersChoice] = useState<string | null>(() => localStorage.getItem(TIMERS_OPEN_KEY));
  const names = useRuleNames(null, state.kind === "ready" ? state.catalogue : null);
  const labels: RuleLabels = { ...names.labels, ...(state.kind === "ready" && state.labels ? state.labels : {}) };

  // A timer that has come due: the Core has its next time (or a minute's recheck), so the list is fetched again.
  const fetchedFor = useRef(new Set<number>());
  useEffect(() => {
    if (state.kind !== "ready") return;
    const due = state.data.timedMessages.find((t) => t.enabled && typeof t.nextAt === "number" && t.nextAt <= now && !fetchedFor.current.has(t.nextAt));
    if (due && typeof due.nextAt === "number") {
      fetchedFor.current.add(due.nextAt);
      // A moment later, so the Core has booked the next one. The shared lists outlive this screen, so no clean-up is needed.
      setTimeout(() => void reload(), 1500);
    }
  }, [state, now, reload]);

  const newRuleButton = useRef<HTMLButtonElement>(null);
  const newRule = (): void => void openRuleEditor(bridge.windows, ruleRoute(null));

  async function removeRule(view: RuleView): Promise<void> {
    const { rule } = view;
    // Rules of every kind can run another one: alerts and commands as well as yours.
    const users = await whoRuns(bridge, rule.id);
    const yes = await confirm({
      title: `Delete ${rule.name}?`,
      body: deleteRuleWords(users),
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      icon: "trash",
      fallbackFocus: () => newRuleButton.current,
    });
    if (!yes) return;
    try {
      await bridge.request("rules.remove", { id: rule.id });
      toaster.show({ kind: "done", title: `Deleted ${rule.name}` });
      await reload();
      newRuleButton.current?.focus();
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not delete ${rule.name}`, text: failureText(err, "delete") });
    }
  }

  const openTimer = (timer: TimedMessageMessage | null): void => {
    if (state.kind !== "ready") return;
    setEditing({ timer });
  };

  async function remove(timer: TimedMessageMessage): Promise<void> {
    const yes = await confirm({
      title: `Delete ${timer.name}?`,
      body: "The timer stops posting and is removed. You can switch it off instead if you might want it back.",
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      icon: "trash",
      fallbackFocus: () => newTimer.current,
    });
    if (!yes) return;
    try {
      await bridge.request("timedMessages.remove", { id: timer.id });
      toaster.show({ kind: "done", title: `Deleted ${timer.name}` });
      await reload();
      newTimer.current?.focus();
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not delete ${timer.name}`, text: failureText(err, "delete") });
    }
  }

  let problem: ReactNode = null;
  let panel: ReactNode;
  let note = "";
  /** The timers fold: there are some, and they are folded. */
  let foldable = false;
  let timersOpenNow = true;
  let timersHead = "";
  if (state.kind === "loading") {
    panel = (
      <div className="empty">
        <span className="spinner" aria-hidden="true" />
        <p>Loading your timers…</p>
      </div>
    );
  } else if (state.kind === "error") {
    problem = (
      <Banner
        tone="warn"
        title="Your timers could not be loaded"
        text="ShowSteward's background service did not answer. They load again as soon as it does."
        actions={<Button label="Try again" size="sm" onClick={() => void reload()} />}
      />
    );
    panel = (
      <div className="empty">
        <Icon name="clock" size="xl" />
        <b>Nothing to show yet</b>
        <p>Your timers appear here once they have loaded.</p>
      </div>
    );
  } else {
    const timers = state.data.timedMessages;
    foldable = timers.length > 0;
    timersOpenNow = !foldable || timersOpen(timersChoice, timers.length);
    timersHead = timersOpenNow ? timersCount(timers) : timersLine(timers, now);
    panel = timers.length ? (
      <table className="table cmd-table cmd-timers">
        <caption className="sr-only">Timers</caption>
        <thead>
          <tr>
            <th className="cmd-col-on" scope="col">
              On
            </th>
            <th scope="col" className="auto-col-timer">
              Timer
            </th>
            <th scope="col">Message</th>
            <th scope="col" className="auto-col-num">
              Every
            </th>
            <th scope="col" className="auto-col-num">
              After
            </th>
            <th scope="col" className="auto-col-next">
              Next
            </th>
            <th scope="col" className="auto-col-more">
              <span className="sr-only">More</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {timers.map((timer) => (
            <TimerRow key={timer.id} timer={timer} now={now} reload={reload} onEdit={() => openTimer(timer)} onDelete={() => void remove(timer)} />
          ))}
        </tbody>
      </table>
    ) : (
      <EmptyState
        icon="clock"
        title="No timers yet"
        text="A timer posts a message in your chat every so many minutes, such as a reminder of your socials."
        action={<Button label="New timer" icon="plus" size="sm" onClick={() => openTimer(null)} />}
      />
    );
    note = timersNote(timers);
  }
  const atLimit = ready.current !== null && ready.current.timedMessages.length >= ready.current.limits.maxTimedMessages;
  const setTimersShown = (open: boolean): void => {
    localStorage.setItem(TIMERS_OPEN_KEY, String(open));
    setTimersChoice(String(open));
  };

  let rulesPanel: ReactNode;
  let rulesCount = "";
  if (state.kind === "loading") {
    rulesPanel = (
      <div className="panel">
        <div className="empty">
          <span className="spinner" aria-hidden="true" />
          <p>Loading your rules…</p>
        </div>
      </div>
    );
  } else if (state.kind === "error" || state.rules === null) {
    rulesPanel = (
      <div className="panel">
        <EmptyState
          icon="zap"
          title="Your rules could not be loaded"
          text="ShowSteward's background service did not answer. They load again as soon as it does."
        />
      </div>
    );
  } else if (state.rules.length === 0) {
    rulesPanel = (
      <div className="panel">
        <EmptyState
          icon="zap"
          title="No rules yet"
          text="A rule does something by itself when something happens, such as a chat message when a big donation arrives."
          action={<Button label="New rule" icon="plus" size="sm" onClick={newRule} />}
        />
      </div>
    );
  } else {
    const views = state.rules;
    rulesCount = `${countText(views.length)} · ${countText(views.filter((v) => v.rule.enabled).length)} on`;
    rulesPanel = <YourRules views={views} labels={labels} reload={reload} onDelete={(view) => void removeRule(view)} />;
  }

  return (
    <section className="cmd-page auto-page" aria-labelledby="automation-title" data-stale={stale}>
      <PageHeader
        title="Automation"
        headingId="automation-title"
        lead="Things ShowSteward does by itself: messages on a timer, and your own rules for when something happens."
      />
      <div className="auto-cols">
        <section className="sec auto-timers" aria-labelledby={`${ids}-timers`} data-folded={timersOpenNow ? undefined : "true"}>
          <div className="sec-head auto-timers-head">
            <h2 id={`${ids}-timers`}>
              <Icon name="clock" size="sm" />
              <span>Timers</span>
            </h2>
            <span className="small muted auto-head-count">{timersHead}</span>
            <Button ref={newTimer} label="New timer" icon="plus" size="sm" data-focus-key="new-timer" disabled={atLimit} onClick={() => openTimer(null)} />
            {foldable && (
              <button
                className="btn ghost sm"
                type="button"
                aria-expanded={timersOpenNow}
                aria-controls={`${ids}-timer-list`}
                data-focus-key="timers-fold"
                onClick={() => setTimersShown(!timersOpenNow)}
              >
                <span>{timersOpenNow ? "Hide" : "Show"}</span>
                <Icon name={timersOpenNow ? "up" : "down"} size="sm" />
              </button>
            )}
          </div>
          <div role="status">{problem}</div>
          <div id={`${ids}-timer-list`} hidden={!timersOpenNow}>
            <div className="panel">{panel}</div>
            {note && <p className="small dim">{note}</p>}
          </div>
        </section>
        <section className="sec cmd-rules" aria-labelledby={`${ids}-rules`}>
          <div className="sec-head cmd-rules-head">
            <h2 id={`${ids}-rules`}>Your rules</h2>
            <span className="small muted auto-head-count">{rulesCount}</span>
            <MenuButton
              label="Templates"
              heading="Templates"
              align="right"
              trigger={
                <button className="btn sm" type="button" data-focus-key="rule-templates">
                  <span>Start from a template</span>
                  <Icon name="down" size="sm" />
                </button>
              }
              items={() =>
                RULE_TEMPLATES.map((t) => ({ label: t.label, icon: t.icon, onSelect: () => void openRuleEditor(bridge.windows, templateRoute(t.id)) }))
              }
            />
            <Button ref={newRuleButton} label="New rule" icon="plus" variant="primary" size="sm" data-focus-key="new-rule" onClick={newRule} />
          </div>
          <p className="muted small">
            A rule has Triggers (when it runs), Checks (only if) and Actions (what it does). Alerts and commands are rules too; these are the extra ones you
            have made. They run in this order.
          </p>
          {rulesPanel}
        </section>
      </div>
      {editing && ready.current && (
        <TimerDialog timer={editing.timer} limits={ready.current.limits} reload={reload} newTimer={() => newTimer.current} onDone={() => setEditing(null)} />
      )}
      {confirmDialog}
    </section>
  );
}
