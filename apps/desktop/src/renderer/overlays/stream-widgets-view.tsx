/**
 * S-O03's settings for the event list (S-O12), the emote wall (S-O14) and Top of the stream (S-O15),
 * shown by widget-settings.tsx for those widgets. Each change saves at once through `save`
 * (`overlayWidgets.setProps`), as on every other widget.
 *
 * Their previews run the real overlay player on a small canvas holding just the widget:
 *   Event list         the real list (`streamWidgets.state`, again on settings.changed "overlay-events"),
 *                      or the mock-up's samples before the first event; "Add a sample event" adds one
 *                      to the preview only.
 *   Emote wall         the real chat of the last minute (`chat.log`), and "Try a combo". The window
 *                      cannot load Twitch's emote pictures, so emotes show as name tiles here.
 *   Top of the stream  the real tops (`streamWidgets.state`, again on settings.changed "stream-tops").
 *                      "Start again now" asks first, then can be undone from the toast for 10 seconds.
 */
import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactElement } from "react";
import {
  EMOTE_WALL_LIMITS,
  EVENT_LIST_KIND_NAMES,
  EVENT_LIST_KINDS,
  EVENT_LIST_LIMITS,
  STREAM_TOP_KINDS,
  STREAM_TOP_LIMITS,
  STREAM_TOP_NAMES,
  type ChatPanelEntry,
  type EventListItem,
  type EventListKind,
  type PlayerTheme,
  type PlayerWidget,
  type StreamTopKind,
  type StreamWidgetsState,
} from "@showsteward/protocol";
import {
  EMOTE_WALL_DEFAULTS,
  EVENT_LIST_DEFAULTS,
  parseEmoteWallProps,
  parseEventListProps,
  parseStreamTopsProps,
  STREAM_TOPS_DEFAULTS,
} from "@showsteward/player";
import { Button, Chip, Icon, Segmented, SettingRow, Switch, useConfirm, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import { failureText } from "../commands/commands-format.js";
import { createPlaces } from "../shell/put-back.js";
import type { PreviewPlayer } from "./preview-player.js";
import {
  addRow,
  changeRowKind,
  comboEvent,
  EVENT_KIND_ICONS,
  moveRow,
  putBackRow,
  recentChatEvents,
  SAMPLE_EVENTS,
  sampleEvent,
  sampleEventToast,
  startAgainWords,
  startedWords,
  TOP_KIND_ICONS,
  topRowsOf,
  widgetPreviewState,
  type TopRow,
  whyRowStaysOut,
} from "./stream-widgets-format.js";
import { ChoiceRow, Help, SliderRow, TextRow, useCommitOnLeave } from "./widget-rows.js";

type Props = Record<string, unknown>;
type Save = (patch: Props) => Promise<boolean>;

/** A number with − and + buttons (S-O12 "Events shown", S-O14 "Per message" and "Starts at"). */
function StepperRow({
  title,
  help,
  value,
  min,
  max,
  unit,
  disabled,
  onChange,
}: {
  title: string;
  help: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  disabled: boolean;
  onChange: (value: number) => void;
}): ReactElement {
  return (
    <SettingRow
      title={title}
      text={help}
      control={(names) => (
        <>
          <div className="row ovs-stepper" role="group" aria-labelledby={names["aria-labelledby"]}>
            <Button label={`${title}: one fewer`} icon="min" iconOnly size="sm" disabled={disabled || value <= min} onClick={() => onChange(value - 1)} />
            <b className="num ovs-count" aria-live="polite">
              {value}
            </b>
            <Button label={`${title}: one more`} icon="plus" iconOnly size="sm" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} />
          </div>
          {unit && <span className="small muted">{unit}</span>}
        </>
      )}
    />
  );
}

// ---------------------------------------------------------------- the settings

/** The page's settings for one of the three widgets. */
export function StreamWidgetSettings({
  layoutId,
  widget,
  disabled,
  save,
}: {
  layoutId: string;
  widget: PlayerWidget;
  disabled: boolean;
  save: Save;
}): ReactElement | null {
  switch (widget.type) {
    case "event-list":
      return <EventListSettings props={widget.props} disabled={disabled} save={save} />;
    case "emote-wall":
      return <EmoteWallSettings props={widget.props} disabled={disabled} save={save} />;
    case "stream-tops":
      return <StreamTopsSettings layoutId={layoutId} id={widget.id} props={widget.props} disabled={disabled} save={save} />;
    default:
      return null;
  }
}

