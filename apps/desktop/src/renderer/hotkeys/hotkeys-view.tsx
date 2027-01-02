/**
 * S-20 Hotkeys (Studio, App): keyboard shortcuts for things done mid-stream, working while another
 * program has focus (roadmap 11.2). The rows come from the Core (`hotkeys.state`): the starting set
 * in the mock-up's groups (Panic button, Alerts, Music, Commands and effects, Windows), rows added for a command,
 * effect, rule or anything else from the action list, and counters' rows (S-28 sets those too).
 *
 * Click a shortcut, Change or Set, then press the keys. Each row says whether it works: Working,
 * Taken by another program (with the banner, its Change it and Try again), Same as another row (both
 * would run), or Not set. "Reset all" asks, then puts the starting set back.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { remoteAction, type HotkeyRow, type HotkeysState } from "@showsteward/protocol";
import { autofocus, Banner, Button, Dialog, Icon, PageColumns, PageHeader, Switch, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { hotkeyPressText, PANIC_ROUTE } from "../panic/panic-format.js";
import { KeyCapture, KeyCaps, Shortcut, StatusChip, useCapture, useHotkeys, type CaptureTarget } from "./hotkey-parts.js";
import {
  addChoices,
  hotkeyGroups,
  MEDIA_BUTTONS,
  needsChange,
  pairedCaps,
  readPot,
  systemName,
  takenBanner,
  wordsOfKeys,
  type AddChoice,
  type HotkeyLine,
} from "./hotkeys-format.js";

export function HotkeysView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useHotkeys();
  const capture = useCapture();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const offline = connection !== "connected";

  const problem = (title: string, err: unknown): void => {
    toaster.show({ kind: "problem", title, text: failureText(err, "change") });
  };

  const setKeys = async (id: string, keys: string | null): Promise<void> => {
    await bridge.request("hotkeys.set", { id, keys });
  };

  /** Capture for one row; a paired row's Change does up, then down. */
  const targetFor = (row: HotkeyRow, then?: CaptureTarget): CaptureTarget => ({
    key: row.id,
    name: row.label,
    save: (keys) => setKeys(row.id, keys),
    ...(then ? { then } : {}),
  });

  const clear = async (rows: readonly HotkeyRow[]): Promise<void> => {
    try {
      for (const row of rows) await bridge.request(row.starting ? "hotkeys.set" : "hotkeys.remove", row.starting ? { id: row.id, keys: null } : { id: row.id });
    } catch (err) {
      problem("Could not clear that hotkey", err);
    }
  };

  const resetAll = async (): Promise<void> => {
    const ok = await confirm({
      title: "Reset every hotkey?",
      body: "The starting set comes back with its own keys. Hotkeys you added go, and so do the keys you changed.",
      confirmLabel: "Reset all",
      tone: "danger",
    });
    if (!ok) return;
    setBusy("reset");
    try {
      await bridge.request("hotkeys.reset", {});
      toaster.show({ kind: "done", title: "Hotkeys reset to the starting set" });
    } catch (err) {
      problem("Could not reset the hotkeys", err);
    } finally {
      setBusy(null);
    }
  };

  const tryAgain = async (keys: string): Promise<void> => {
    setBusy("retry");
    try {
      await bridge.request("hotkeys.retry", {});
      // The window process registers everything again and says how it went; give it a moment.
      await new Promise((r) => window.setTimeout(r, 700));
      const fresh = await bridge.request("hotkeys.get", {});
      const still = fresh.rows.some((r) => r.keys === keys && r.status === "taken");
      toaster.show(still ? { kind: "warning", title: "Still taken by another program" } : { kind: "done", title: "That shortcut works now" });
    } catch (err) {
      problem("Could not try again", err);
    } finally {
      setBusy(null);
    }
  };

  const setMediaKeys = (on: boolean): void => {
    void bridge.request("hotkeys.setMediaKeys", { on }).catch((err: unknown) => problem("Could not change the media buttons", err));
  };

  const added = async (choice: AddChoice): Promise<void> => {
    try {
      const { id, state: next } = await bridge.request("hotkeys.add", { action: choice.action, input: choice.input });
      const row = next.rows.find((r) => r.id === id);
      if (row) capture.start(targetFor(row));
    } catch (err) {
      problem("Could not add that hotkey", err);
    }
  };

  const banner = state ? takenBanner(state, systemName(navigator.userAgent)) : null;

  return (
    <div className="hk-page">
      <PageHeader
        title="Hotkeys"
        headingId="hotkeys-title"
        lead="Keyboard shortcuts for the things you do mid-stream. Click a shortcut, then press the keys you want."
        actions={<Button label="Reset all" variant="ghost" size="sm" busy={busy === "reset"} disabled={offline || !state} onClick={() => void resetAll()} />}
      />

      <PageColumns className="hk-cols">
        <Banner
          tone="info"
          icon="keyboard"
          className="hk-banner"
          title="These work when ShowSteward is in the background"
          text="You can be in your game, in OBS or anywhere else. Pick combinations your game doesn't use; Ctrl + Alt with a letter is usually safe."
        />
        <div role="status" aria-live="polite">
          {state?.host.running && !state.host.available && (
            <Banner
              tone="warn"
              className="hk-banner"
              title="Hotkeys can't work on this system"
              text="It doesn't let programs have keyboard shortcuts that work in the background. Your hotkeys are kept, and work again on a system that allows them."
            />
          )}
          {banner && (
            <Banner
              tone="warn"
              className="hk-banner"
              title={banner.title}
              text={banner.text}
              asWritten
              actions={
                <>
                  <Button label="Change it" size="sm" disabled={offline} onClick={() => capture.start(targetFor(banner.first))} />
                  <Button
                    label="Try again"
                    variant="ghost"
                    size="sm"
                    busy={busy === "retry"}
                    disabled={offline}
                    onClick={() => void tryAgain(banner.first.keys!)}
                  />
                </>
              }
            />
          )}
        </div>

        {state === null ? (
          <div className="panel">
            <p className="panel-body dim">{offline ? "Waiting for ShowSteward's background service…" : "Loading…"}</p>
          </div>
        ) : (
          hotkeyGroups(state).map((group, i) => (
            <div className="panel hk-part" key={group.id}>
              <table className="table hk-table" aria-label={group.label}>
                <colgroup>
                  <col />
                  <col className="hk-col-keys" />
                  <col className="hk-col-status" />
                  <col className="hk-col-acts" />
                </colgroup>
                <thead className={i === 0 ? undefined : "sr-only"}>
                  <tr>
                    <th>Action</th>
                    <th>Shortcut</th>
                    <th>Status</th>
                    <th>
                      <span className="sr-only">Change or clear</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {group.lines.map((line) => (
                    <Line
                      key={line.kind === "row" ? line.key : line.kind === "group" ? `g-${line.group}` : line.kind}
                      line={line}
                      state={state}
                      capturing={capture.target?.key ?? null}
                      captureTarget={capture.target}
                      offline={offline}
                      onCapture={capture.start}
                      onCaptureDone={(next) => (next ? capture.start(next) : capture.stop())}
                      targetFor={targetFor}
                      onClear={(rows) => void clear(rows)}
                      onMediaKeys={setMediaKeys}
                      onAdd={() => setAdding(true)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ))
        )}
        <p className="small dim hk-foot">
          ShowSteward can tell when {systemName(navigator.userAgent)} refuses a shortcut, but not which program has it. Two ShowSteward actions on the same keys
          would both run, so we flag that too. Alt Gr counts as Ctrl + Alt, so a letter you type with Alt Gr can set off a hotkey on the same keys.
        </p>
      </PageColumns>
      {confirmDialog}
      {adding && state && (
        <AddDialog
          rows={state.rows}
          onDone={(choice) => {
            setAdding(false);
            if (choice) void added(choice);
          }}
        />
      )}
    </div>
  );
}

interface LineProps {
  line: HotkeyLine;
  state: HotkeysState;
  capturing: string | null;
  captureTarget: CaptureTarget | null;
  offline: boolean;
  onCapture: (target: CaptureTarget) => void;
  onCaptureDone: (next: CaptureTarget | null) => void;
  targetFor: (row: HotkeyRow, then?: CaptureTarget) => CaptureTarget;
  onClear: (rows: readonly HotkeyRow[]) => void;
  onMediaKeys: (on: boolean) => void;
  onAdd: () => void;
}

function Line({ line, capturing, captureTarget, offline, onCapture, onCaptureDone, targetFor, onClear, onMediaKeys, onAdd }: LineProps): ReactElement {
  const ids = useId();
  switch (line.kind) {
    case "group":
      return (
        <tr className="hk-group">
          <td colSpan={4}>
            <h2 className="hk-group-title">{line.label}</h2>
          </td>
        </tr>
      );
    case "media":
      return (
        <tr>
          <td>
            <b id={`${ids}-media`}>{MEDIA_BUTTONS.title}</b>
            <div className="small muted" id={`${ids}-media-help`}>
              {MEDIA_BUTTONS.text}
            </div>
          </td>
          <td colSpan={2} />
          <td>
            <div className="row end">
              <Switch on={line.on} disabled={offline} aria-labelledby={`${ids}-media`} aria-describedby={`${ids}-media-help`} onChange={onMediaKeys} />
            </div>
          </td>
        </tr>
      );
    case "add":
      return (
        <tr>
          <td colSpan={4}>
            <Button label="Add a hotkey for a command, effect or rule" variant="ghost" size="sm" icon="plus" disabled={offline} onClick={onAdd} />
          </td>
        </tr>
      );
    case "row":
      return (
        <HotkeyRowLine
          line={line}
          capturing={capturing}
          captureTarget={captureTarget}
          offline={offline}
          onCapture={onCapture}
          onCaptureDone={onCaptureDone}
          targetFor={targetFor}
          onClear={onClear}
        />
      );
  }
}

function HotkeyRowLine({
  line,
  capturing,
  captureTarget,
  offline,
  onCapture,
  onCaptureDone,
  targetFor,
  onClear,
}: Omit<LineProps, "line" | "state" | "onMediaKeys" | "onAdd"> & { line: Extract<HotkeyLine, { kind: "row" }> }): ReactElement {
  const [first, second] = line.rows;
  const row = first!;
  const set = line.rows.some((r) => r.keys !== null);
  const warn = needsChange(line.status);
  const capturingHere = captureTarget !== null && line.rows.some((r) => r.id === capturing);
  // The paired row's Change does up, then down; each half's caps capture that half alone.
  const whole = second ? targetFor(row, targetFor(second)) : targetFor(row);
  const missing = line.rows.some((r) => r.missing);

  return (
    <tr className={capturingHere ? "hk-row hk-capturing" : "hk-row"}>
      <td>
        <b>{line.label}</b>
        {row.action === "panic.press" && <PanicPresses />}
        {missing && <div className="small muted">What this ran has been deleted, so it does nothing. Clear it, or add a new one.</div>}
      </td>
      <td>
        {capturingHere ? (
          <KeyCapture key={captureTarget.key} target={captureTarget} onDone={onCaptureDone} />
        ) : second ? (
          <PairedShortcut up={row} down={second} warn={warn} disabled={offline} onCapture={(r) => onCapture(targetFor(r))} />
        ) : (
          <ShortcutButton row={row} warn={warn} disabled={offline} onCapture={() => onCapture(whole)} />
        )}
      </td>
      <td>
        <StatusChip status={line.status} sameAs={line.sameAs} />
      </td>
      <td>
        <div className="row end">
          <Button
            label={set ? "Change" : "Set"}
            variant={warn ? undefined : "ghost"}
            size="sm"
            disabled={offline || capturingHere}
            aria-label={`${set ? "Change" : "Set"} the hotkey for ${line.label}`}
            onClick={() => onCapture(whole)}
          />
          {(set || !row.starting) && (
            <Button
              label={set ? `Clear the hotkey for ${line.label}` : `Remove the hotkey for ${line.label}`}
              asWritten
              title={set ? "Clear" : "Remove"}
              icon="x"
              iconOnly
              variant="ghost"
              size="sm"
              disabled={offline}
              onClick={() => onClear(line.rows)}
            />
          )}
        </div>
      </td>
    </tr>
  );
}

/** "Press twice within 2 seconds (change)": how the panic button's hotkey is pressed is set on S-33. */
function PanicPresses(): ReactElement | null {
  const settings = useTopic("panic.state")?.settings;
  if (!settings) return null;
  return (
    <div className="small muted">
      {hotkeyPressText(settings.hotkey)} (
      <a href={PANIC_ROUTE} aria-label="Change how the panic button's hotkey is pressed">
        change
      </a>
      )
    </div>
  );
}

/** The shortcut, as a button: clicking it starts "press the keys". */
function ShortcutButton({ row, warn, disabled, onCapture }: { row: HotkeyRow; warn: boolean; disabled: boolean; onCapture: () => void }): ReactElement {
  return (
    <button
      type="button"
      className="hk-shortcut"
      disabled={disabled}
      aria-label={`${row.label}: ${row.keys === null ? "not set" : wordsOfKeys(row.keys)}. Press to change.`}
      onClick={onCapture}
    >
      <Shortcut keys={row.keys} warn={warn} />
    </button>
  );
}

/** "Ctrl Alt ↑ / ↓": the shared keys once, then each half; each half can be changed alone. */
function PairedShortcut({
  up,
  down,
  warn,
  disabled,
  onCapture,
}: {
  up: HotkeyRow;
  down: HotkeyRow;
  warn: boolean;
  disabled: boolean;
  onCapture: (row: HotkeyRow) => void;
}): ReactElement {
  const caps = pairedCaps(up.keys, down.keys);
  const half = (row: HotkeyRow, own: string[] | null): ReactElement => (
    <button
      type="button"
      className="hk-shortcut"
      disabled={disabled}
      aria-label={`${row.label}: ${row.keys === null ? "not set" : wordsOfKeys(row.keys)}. Press to change.`}
      onClick={() => onCapture(row)}
    >
      {own === null ? <span className="dim">Not set</span> : <KeyCaps caps={own} warn={warn && row.status !== "working"} />}
    </button>
  );
  return (
    <span className="hk-paired">
      {caps.shared.length > 0 && <KeyCaps caps={caps.shared} warn={warn && (up.status !== "working" || down.status !== "working")} />}
      {half(up, caps.first)}
      <span className="dim">/</span>
      {half(down, caps.second)}
    </span>
  );
}

/** "Add a hotkey": what it should do, then the keys. */
function AddDialog({ rows, onDone }: { rows: readonly HotkeyRow[]; onDone: (choice: AddChoice | null) => void }): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const result = useRef<AddChoice | null>(null);
  const [groups, setGroups] = useState<ReturnType<typeof addChoices> | null>(null);
  const [failed, setFailed] = useState(false);
  const [value, setValue] = useState("");
  // Decision 68: a Coins raffle's hotkey can carry its own pot; empty is the raffle's own.
  const [pot, setPot] = useState("");
  useEffect(() => {
    let live = true;
    bridge
      .request("remote.choices", {})
      .then((choices) => {
        if (live) setGroups(addChoices(choices, rows));
      })
      .catch(() => {
        if (!live) return;
        setGroups(addChoices(null, rows));
        setFailed(true);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the rows when it opened are enough: the dialog is short-lived
  }, [bridge]);
  const all = groups?.flatMap((g) => g.options) ?? [];
  const chosen = all.find((o) => o.value === value) ?? null;
  const potInfo = chosen?.action === "giveaways.raffle" ? remoteAction("giveaways.raffle")?.value : undefined;
  const potRead = potInfo ? readPot(pot, potInfo.min, potInfo.max) : null;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!chosen || (potRead && "problem" in potRead)) return;
    result.current = potRead && "value" in potRead && potRead.value !== undefined ? { ...chosen, input: { ...chosen.input, value: potRead.value } } : chosen;
    dialog.current?.close("confirm");
  };
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} describedBy={`${id}-lead`} onClose={() => onDone(result.current)}>
      <form className="col hk-add" onSubmit={submit}>
        <h2 id={`${id}-title`}>Add a hotkey</h2>
        <p id={`${id}-lead`}>Choose what it does, then press the keys you want.</p>
        <div className="field">
          <label htmlFor={`${id}-what`}>What should it do?</label>
          <select id={`${id}-what`} ref={autofocus} className="select" value={value} disabled={groups === null} onChange={(e) => setValue(e.target.value)}>
            <option value="">{groups === null ? "Loading…" : "Choose one"}</option>
            {groups?.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        {potInfo && potRead && (
          <div className="field">
            <label htmlFor={`${id}-pot`}>
              {potInfo.label} <span className="dim">(optional)</span>
            </label>
            <input
              id={`${id}-pot`}
              className="input num"
              inputMode="numeric"
              value={pot}
              aria-invalid={"problem" in potRead ? "true" : undefined}
              aria-describedby={`${id}-pot-help`}
              onChange={(e) => setPot(e.currentTarget.value)}
            />
            <span id={`${id}-pot-help`} className={"problem" in potRead ? "small error" : "small muted"}>
              {"problem" in potRead ? potRead.problem : (potInfo.blank ?? "")}
            </span>
          </div>
        )}
        {failed && (
          <p className="small muted">
            <Icon name="info" size="sm" /> Your commands, effects and rules couldn't be listed just now. Try again in a moment.
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!chosen || (potRead !== null && "problem" in potRead)}>
            Next: press the keys
          </button>
        </div>
      </form>
    </Dialog>
  );
}
