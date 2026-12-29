/**
 * "Place and size" of the element picked in Overlay layouts (S-O02): its box in pixels, the corner it keeps its distance from,
 * its place among the others, the lock and Reset position. Folded away until it is opened; it then stays open from one element
 * to the next, for as long as the window is open.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { widgetAnchorOf, type PlayerLayout, type PlayerWidget, type WidgetPlace } from "@showsteward/protocol";
import { Icon, SettingRow, Switch } from "@showsteward/ui";
import { isAlertsStage } from "./alerts-widget-format.js";
import { useCommitOnLeave } from "./widget-rows.js";
import { ANCHOR_NAMES, anchorWords, fillsCanvas, layerWords, listedWidgets, MIN_SIZE, placeOf, WIDGET_ANCHORS } from "./layout-format.js";

const view = { open: false };

export interface PlaceAndSizeProps {
  widget: PlayerWidget;
  /** Its name in this layout, as the list gives it ("Image (2)"). */
  name: string;
  nameOf: (w: PlayerWidget) => string;
  layout: PlayerLayout;
  /** The theme the layout is seen in, and where its alerts are; null until it is known. */
  theme: { name: string; route: string } | null;
  onChange: (label: string, after: WidgetPlace[], before: WidgetPlace[]) => void;
  onMove: (w: PlayerWidget, to: number, label: string) => void;
  onReset: () => void;
}

export function PlaceAndSize(props: PlaceAndSizeProps): ReactElement {
  const [open, setOpen] = useState(view.open);
  const id = useId();
  return (
    <div className="ol-placing">
      <button
        type="button"
        className="ol-fold"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          view.open = !open;
          setOpen(!open);
        }}
      >
        <span className="grow">Place and size</span>
        <Icon name={open ? "up" : "down"} size="sm" />
      </button>
      <div id={id} className="col ol-fold-body" hidden={!open}>
        {open && <Place {...props} />}
      </div>
    </div>
  );
}

function Place({ widget: w, name: label, nameOf, layout, theme, onChange, onMove, onReset }: PlaceAndSizeProps): ReactElement {
  const ids = useId();
  const listed = listedWidgets(layout.widgets);
  const at = listed.findIndex((x) => x.id === w.id);
  const anchor = widgetAnchorOf(w, layout.canvas);
  const before = placeOf(w);
  const alerts = isAlertsStage(w) && fillsCanvas(w, layout.canvas);
  const locked = w.locked === true;
  const set = (what: string, after: WidgetPlace): void => onChange(`${what} ${label}`, [after], [before]);
  return (
    <>
      {alerts ? (
        <p className="small muted">
          Fill the whole picture. Each alert's place comes from the theme. {theme && <a href={theme.route}>{`Alerts in ${theme.name}`}</a>}
        </p>
      ) : (
        <div className="ol-place" role="group" aria-label="Position and size, in pixels">
          <NumberBox name="Across" value={w.x} disabled={locked} onCommit={(x) => set("moved", { id: w.id, x })} />
          <NumberBox name="Down" value={w.y} disabled={locked} onCommit={(y) => set("moved", { id: w.id, y })} />
          <NumberBox name="Width" value={w.width} min={MIN_SIZE} disabled={locked} onCommit={(width) => set("resized", { id: w.id, width })} />
          <NumberBox name="Height" value={w.height} min={MIN_SIZE} disabled={locked} onCommit={(height) => set("resized", { id: w.id, height })} />
        </div>
      )}
      <div className="field">
        <span className="ol-field-label" id={`${ids}-anchor`}>
          Anchor
        </span>
        <div className="row top">
          <AnchorGrid labelledBy={`${ids}-anchor`} value={anchor} onPick={(a) => set("anchored", { id: w.id, anchor: a })} />
          <span className="help grow ol-anchor-help">{anchorWords(w, layout.canvas, label)}</span>
        </div>
      </div>
      <div className="field">
        <span className="ol-field-label">Layer order</span>
        <div className="row">
          <button type="button" className="btn sm" disabled={at <= 0} onClick={() => onMove(w, at - 1, `moved ${label} forward`)}>
            <Icon name="up" size="sm" /> Forward
          </button>
          <button type="button" className="btn sm" disabled={at < 0 || at >= listed.length - 1} onClick={() => onMove(w, at + 1, `moved ${label} back`)}>
            <Icon name="down" size="sm" /> Back
          </button>
        </div>
        <span className="help">{layerWords(layout.widgets, w.id, nameOf)}</span>
      </div>
      <SettingRow
        toggles
        className="ol-setting"
        title="Lock in place"
        text="Stops it being moved by mistake"
        control={(names) => <Switch {...names} on={locked} onChange={() => set(locked ? "unlocked" : "locked", { id: w.id, locked: !locked })} />}
      />
      <div className="row">
        <button type="button" className="btn ghost sm" disabled={locked} onClick={onReset}>
          Reset position
        </button>
      </div>
    </>
  );
}

/** A whole number in pixels, saved when it is left or Enter is pressed. */
function NumberBox({
  name,
  value,
  min,
  disabled,
  onCommit,
}: {
  name: string;
  value: number;
  min?: number;
  disabled: boolean;
  onCommit: (value: number) => void;
}): ReactElement {
  const [text, setText] = useState(String(Math.round(value)));
  useEffect(() => setText(String(Math.round(value))), [value]);
  const commit = (): void => {
    const n = Number.parseInt(text, 10);
    if (!Number.isFinite(n) || (min !== undefined && n < min)) {
      setText(String(Math.round(value)));
      return;
    }
    if (n !== Math.round(value)) onCommit(n);
  };
  // Another element picked while the box still has the focus.
  useCommitOnLeave(commit);
  return (
    <label>
      {name}
      <input
        className="input ol-num"
        inputMode="numeric"
        aria-label={`${name}, pixels`}
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.currentTarget.value.replace(/[^\d-]/g, ""))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setText(String(Math.round(value)));
        }}
      />
    </label>
  );
}

/** The 3 × 3 anchor picker: a radio group, arrow keys move between corners and edges. */
function AnchorGrid({
  labelledBy,
  value,
  onPick,
}: {
  labelledBy: string;
  value: (typeof WIDGET_ANCHORS)[number];
  onPick: (a: (typeof WIDGET_ANCHORS)[number]) => void;
}): ReactElement {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const at = WIDGET_ANCHORS.indexOf(value);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
    const by = step[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const next = at + by;
    if (next < 0 || next > 8 || (Math.abs(by) === 1 && Math.floor(next / 3) !== Math.floor(at / 3))) return;
    onPick(WIDGET_ANCHORS[next]!);
    buttons.current[next]?.focus();
  };
  return (
    <div className="ol-anchor" role="radiogroup" aria-labelledby={labelledBy} onKeyDown={onKeyDown}>
      {WIDGET_ANCHORS.map((a, i) => (
        <button
          key={a}
          ref={(el) => {
            buttons.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={a === value}
          aria-label={ANCHOR_NAMES[a]}
          title={ANCHOR_NAMES[a]}
          tabIndex={a === value ? 0 : -1}
          className={a === value ? "on" : undefined}
          onClick={() => onPick(a)}
        />
      ))}
    </div>
  );
}