function EventListSettings({ props, disabled, save }: { props: Props; disabled: boolean; save: Save }): ReactElement {
  const parsed = parseEventListProps(props);
  const e = parsed.ok ? parsed.value : { ...EVENT_LIST_DEFAULTS, kinds: [...EVENT_LIST_KINDS] };
  const kinds: readonly EventListKind[] = e.kinds;
  return (
    <div className="col ovs-cards">
      <div className="card ovs-settings">
        <TextRow
          title="Title"
          uses="label"
          help="Small line above the list. Leave it empty to hide it"
          value={e.title}
          max={EVENT_LIST_LIMITS.title}
          disabled={disabled}
          onCommit={(title) => void save({ title })}
        />
        <StepperRow
          title="Events shown"
          help={`From ${EVENT_LIST_LIMITS.minShown} to ${EVENT_LIST_LIMITS.maxShown}`}
          value={e.count}
          min={EVENT_LIST_LIMITS.minShown}
          max={EVENT_LIST_LIMITS.maxShown}
          disabled={disabled}
          onChange={(count) => void save({ count })}
        />
        <ChoiceRow
          title="Newest"
          help="Where a new event appears"
          value={e.newest}
          choices={[
            { value: "top", label: "At the top" },
            { value: "bottom", label: "At the bottom" },
          ]}
          disabled={disabled}
          onChange={(newest) => void save({ newest })}
        />
        <SettingRow
          toggles
          title="Show amounts"
          text={<Help uses="amounts">Months, bits, raiders and money</Help>}
          control={(names) => <Switch {...names} on={e.amounts} disabled={disabled} onChange={(amounts) => void save({ amounts })} />}
        />
        <ChoiceRow
          title="After a restart"
          help="Keep the list, or start empty when you go live"
          value={e.startEmpty ? "empty" : "keep"}
          choices={[
            { value: "keep", label: "Keep the list" },
            { value: "empty", label: "Start empty" },
          ]}
          disabled={disabled}
          onChange={(v) => void save({ startEmpty: v === "empty" })}
        />
        <SliderRow
          title="Text size"
          uses="size"
          help="Measured on a 1080p canvas"
          value={e.fontSize}
          min={12}
          max={96}
          disabled={disabled}
          onCommit={(fontSize) => void save({ fontSize })}
        />
      </div>
      <div className="card ovs-settings ovs-kinds">
        <h2 className="ovs-cap">Kinds to show</h2>
        <div className="ovs-kind-grid">
          {EVENT_LIST_KINDS.map((kind) => (
            <KindRow
              key={kind}
              kind={kind}
              checked={kinds.includes(kind)}
              disabled={disabled}
              onChange={(on) => void save({ kinds: EVENT_LIST_KINDS.filter((k) => (k === kind ? on : kinds.includes(k))) })}
            />
          ))}
        </div>
        {kinds.length === 0 && <p className="small ovs-warn">Switch on at least one kind to show anything.</p>}
      </div>
    </div>
  );
}

function KindRow({
  kind,
  checked,
  disabled,
  onChange,
}: {
  kind: EventListKind;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}): ReactElement {
  return (
    <SettingRow
      toggles
      icon={EVENT_KIND_ICONS[kind]}
      title={EVENT_LIST_KIND_NAMES[kind]}
      control={(names) => <Switch {...names} on={checked} disabled={disabled} onChange={onChange} />}
    />
  );
}

/** S-O14's first row: the whole wall on or off, wherever it is. */
function EmoteWallSwitch({ props, disabled, save }: { props: Props; disabled: boolean; save: Save }): ReactElement {
  const on = props.on !== false;
  return (
    <div className="card ovs-settings">
      <SettingRow
        toggles
        title="Emote wall on or off"
        text={`${on ? "" : "Nothing floats on stream. Your settings are kept. "}A deck button, hotkey or rule can switch it during a stream.`}
        control={(names) => <Switch {...names} on={on} disabled={disabled} onChange={(next) => void save({ on: next })} />}
      />
    </div>
  );
}

