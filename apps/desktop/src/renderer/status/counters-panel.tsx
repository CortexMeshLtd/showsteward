/**
 * The Counters panel (mock-up D-27): change a count in one click while live. Each row has the
 * name, beside it (or under it in a narrow panel) who changed it last ("Last: +1 by PixelWarden in chat, 21:04", decision 36) or "Not on
 * stream", −, the count (click it to type a number), + and a menu: Set to a number…, Reset to the
 * lowest value…, Show on stream, Show in compact mode (a row in D-03's compact strip) and Edit in Studio (the shared
 * menu, UX-105). Manage opens Studio › Counters (S-27); in a narrow panel it is in the panel's More menu (UX-009).
 *
 * A dashboard panel ("Add panel", D-24). Self-contained: `CounterRows` follows
 * `counters.state` itself and acts through `counters.change` and `counters.place`. The Counters icon's panel
 * (D-65) is the same rows, small: the name, −, the count and +.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { CounterView } from "@showsteward/protocol";
import { Button, Icon, MenuButton, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { PanelHead } from "../dashboard/panel-frame.js";
import { failureText } from "../commands/commands-format.js";
import { useCountersData, useCounterChange } from "../counters/counters-data.js";
import { numberText, panelLine, readWhole, resetLabel } from "../counters/counters-format.js";

/** Every counter in a row of its own, or why there are none. `small`: without who changed it last and its menu. */
export function CounterRows({ connection, small = false }: { connection: ConnectionState | null; small?: boolean }): ReactElement {
  const bridge = useBridge();
  const data = useCountersData(bridge, connection);
  const offline = connection !== "connected";
  const change = useCounterChange(bridge, data.put);
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const [setting, setSetting] = useState<string | null>(null);
  const counters = data.list?.counters ?? [];

  const done = (counter: CounterView, ok: boolean): void => {
    if (ok) toaster.show({ kind: "done", title: `${counter.name}: ${numberText(counter.value)}` });
  };

  const step = async (counter: CounterView, op: "add" | "subtract"): Promise<void> => {
    await change({ id: counter.id, op });
  };

  const reset = async (counter: CounterView): Promise<void> => {
    const yes = await confirm({
      title: `Reset ${counter.name} to ${numberText(counter.min)}?`,
      body: `It's ${numberText(counter.value)} now. Viewers see the new number straight away.`,
      confirmLabel: "Reset",
      cancelLabel: `Keep ${numberText(counter.value)}`,
      tone: "primary",
      icon: "refresh",
    });
    if (yes && (await change({ id: counter.id, op: "reset" }))) toaster.show({ kind: "done", title: `${counter.name} reset to ${numberText(counter.min)}` });
  };

  const show = async (counter: CounterView, on: boolean): Promise<void> => {
    try {
      data.put(await bridge.request("counters.place", { id: counter.id, show: on }));
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not changed on stream", text: failureText(err, "change") });
    }
  };

  const inCompact = async (counter: CounterView, on: boolean): Promise<void> => {
    try {
      data.put(await bridge.request("counters.update", { id: counter.id, changes: { inCompact: on } }));
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not changed in compact mode", text: failureText(err, "change") });
    }
  };

  if (data.state.kind === "loading") return <p className="small muted ctr-panel-note">Loading counters…</p>;
  if (data.state.kind === "error" && !data.list)
    return (
      <p className="small muted ctr-panel-note" role="alert">
        The counters could not be loaded. They come back when the background service answers.
      </p>
    );
  if (counters.length === 0)
    return (
      <div className="ctr-panel-note row wrap">
        <span className="small muted grow">No counters yet, such as deaths, wins or boss attempts.</span>
        <Button label="Make a counter" icon="plus" size="sm" onClick={() => void bridge.windows.open("studio", "#counters/new")} />
      </div>
    );
  return (
    <>
      <ul className={small ? "ctr-rows ctr-small" : "ctr-rows"} aria-label="Counters">
        {counters.map((counter) => (
          <CounterRow
            key={counter.id}
            counter={counter}
            small={small}
            offline={offline}
            setting={setting === counter.id}
            onSetting={(on) => setSetting(on ? counter.id : null)}
            onStep={(op) => void step(counter, op)}
            onSet={async (value) => {
              const ok = await change({ id: counter.id, op: "set", value });
              done({ ...counter, value }, ok);
              return ok;
            }}
            onReset={() => void reset(counter)}
            onShow={(on) => show(counter, on)}
            onCompact={(on) => inCompact(counter, on)}
            onEdit={() => void bridge.windows.open("studio", `#counters/${encodeURIComponent(counter.id)}`)}
          />
        ))}
      </ul>
      {confirmDialog}
    </>
  );
}

export function CountersPanel({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const manage = (): void => void bridge.windows.open("studio", "#counters");
  return (
    <section className="panel ctr-panel live-data" aria-labelledby="counters-panel-title">
      {/* UX-009: one row; narrow, Manage becomes its icon, then moves into the More menu as "Manage". */}
      <PanelHead
        titleId="counters-panel-title"
        title="Counters"
        actions={[
          {
            key: "manage",
            priority: 10,
            shortens: true,
            render: (short) => <Button label="Manage" icon="settings" iconOnly={short} title="Manage" variant="ghost" size="sm" onClick={manage} />,
            menu: () => [{ label: "Manage", icon: "settings", onSelect: manage }],
          },
        ]}
      />
      <div className="panel-body flush">
        <CounterRows connection={connection} />
      </div>
    </section>
  );
}

interface RowProps {
  counter: CounterView;
  small: boolean;
  /** The background service is gone: the count shown may be old, and nothing can change it. */
  offline: boolean;
  setting: boolean;
  onSetting: (on: boolean) => void;
  onStep: (op: "add" | "subtract") => void;
  onSet: (value: number) => Promise<boolean>;
  onReset: () => void;
  onShow: (on: boolean) => Promise<void>;
  onCompact: (on: boolean) => Promise<void>;
  onEdit: () => void;
}

function CounterRow({ counter, small, offline, setting, onSetting, onStep, onSet, onReset, onShow, onCompact, onEdit }: RowProps): ReactElement {
  const line = panelLine(counter);
  const s = numberText(counter.step);
  const valueRef = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    // Focus goes back to the count when the "Set to" row closes.
    if (setting) opened.current = true;
    else if (opened.current) {
      opened.current = false;
      valueRef.current?.focus();
    }
  }, [setting]);

  return (
    <li className="ctr-li">
      <div className={line.offStream ? "ctr dimmed" : "ctr"}>
        <div className="nm">
          <b>{counter.name}</b>
          {!small && (
            <span className="ctr-last">
              <span>
                {line.offStream && <Icon name="eyeoff" size="sm" />}
                {line.text}
              </span>
            </span>
          )}
        </div>
        <div className="ctr-ctl">
          <Button
            label={`Take ${s} away from ${counter.name}`}
            asWritten
            title={`Take ${s} away`}
            icon="min"
            iconOnly
            size={small ? "sm" : "md"}
            disabled={offline || counter.value <= counter.min}
            onClick={() => onStep("subtract")}
          />
          <button
            ref={valueRef}
            className="v"
            type="button"
            title="Click to type a number"
            aria-label={`${counter.name}: ${numberText(counter.value)}. Type a new count`}
            aria-expanded={setting}
            disabled={offline}
            onClick={() => onSetting(!setting)}
          >
            <span aria-live="polite">{numberText(counter.value)}</span>
          </button>
          <Button
            label={`Add ${s} to ${counter.name}`}
            title={`Add ${s}`}
            asWritten
            icon="plus"
            iconOnly
            size={small ? "sm" : "md"}
            disabled={offline}
            onClick={() => onStep("add")}
          />
          {!small && (
            <RowMenu
              counter={counter}
              offline={offline}
              onSet={() => onSetting(true)}
              onReset={onReset}
              onShow={onShow}
              onCompact={onCompact}
              onEdit={onEdit}
            />
          )}
        </div>
      </div>
      {setting && <SetRow counter={counter} offline={offline} onDone={() => onSetting(false)} onSet={onSet} />}
    </li>
  );
}

/** D-27 "Set Deaths to [12] Set Cancel". */
function SetRow({
  counter,
  offline,
  onDone,
  onSet,
}: {
  counter: CounterView;
  offline: boolean;
  onDone: () => void;
  onSet: (value: number) => Promise<boolean>;
}): ReactElement {
  // Follows the count until a number is typed, so Set never puts an old count back.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? String(counter.value);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const submit = async (): Promise<void> => {
    if (offline) return;
    const n = readWhole(text);
    if (n === null) {
      setError("Type a whole number.");
      return;
    }
    if (n < counter.min) {
      setError(`${counter.name} can't go below ${numberText(counter.min)}.`);
      return;
    }
    if (n === counter.value || (await onSet(n))) onDone();
  };
  return (
    <form
      className="ctr ctr-set"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onDone();
        }
      }}
    >
      <label className="small muted grow" htmlFor={`${errorId}-n`}>
        Set {counter.name} to
      </label>
      <input
        id={`${errorId}-n`}
        className="input num ctr-set-n"
        inputMode="numeric"
        autoFocus
        value={text}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? errorId : undefined}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          setTyped(event.currentTarget.value);
          setError(null);
        }}
      />
      <Button label="Set" variant="primary" size="sm" type="submit" disabled={offline} />
      <Button label="Cancel" variant="ghost" size="sm" onClick={onDone} />
      {error && (
        <span className="small bad ctr-set-err" id={errorId} role="alert">
          {error}
        </span>
      )}
    </form>
  );
}

/**
 * D-27's "…" menu: the shared menu (UX-105), in the window's top layer so it never makes the panel scroll sideways.
 * Its heading, the counter's name, wraps to two lines and then ends with "…" (.ctr-menu). Show on stream and Show in
 * compact mode are on/off items.
 */
function RowMenu({
  counter,
  offline,
  onSet,
  onReset,
  onShow,
  onCompact,
  onEdit,
}: {
  counter: CounterView;
  offline: boolean;
  onSet: () => void;
  onReset: () => void;
  onShow: (on: boolean) => Promise<void>;
  onCompact: (on: boolean) => Promise<void>;
  onEdit: () => void;
}): ReactElement {
  const off = offline ? { later: "Not connected" } : {};
  const onStream = counter.onStream !== null;
  return (
    <MenuButton
      label={`More for ${counter.name}`}
      heading={counter.name}
      className="ctr-menu"
      trigger={<Button label={`More for ${counter.name}`} title={`More for ${counter.name}`} asWritten icon="more" iconOnly variant="ghost" size="sm" />}
      items={() => [
        { label: "Set to a number…", icon: "edit", ...off, onSelect: onSet },
        { label: `${resetLabel(counter)}…`, icon: "refresh", ...off, onSelect: onReset },
        { label: "Show on stream", toggle: true, checked: onStream, divider: true, ...off, onSelect: () => void onShow(!onStream) },
        { label: "Show in compact mode", toggle: true, checked: counter.inCompact, ...off, onSelect: () => void onCompact(!counter.inCompact) },
        { label: "Edit in Studio", icon: "edit", divider: true, onSelect: onEdit },
      ]}
    />
  );
}