function EmoteWallSettings({ props, disabled, save }: { props: Props; disabled: boolean; save: Save }): ReactElement {
  const parsed = parseEmoteWallProps(props);
  const w = parsed.ok ? parsed.value : EMOTE_WALL_DEFAULTS;
  const L = EMOTE_WALL_LIMITS;
  return (
    <>
      <EmoteWallSwitch props={props} disabled={disabled} save={save} />
      <div className={`col ovs-cards${w.on ? "" : " is-off"}`}>
        <div className="card ovs-settings">
          <SliderRow
            title="On screen at once"
            help="New ones wait for room, then are skipped"
            value={w.max}
            min={L.minOnScreen}
            max={L.maxOnScreen}
            icon="smile"
            unit=""
            disabled={disabled}
            onCommit={(max) => void save({ max })}
          />
          <StepperRow
            title="Per message"
            help="The most one message can add"
            value={w.perMessage}
            min={L.minPerMessage}
            max={L.maxPerMessage}
            disabled={disabled}
            onChange={(perMessage) => void save({ perMessage })}
          />
          <ChoiceRow
            title="Speed"
            help="How quickly they float up"
            value={w.speed}
            choices={[
              { value: "slow", label: "Slow" },
              { value: "normal", label: "Normal" },
              { value: "fast", label: "Fast" },
            ]}
            disabled={disabled}
            onChange={(speed) => void save({ speed })}
          />
          <SliderRow
            title="Size"
            uses="size"
            help="Measured on a 1080p canvas"
            value={w.size}
            min={L.minSize}
            max={L.maxSize}
            icon="expand"
            disabled={disabled}
            onCommit={(size) => void save({ size })}
          />
          <SettingRow
            toggles
            title="Emoji too"
            text="Shows emoji typed in chat as well as Twitch emotes"
            control={(names) => <Switch {...names} on={w.emoji} disabled={disabled} onChange={(emoji) => void save({ emoji })} />}
          />
        </div>
        <div className="card ovs-settings">
          <SettingRow
            toggles
            title="Combo burst"
            text="The same emote from several people bursts big in the middle"
            control={(names) => <Switch {...names} on={w.combo} disabled={disabled} onChange={(combo) => void save({ combo })} />}
          />
          <StepperRow
            title="Starts at"
            help={`Different people, within ${L.comboWindowMs / 1000} seconds`}
            value={w.comboAt}
            min={L.minComboAt}
            max={L.maxComboAt}
            unit="people"
            disabled={disabled || !w.combo}
            onChange={(comboAt) => void save({ comboAt })}
          />
          <SettingRow
            toggles
            title="Combo label"
            text={<Help uses="label">“creepHug ×8” under the burst, in your theme's look</Help>}
            control={(names) => <Switch {...names} on={w.comboLabel} disabled={disabled || !w.combo} onChange={(comboLabel) => void save({ comboLabel })} />}
          />
        </div>
      </div>
    </>
  );
}

function StreamTopsSettings({
  layoutId,
  id,
  props,
  disabled,
  save,
}: {
  layoutId: string;
  id: string;
  props: Props;
  disabled: boolean;
  save: Save;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const parsed = parseStreamTopsProps(props);
  const t = parsed.ok
    ? parsed.value
    : { title: STREAM_TOPS_DEFAULTS.title, emptyText: STREAM_TOPS_DEFAULTS.emptyText, emptyRows: "show" as const, amounts: true };
  const rows = topRowsOf(props.rows);
  const tops = useStreamWidgetsState();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const [emptyDraft, setEmptyDraft] = useState(t.emptyText);
  useEffect(() => setEmptyDraft(t.emptyText), [t.emptyText]);
  useCommitOnLeave(() => emptyDraft !== t.emptyText && void save({ emptyText: emptyDraft }));

  const saveRows = (next: readonly TopRow[]): Promise<boolean> => save({ rows: next.map((r) => ({ kind: r.kind, label: r.label })) });
  const [places] = useState(createPlaces);
  const putBack = async (row: TopRow, order: readonly string[]): Promise<void> => {
    let why: string | null;
    try {
      // The rows there are now, not when it was removed: others may have been changed, added or moved since.
      const { layout } = await bridge.request("overlayLayout.get", { layout: layoutId });
      const widget = layout.widgets.find((w) => w.id === id);
      const now = topRowsOf(widget?.props.rows);
      why = widget ? whyRowStaysOut(now, row) : "This widget has been removed since.";
      if (why === null) return void (await saveRows(putBackRow(now, row, order)));
    } catch (err) {
      why = failureText(err, "change");
    }
    toaster.show({ kind: "problem", title: "The row was not brought back", text: why });
  };
  const remove = (index: number): void => {
    const row = rows[index]!;
    const order = places.order(rows.map((r) => r.kind));
    void saveRows(rows.filter((_, i) => i !== index)).then((saved) => {
      if (saved) toaster.show({ kind: "done", title: "Row removed. Undo brings it back.", action: { label: "Undo", run: () => void putBack(row, order) } });
    });
  };

  const startAgain = async (): Promise<void> => {
    const ok = await confirm({
      title: "Start the tops again now?",
      body: startAgainWords(rows.length, t.emptyText || STREAM_TOPS_DEFAULTS.emptyText),
      confirmLabel: "Start again",
      cancelLabel: "Keep them",
      tone: "primary",
    });
    if (!ok) return;
    try {
      tops.set(await bridge.request("streamWidgets.resetTops", {}));
      toaster.show({
        kind: "done",
        title: "Tops started again. Undo puts them back.",
        lifetimeMs: 10_000,
        action: {
          label: "Undo",
          run: () =>
            void bridge.request("streamWidgets.undoResetTops", {}).then(
              (back) => tops.set(back),
              (err: unknown) => toaster.show({ kind: "problem", title: "The tops were not put back", text: failureText(err, "change") }),
            ),
        },
      });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The tops did not start again", text: failureText(err, "change") });
    }
  };

  return (
    <div className="col ovs-cards">
      <div className="card ovs-settings ovs-rows">
        <div className="row">
          <h2 className="ovs-cap grow">Rows</h2>
          <span className="small muted">Up to three. Drag to change the order, or press Alt+Up and Alt+Down</span>
        </div>
        <TopRows rows={rows} disabled={disabled} onChange={(next) => void saveRows(next)} onRemove={remove} />
        <div className="row ovs-addrow">
          <Button
            label="Add a row"
            icon="plus"
            size="sm"
            disabled={disabled || rows.length >= STREAM_TOP_LIMITS.rows}
            onClick={() => void saveRows(addRow(rows))}
          />
          {rows.length >= STREAM_TOP_LIMITS.rows && <span className="small muted">Three rows is the most</span>}
          {rows.length === 0 && <span className="small ovs-warn">Add a row to show anything.</span>}
        </div>
      </div>
      <div className="card ovs-settings">
        <TextRow
          title="Title"
          uses="label"
          help="Leave it empty to hide it"
          value={t.title}
          max={STREAM_TOP_LIMITS.title}
          disabled={disabled}
          onCommit={(title) => void save({ title })}
        />
        <SettingRow
          title="Before anyone"
          text={<Help uses="empty">What an empty row says</Help>}
          control={(names) => (
            <>
              <input
                className="input ovs-empty-in"
                {...names}
                value={emptyDraft}
                maxLength={STREAM_TOP_LIMITS.emptyText}
                disabled={disabled}
                onChange={(e) => setEmptyDraft(e.currentTarget.value)}
                onBlur={() => emptyDraft !== t.emptyText && void save({ emptyText: emptyDraft })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && emptyDraft !== t.emptyText) void save({ emptyText: emptyDraft });
                }}
              />
              <Segmented
                label="Empty rows"
                value={t.emptyRows === "hide" ? 1 : 0}
                options={[
                  { label: "Show it", disabled },
                  { label: "Hide the row", disabled },
                ]}
                onChange={(i) => void save({ emptyRows: i === 1 ? "hide" : "show" })}
              />
            </>
          )}
        />
        <SettingRow
          toggles
          title="Show amounts"
          text={<Help uses="amounts">Bits, subs, money and raiders</Help>}
          control={(names) => <Switch {...names} on={t.amounts} disabled={disabled} onChange={(amounts) => void save({ amounts })} />}
        />
        <SettingRow
          title="Starts again"
          text={startedWords(tops.state?.tops.startedAt ?? null, now, (at) => timeOfDay(at))}
          control={<Button label="Start again now" icon="refresh" size="sm" disabled={disabled || tops.state === null} onClick={() => void startAgain()} />}
        />
      </div>
      {confirmDialog}
    </div>
  );
}

/** S-O15's rows: which kind each shows and its label; drag, or Alt+Up and Alt+Down, to reorder. */
function TopRows({
  rows,
  disabled,
  onChange,
  onRemove,
}: {
  rows: readonly TopRow[];
  disabled: boolean;
  onChange: (rows: TopRow[]) => void;
  onRemove: (index: number) => void;
}): ReactElement {
  const dragging = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const onKeyDown = (index: number) => (e: KeyboardEvent<HTMLElement>) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    onChange(moveRow(rows, index, e.key === "ArrowUp" ? -1 : 1));
  };
  const drop = (index: number) => (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    const from = dragging.current;
    dragging.current = null;
    setOver(null);
    if (from === null || from === index) return;
    const next = [...rows];
    const [moved] = next.splice(from, 1);
    next.splice(index, 0, moved!);
    onChange(next);
  };
  return (
    <div className="ovs-rowpicks" role="list" aria-label="Rows">
      <div className="ovs-rowpick ovs-rowhead" aria-hidden="true">
        <span />
        <span />
        <span className="small dim">Shows</span>
        <span className="small dim">Label on stream</span>
        <span />
      </div>
      {rows.map((row, i) => (
        <div
          key={row.kind}
          role="listitem"
          className={`ovs-rowpick${over === i ? " is-over" : ""}`}
          draggable={!disabled}
          onDragStart={(e) => {
            dragging.current = i;
            e.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(e) => {
            if (dragging.current === null) return;
            e.preventDefault();
            setOver(i);
          }}
          onDragLeave={() => setOver((o) => (o === i ? null : o))}
          onDrop={drop(i)}
          onKeyDown={onKeyDown(i)}
        >
          <Icon name="grip" size="sm" className="dim ovs-grip" />
          <Icon name={TOP_KIND_ICONS[row.kind]} size="sm" />
          <select
            className="select"
            aria-label={`Row ${i + 1} shows`}
            value={row.kind}
            disabled={disabled}
            onChange={(e) => onChange(changeRowKind(rows, i, e.currentTarget.value as StreamTopKind))}
          >
            {STREAM_TOP_KINDS.map((kind) => (
              <option key={kind} value={kind} disabled={kind !== row.kind && rows.some((r) => r.kind === kind)}>
                {STREAM_TOP_NAMES[kind]}
              </option>
            ))}
          </select>
          <RowLabel row={row} disabled={disabled} onCommit={(label) => onChange(rows.map((r, j) => (j === i ? { ...r, label } : r)))} index={i} />
          <Button
            label={`Remove row ${i + 1}`}
            icon="x"
            iconOnly
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => onRemove(i)}
            title="Remove this row"
          />
        </div>
      ))}
    </div>
  );
}

function RowLabel({ row, index, disabled, onCommit }: { row: TopRow; index: number; disabled: boolean; onCommit: (label: string) => void }): ReactElement {
  const [draft, setDraft] = useState(row.label);
  useEffect(() => setDraft(row.label), [row.label]);
  const commit = (): void => {
    const label = draft.trim() || STREAM_TOP_NAMES[row.kind];
    setDraft(label);
    if (label !== row.label) onCommit(label);
  };
  useCommitOnLeave(() => draft !== row.label && commit());
  return (
    <input
      className="input"
      aria-label={`Row ${index + 1}: label on stream`}
      value={draft}
      maxLength={STREAM_TOP_LIMITS.label}
      disabled={disabled}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
      }}
    />
  );
}

// ---------------------------------------------------------------- the event list's and the tops' state

/** `streamWidgets.state`, again whenever the event list or the tops change. */
function useStreamWidgetsState(): { state: StreamWidgetsState | null; set: (s: StreamWidgetsState) => void } {
  const bridge = useBridge();
  const [state, setState] = useState<StreamWidgetsState | null>(null);
  useEffect(() => {
    let live = true;
    const load = (): void =>
      void bridge.request("streamWidgets.state", {}).then(
        (s) => live && setState(s),
        () => undefined,
      );
    load();
    const stop = bridge.subscribe("settings.changed", ({ area }) => {
      if (area === "overlay-events" || area === "stream-tops") load();
    });
    return () => {
      live = false;
      stop();
    };
  }, [bridge]);
  return { state, set: setState };
}

// ---------------------------------------------------------------- the live preview

type PlayerModule = { mountPreview: (host: HTMLElement) => PreviewPlayer };
let loading: Promise<PlayerModule> | null = null;
const loadPlayer = (): Promise<PlayerModule> => (loading ??= import("./preview-player.js"));

/** Combo: one person every this many ms. */
const COMBO_GAP_MS = 250;

/** The three pages' live preview: the real player, with this widget only. */
export function StreamWidgetPreview({
  widget,
  theme,
  themeName,
  widgets,
}: {
  widget: PlayerWidget;
  theme: PlayerTheme;
  themeName: string;
  /** Every widget of the layout: the emote wall leaves out what the chat boxes hide. */
  widgets: readonly PlayerWidget[];
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<PreviewPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const data = useStreamWidgetsState();
  const [added, setAdded] = useState<EventListItem[]>([]);
  const comboRun = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const fed = useRef(new Set<string>());
  const kind = widget.type;
  const on = widget.props.on !== false;

  useEffect(() => {
    let live = true;
    void loadPlayer().then(
      (m) => {
        if (!live || !host.current) return;
        preview.current = m.mountPreview(host.current);
        setReady(true);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the timers as they are when it closes
      timers.current.forEach(clearTimeout);
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);

  // A new widget on the same page starts again.
  useEffect(() => {
    setAdded([]);
    fed.current.clear();
  }, [widget.id]);

  const real = data.state?.events ?? [];
  const events = [...added, ...(real.length > 0 ? real : SAMPLE_EVENTS)];
  const hiddenNames = [
    ...new Set(
      widgets.flatMap((w) =>
        w.type === "chat" && Array.isArray(w.props.hiddenNames)
          ? (w.props.hiddenNames as unknown[]).filter((n): n is string => typeof n === "string").map((n) => n.toLowerCase())
          : [],
      ),
    ),
  ];
  const filled: Props =
    kind === "event-list" ? { events } : kind === "stream-tops" ? { leaders: data.state?.tops.leaders ?? {} } : kind === "emote-wall" ? { hiddenNames } : {};
  const stateKey = JSON.stringify([widget, theme, filled]);

  useEffect(() => {
    if (!ready || !preview.current) return;
    const shown = preview.current.player.applyState(widgetPreviewState(widget, theme, filled));
    setFailed(!shown.ok);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything the state is made from
  }, [ready, stateKey]);

  // The emote wall: the real chat of the last minute, then each new line.
  const feed = useCallback((entries: readonly ChatPanelEntry[]): void => {
    const player = preview.current?.player;
    if (!player) return;
    const now = Date.now();
    for (const event of recentChatEvents(entries, now, fed.current)) player.emit(event);
    for (const e of entries) fed.current.add(e.key);
  }, []);
  useEffect(() => {
    if (kind !== "emote-wall" || !ready) return;
    return bridge.subscribe("chat.log", (change) => feed(change.entries));
  }, [bridge, kind, ready, feed]);

  const tryCombo = (): void => {
    const run = ++comboRun.current;
    for (let i = 0; i < 8; i++) timers.current.push(setTimeout(() => preview.current?.player.emit(comboEvent(i, run, Date.now())), i * COMBO_GAP_MS));
    toaster.show({ kind: "done", title: "A combo of 8 played in the preview" });
  };
  const addSample = (): void => {
    const n = added.length;
    setAdded((now) => [sampleEvent(n, Date.now()), ...now].slice(0, EVENT_LIST_LIMITS.maxShown));
    toaster.show({ kind: "done", title: sampleEventToast(n, widget.props.newest === "bottom" ? "bottom" : "top") });
  };

  const note =
    kind === "event-list"
      ? real.length > 0
        ? "This is your real list. Changes show here and in OBS straight away. Test events never join the list."
        : "Nothing has joined your list yet, so these are sample events. Test events never join the list."
      : kind === "emote-wall"
        ? "Emotes from your real chat in the last minute. Commands and the bots hidden from chat on stream are left out. Here emotes show as name tiles; OBS shows the pictures."
        : "These are your real tops for this stream. Changes show here and in OBS straight away.";

  return (
    <div className="col ovs-live">
      <div className="row">
        <h3 className="ovs-cap">Live preview</h3>
        <Chip tone="accent">
          <>{themeName}</>
        </Chip>
        <span className="spacer" />
        {kind === "event-list" && <Button label="Add a sample event" icon="plus" size="sm" disabled={!ready} onClick={addSample} />}
        {kind === "emote-wall" && <Button label="Try a combo" icon="sparkle" size="sm" disabled={!ready || !on} onClick={tryCombo} />}
      </div>
      <div className="stage game ovs-player-stage" role="img" aria-label={`${themeName} preview`}>
        <div className="op-player" ref={host} />
        {kind === "emote-wall" && !on && <span className="state-note">Off: nothing on stream</span>}
        {failed && (
          <p className="op-note" role="status">
            The preview could not start. Close the Studio and open it again.
          </p>
        )}
      </div>
      <p className="small muted" role="status">
        {note}
      </p>
      {kind === "stream-tops" && (
        <div className="card ovs-usetext">
          <div className="row top">
            <Icon name="type" size="sm" />
            <div className="grow small">
              <b>Use them in text</b>
              <div className="muted">
                <code>{"{top_cheerer}"}</code>, <code>{"{top_gifter}"}</code> and <code>{"{top_donation}"}</code> work in text widgets and command replies, for
                example <code>!tops</code>. Each gives the name and amount, or nothing yet.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
