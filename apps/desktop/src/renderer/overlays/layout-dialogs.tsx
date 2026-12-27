/**
 * The dialogs of a layout for each scene (decision records 47 and 61), opened from Overlay layouts
 * (S-O02):
 *
 *   NewLayoutDialog  S-O19: a name, what it starts with, and its scenes
 *   ScenesDialog     S-O20: the OBS scenes a layout shows on, and what that does to their sources
 *   CopyDialog       S-O21: one element's settings or place into other layouts, also from S-O03
 *   RenameDialog and DeleteDialog, from Layout options (S-O28), with what happens in OBS
 *
 * A layout's source and address (S-O27) and the one-time swap (S-O22) are in layout-source.tsx.
 * They draw from the newest `overlayLayouts.state` while they are open and hold only what was
 * ticked or typed, so a change from OBS or another window never undoes either.
 */
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  layoutNameProblem,
  OVERLAY_LAYOUT_LIMITS,
  type OverlayLayoutInfo,
  type OverlayLayoutRemoved,
  type OverlayLayoutsState,
  type OverlayLayoutStart,
  type PlayerWidget,
} from "@showsteward/protocol";
import { autofocus, Banner, Button, Chip, Dialog, Icon, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { ErrorLine, invalidProps } from "../commands/commands-ui.js";
import { failureText } from "../commands/commands-format.js";
import { widgetLabel } from "./layout-format.js";
import { deleteObs, renameObsWords, type DeleteObs } from "./layout-obs-format.js";
import {
  andWords,
  copiedToast,
  copyRows,
  createdToast,
  createLabel,
  deletedToast,
  deleteWords,
  layoutInfo,
  layoutName,
  nameCountWords,
  newLayoutScenes,
  newLayoutStart,
  ownScenes,
  saveScenesLabel,
  sceneKey,
  sceneRows,
  scenesSavedToast,
  scenesToSave,
  sceneTarget,
  sourceNameIn,
  type CopyRow,
  type GroupLayoutsState,
  type SceneRow,
} from "./layouts-format.js";
import { layoutHistory, useLayoutContents, type LayoutsData } from "./overlay-frame.js";

export interface Shared {
  state: GroupLayoutsState;
  settle: LayoutsData["settle"];
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
}

const OBS_SHUT = {
  title: "OBS isn't open",
  text: "These are the scenes ShowSteward last saw. You can still change them. If a scene needs the overlay added, that happens when OBS next connects.",
  /** After the swap (S-O20 "OBS closed"). */
  sources: "These are the scenes ShowSteward last saw. You can still change them: the sources go in and come out when OBS next connects.",
};
const NO_SCENES = "ShowSteward hasn't seen your OBS scenes yet. Open OBS and they show here.";

/** One scene or layout to tick. */
function TickRow({
  ticked,
  title,
  words,
  moves = false,
  onTick,
  children,
}: {
  ticked: boolean;
  title: string;
  words: string;
  moves?: boolean;
  onTick: (on: boolean) => void;
  children?: ReactNode;
}): ReactElement {
  const id = useId();
  return (
    <div className="ol-tick-row">
      <label>
        <input
          type="checkbox"
          className="box"
          aria-labelledby={`${id}-t`}
          aria-describedby={`${id}-s`}
          checked={ticked}
          onChange={(e) => onTick(e.currentTarget.checked)}
        />
        <span>
          <b id={`${id}-t`}>{title}</b>
          <span id={`${id}-s`} className={moves ? "ol-tick-words ol-moves" : "ol-tick-words"}>
            {words}
          </span>
        </span>
      </label>
      {children}
    </div>
  );
}

const ShowingNow = (): ReactElement => (
  <Chip tone="good" dot>
    Showing now
  </Chip>
);

function SceneTickList({
  label,
  rows,
  state,
  onTick,
  onForget,
  className,
}: {
  label: string;
  rows: readonly SceneRow[];
  state: GroupLayoutsState;
  onTick: (key: string, on: boolean) => void;
  onForget?: (row: SceneRow) => void;
  className: string;
}): ReactElement {
  if (rows.length === 0) return <p className="small muted">{NO_SCENES}</p>;
  return (
    <div className={`panel ol-ticks ${className}`} role="group" aria-label={label}>
      {rows.map((row) =>
        row.gone && onForget ? (
          <div key={row.key} className="ol-tick-row is-gone">
            <Icon name="alert" className="ol-warn" />
            <span>
              <b>{row.scene.name}</b>
              <span className="ol-tick-words">{row.words}</span>
            </span>
            <Button size="sm" label="Forget it" aria-label={`Forget it: ${row.scene.name}`} onClick={() => onForget(row)} />
          </div>
        ) : (
          <TickRow
            key={row.key}
            ticked={row.ticked}
            title={row.scene.name}
            words={row.words}
            moves={row.moves}
            onTick={(on) => {
              onTick(row.key, on);
            }}
          >
            {row.chip && <Chip>{row.chip}</Chip>}
            {state.obsOpen && !state.offStream && row.scene.onAir && onForget && <ShowingNow />}
          </TickRow>
        ),
      )}
    </div>
  );
}

// ---------------------------------------------------------------- S-O19 new layout

type Start = OverlayLayoutStart["kind"];

export function NewLayoutDialog({
  state,
  editing,
  settle,
  onClose,
  onCreated,
  fallbackFocus,
}: Shared & { editing: string; onCreated: (id: string) => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const [first] = useState(() => newLayoutStart(state));
  const [name, setName] = useState(first.name);
  const [start, setStart] = useState<Start>("alerts");
  const [copy, setCopy] = useState(editing);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(first.scene ? [first.scene] : []));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wrong = layoutNameProblem(name, state.layouts);
  const rows = newLayoutScenes(state, ticked);
  const from = state.layouts.some((l) => l.id === copy) ? copy : state.defaultLayout;

  const create = async (): Promise<void> => {
    if (busy) return;
    if (wrong) {
      nameBox.current?.focus();
      return;
    }
    const scenes = rows.filter((r) => r.ticked).map((r) => r.scene);
    setBusy(true);
    setProblem(null);
    try {
      const made = await settle(
        bridge.request("overlayLayouts.create", {
          // Decision 77: into the group that is open, whichever is on stream by then.
          ...(state.group === undefined ? {} : { group: state.group }),
          name: name.trim(),
          start: start === "copy" ? { kind: "copy", layout: from } : { kind: start },
          scenes: scenes.map(sceneTarget),
        }),
      );
      toaster.show(
        createdToast(
          state.perLayout,
          name.trim(),
          scenes.map((s) => s.name),
          made,
        ),
      );
      onCreated(made.id);
      dialog.current?.close("created");
    } catch (err) {
      setProblem(failureText(err, "save"));
    } finally {
      setBusy(false);
    }
  };

  const card = (kind: Start, icon: "bell" | "copy" | "layers", title: string, words: string, extra?: ReactNode): ReactElement => (
    <label className="card pick col ol-start">
      <input
        type="radio"
        className="sr-only"
        name={`${ids}-start`}
        aria-labelledby={`${ids}-${kind}`}
        aria-describedby={`${ids}-${kind}-d`}
        checked={start === kind}
        onChange={() => setStart(kind)}
      />
      <span className="row">
        <Icon name={icon} />
        <b className="grow" id={`${ids}-${kind}`}>
          {title}
        </b>
      </span>
      {extra}
      <span className="small muted" id={`${ids}-${kind}-d`}>
        {words}
      </span>
    </label>
  );

  return (
    // The body scrolls and the buttons stay in sight under it, with the scene list as long as it is (UX-075).
    <Dialog ref={dialog} className="dialog wide ol-new" labelledBy={`${ids}-title`} onClose={onClose} fallbackFocus={fallbackFocus}>
      <h2 id={`${ids}-title`} className="ol-new-head">
        New layout
      </h2>
      <div className="ol-new-body">
        <div className="field">
          <label htmlFor={`${ids}-name`}>Name</label>
          <input
            ref={nameBox}
            id={`${ids}-name`}
            className="input"
            value={name}
            maxLength={OVERLAY_LAYOUT_LIMITS.name}
            {...invalidProps(`${ids}-wrong`, wrong)}
            onChange={(e) => setName(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
            }}
          />
          <ErrorLine id={`${ids}-wrong`} text={wrong} />
          {nameCountWords(name) && (
            <span className="help" data-testid="ol-new-count" aria-live="polite">
              {nameCountWords(name)}
            </span>
          )}
        </div>
        <div className="field">
          <span className="ol-field-label" id={`${ids}-start`}>
            Start with
          </span>
          <div className="grid g3 ol-starts" role="radiogroup" aria-labelledby={`${ids}-start`}>
            {card(
              "alerts",
              "bell",
              "Just Alerts",
              "Only the Alerts element, in its usual place. Add the widgets you want with Add widget. If another layout has Alerts, its settings come too.",
            )}
            {card(
              "copy",
              "copy",
              "A copy of a layout",
              "Every element, with its place and settings. Changing the copy leaves the original alone.",
              <select
                className="select"
                aria-label="Layout to copy"
                value={from}
                onFocus={() => setStart("copy")}
                onChange={(e) => {
                  setCopy(e.currentTarget.value);
                  setStart("copy");
                }}
              >
                {state.layouts.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>,
            )}
            {card("empty", "layers", "An empty layout", "Nothing on it until you add widgets. Alerts don't play in a layout that has no Alerts element.")}
          </div>
        </div>
        <div className="field">
          <span className="ol-field-label">Show it on</span>
          <SceneTickList
            label="Show it on"
            className="is-whole"
            rows={rows}
            state={state}
            onTick={(key, on) =>
              setTicked((now) => {
                const next = new Set(now);
                if (on) next.add(key);
                else next.delete(key);
                return next;
              })
            }
          />
          <span className="help">
            {state.obsOpen ? "You can leave these empty and choose scenes later." : "OBS isn't open, so these are the scenes ShowSteward last saw."}
          </span>
        </div>
        {state.perLayout && (
          <div data-testid="ol-new-source">
            <Banner
              tone="info"
              icon="obs"
              title="Its own source in OBS"
              asWritten
              text={
                state.groupName === undefined
                  ? `"${sourceNameIn(state, name.trim() || first.name)}", with an address of its own. ShowSteward puts it in the scenes you tick, on top and the size of your canvas.`
                  : `"${sourceNameIn(state, name.trim() || first.name)}", in the scenes you tick. If another of your layouts is on exactly the same scenes, they share its source instead.`
              }
            />
          </div>
        )}
      </div>
      {/* In sight with the buttons, whatever the body is scrolled to. */}
      {problem && (
        <div className="ol-new-problem">
          <Banner tone="bad" title="Not created" text={problem} asWritten />
        </div>
      )}
      <div className="row end ol-new-foot">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button label={createLabel(state, rows)} asWritten variant="primary" busy={busy} onClick={() => void create()} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- S-O20 choose scenes

export function ScenesDialog({ state, layout, settle, onClose, fallbackFocus }: Shared & { layout: string }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [ticks, setTicks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isDefault = layout === state.defaultLayout;
  const name = layoutName(state, layout);
  const byDefault = layoutName(state, state.defaultLayout);
  const rows = sceneRows(state, layout, ticks);
  const gone = rows.some((r) => r.gone);

  const save = async (): Promise<void> => {
    if (busy) return;
    const scenes = scenesToSave(state, layout, ticks);
    setBusy(true);
    setProblem(null);
    try {
      const result = await settle(bridge.request("overlayLayouts.setScenes", { layout, scenes }));
      toaster.show(scenesSavedToast({ perLayout: state.perLayout, defaultName: byDefault }, { name, isDefault, saved: scenes.map((s) => s.name) }, result));
      dialog.current?.close("saved");
    } catch (err) {
      setProblem(failureText(err, "save"));
    } finally {
      setBusy(false);
    }
  };

  /** Takes a missing scene off at once. What is ticked and not saved yet stays ticked. */
  const forget = async (row: SceneRow): Promise<void> => {
    setProblem(null);
    const kept = ownScenes(state, layout).filter((s) => sceneKey(s) !== row.key);
    try {
      await settle(bridge.request("overlayLayouts.setScenes", { layout, scenes: kept.map(({ name: scene, uuid }) => ({ name: scene, uuid })) }));
      toaster.show({ kind: "done", title: `${row.scene.name} removed from this layout` });
    } catch (err) {
      setProblem(failureText(err, "save"));
    }
  };

  return (
    <Dialog ref={dialog} className="dialog wide" labelledBy={`${ids}-title`} onClose={onClose} fallbackFocus={fallbackFocus}>
      <h2 id={`${ids}-title`}>Where "{name}" shows</h2>
      {!state.obsOpen && <Banner tone="warn" icon="obs" title={OBS_SHUT.title} text={state.perLayout ? OBS_SHUT.sources : OBS_SHUT.text} />}
      {isDefault ? (
        <p>
          {state.perLayout
            ? `${name} is the default layout. A scene gets it when it loses its own: when you untick it on another layout, or that layout is deleted. Untick a scene here to take the overlay out of it.`
            : "This is the default layout, so it also shows on every scene that has no layout of its own."}
        </p>
      ) : (
        state.obsOpen && (
          <p>
            Tick the OBS scenes that use this layout. A scene has one layout, so ticking one here moves it from the layout it has now.
            {state.perLayout && " ShowSteward puts this layout's source in each scene you tick."}
          </p>
        )
      )}
      <SceneTickList
        label={`Scenes that show ${name}`}
        className="is-tall"
        rows={rows}
        state={state}
        onForget={(row) => void forget(row)}
        onTick={(key, on) => setTicks((now) => new Map(now).set(key, on))}
      />
      {isDefault ? (
        <p className="small">
          {state.perLayout
            ? "A scene that is new in OBS has no overlay until you tick it here or on another layout. Making another layout the default changes nothing in OBS."
            : "Tick a scene to keep it on this layout even if you make another one the default later."}
        </p>
      ) : (
        state.obsOpen &&
        !gone && (
          <p className="small">
            A scene you untick goes back to the default layout, {byDefault}
            {state.perLayout ? ": its source takes this one's place." : "."}
          </p>
        )
      )}
      {problem && <Banner tone="bad" title="Not saved" text={problem} asWritten />}
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button label={saveScenesLabel(state, rows, layout)} asWritten variant="primary" busy={busy} onClick={() => void save()} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- S-O21 copy to other layouts

export function CopyDialog({
  connection,
  state,
  from,
  widget,
  onClose,
}: {
  connection: ConnectionState | null;
  state: OverlayLayoutsState;
  from: string;
  /** The element as it is shown, a counter's with its counter's name. */
  widget: PlayerWidget;
  onClose: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const contents = useLayoutContents(connection, state);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  /** Which one to change, where a layout has two or more of the kind. */
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const [settings, setSettings] = useState(true);
  const [place, setPlace] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const label = widgetLabel(widget);
  const rows = contents ? copyRows(state, from, widget, contents) : null;
  const chosen = rows?.filter((r) => ticked.has(r.layout)) ?? [];
  const target = (row: CopyRow): string | null => (row.there.find((w) => w.id === picked.get(row.layout)) ?? row.there[0])?.id ?? null;
  const nothing = !settings && !place && chosen.some((r) => r.there.length > 0);

  const copy = async (): Promise<void> => {
    if (busy || chosen.length === 0 || nothing) return;
    setBusy(true);
    setProblem(null);
    try {
      const { changed } = await bridge.request("overlayLayouts.copyWidget", {
        from,
        widget: widget.id,
        to: chosen.map((row) => ({ layout: row.layout, widget: target(row) })),
        settings,
        place,
      });
      for (const { layout, before, after } of changed) {
        const put = (to: PlayerWidget | null): Promise<unknown> => bridge.request("overlayLayouts.putWidget", { layout, id: after.id, widget: to });
        layoutHistory(bridge, layout).push({ label: `copied ${label} here`, undo: () => put(before), redo: () => put(after) });
      }
      const told = changed.map((c) => ({ name: layoutName(state, c.layout), added: c.before === null }));
      if (told.length) toaster.show({ kind: "done", ...copiedToast(label, told, { settings, place }) });
      dialog.current?.close("copied");
    } catch (err) {
      setProblem(failureText(err, "change"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} className="dialog wide" labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={onClose}>
      <h2 id={`${ids}-title`}>Copy {label} to other layouts</h2>
      <p id={`${ids}-body`}>Each layout keeps its own settings, so use this when you want the same change in more than one.</p>
      <div className="field">
        <span className="ol-field-label">Copy to</span>
        {rows ? (
          <div className="panel ol-ticks is-tall" role="group" aria-label="Copy to">
            {rows.map((row) => (
              <TickRow
                key={row.layout}
                ticked={ticked.has(row.layout)}
                title={row.name}
                words={row.words}
                onTick={(on) =>
                  setTicked((now) => {
                    const next = new Set(now);
                    if (on) next.add(row.layout);
                    else next.delete(row.layout);
                    return next;
                  })
                }
              >
                {row.there.length > 1 && (
                  <select
                    className="select ol-which"
                    aria-label={`Which one to change in ${row.name}`}
                    value={target(row) ?? ""}
                    onChange={(e) => {
                      const which = e.currentTarget.value;
                      setPicked((now) => new Map(now).set(row.layout, which));
                      setTicked((now) => new Set(now).add(row.layout));
                    }}
                  >
                    {row.there.map((w, i) => (
                      <option key={w.id} value={w.id}>
                        {`${widgetLabel(w)} (${i + 1}), ${Math.round(w.x)}, ${Math.round(w.y)}`}
                      </option>
                    ))}
                  </select>
                )}
              </TickRow>
            ))}
          </div>
        ) : (
          <p className="small muted" role="status">
            Reading your layouts…
          </p>
        )}
      </div>
      <div className="field">
        <span className="ol-field-label">What to copy</span>
        <div className="row wrap ol-what" role="group" aria-label="What to copy">
          <label className="check">
            <input type="checkbox" className="box" checked={settings} onChange={(e) => setSettings(e.currentTarget.checked)} /> Settings
          </label>
          <label className="check">
            <input type="checkbox" className="box" checked={place} onChange={(e) => setPlace(e.currentTarget.checked)} /> Place, size and anchor
          </label>
        </div>
        <span className="help">{nothing ? "Tick what to copy." : `Where ${label} is being added, its place and size always come too.`}</span>
      </div>
      {problem && <Banner tone="bad" title="Not copied" text={problem} asWritten />}
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button
          label={chosen.length === 0 ? "Copy" : `Copy to ${chosen.length} layout${chosen.length === 1 ? "" : "s"}`}
          variant="primary"
          busy={busy}
          disabled={chosen.length === 0 || nothing}
          onClick={() => void copy()}
        />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- S-O28 rename and delete, from Layout options

export function RenameDialog({ state, layout, settle, onClose, fallbackFocus }: Shared & { layout: string }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(() => layoutName(state, layout));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const typedWrong = layoutNameProblem(name, state.layouts, layout);
  const wrong = typedWrong ?? problem;
  const obs = renameObsWords(state, layout, typedWrong ? null : name.trim());
  const count = nameCountWords(name);

  const rename = async (): Promise<void> => {
    if (busy) return;
    if (layoutNameProblem(name, state.layouts, layout)) {
      box.current?.focus();
      return;
    }
    if (name.trim() === layoutName(state, layout)) {
      dialog.current?.close("same");
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const result = await settle(bridge.request("overlayLayouts.rename", { layout, name: name.trim() }));
      if (result.problem) toaster.show({ kind: "warning", title: "Renamed in ShowSteward", text: result.problem });
      else toaster.show({ kind: "done", title: obs?.renames ? "Renamed, in ShowSteward and in OBS" : "Layout renamed" });
      dialog.current?.close("renamed");
    } catch (err) {
      setProblem(failureText(err, "save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} labelledBy={`${ids}-title`} onClose={onClose} fallbackFocus={fallbackFocus}>
      <h2 id={`${ids}-title`}>Rename layout</h2>
      <div className="field">
        <label htmlFor={`${ids}-name`}>Name</label>
        <input
          ref={box}
          id={`${ids}-name`}
          className="input"
          value={name}
          maxLength={OVERLAY_LAYOUT_LIMITS.name}
          {...invalidProps(`${ids}-wrong`, wrong, `${ids}-help`)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            setProblem(null);
            setName(e.currentTarget.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void rename();
          }}
        />
        <ErrorLine id={`${ids}-wrong`} text={wrong} />
        <span className="help" id={`${ids}-help`}>
          Viewers don't see this name. Its source in OBS takes it too.
        </span>
        {count && (
          <span className="help" data-testid="ol-rename-count" aria-live="polite">
            {count}
          </span>
        )}
      </div>
      {obs && (
        <div data-testid="ol-rename-obs">
          <Banner tone="info" icon="obs" title={obs.title} text={obs.text} asWritten />
        </div>
      )}
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button label="Rename" variant="primary" busy={busy} onClick={() => void rename()} />
      </div>
    </Dialog>
  );
}

/** S-O28 Delete's In OBS part. */
function DeleteInObs({ obs }: { obs: DeleteObs }): ReactElement | null {
  if (obs.kind === "later")
    return (
      <div data-testid="ol-delete-obs">
        <Banner tone="warn" icon="obs" title="OBS isn't open" text={obs.text} asWritten />
      </div>
    );
  if (obs.kind !== "now" || obs.rows.length === 0) return null;
  return (
    <div className="col ol-delete-obs" data-testid="ol-delete-obs">
      <span className="ol-field-label">In OBS</span>
      <div className="panel">
        <div className="list">
          {obs.rows.map((row) => (
            <div key={row.key} className="item">
              <Icon name={row.icon} />
              <div className="grow">
                <div className="t">{row.title}</div>
                <div className="s">{row.words}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DeleteDialog({
  state,
  layout,
  settle,
  onClose,
  onRestored,
  fallbackFocus,
}: Shared & { layout: string; onRestored: (id: string) => void }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const byDefault = layoutName(state, state.defaultLayout);
  const now = layoutInfo(state, layout);
  // As last known: deleting it here takes it out of the state before this has closed.
  const last = useRef<{ info: OverlayLayoutInfo; scenes: string[]; obs: DeleteObs } | null>(null);
  if (now) last.current = { info: now, scenes: ownScenes(state, layout).map((s) => s.name), obs: deleteObs(state, layout) };
  if (!last.current) return null;
  const { info, scenes, obs } = last.current;

  const restore = async (removed: OverlayLayoutRemoved): Promise<void> => {
    try {
      await settle(bridge.request("overlayLayouts.restore", { removed }));
      toaster.show({ kind: "done", title: `${info.name} is back` });
      onRestored(layout);
    } catch (err) {
      toaster.show({ kind: "problem", title: `${info.name} was not brought back`, text: failureText(err, "change") });
    }
  };
  const remove = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await settle(bridge.request("overlayLayouts.remove", { layout }));
      toaster.show({
        kind: result.problem ? "warning" : "done",
        title: deletedToast(info.name, state.offStream ? [] : scenes, byDefault, result.later),
        ...(result.problem ? { text: result.problem } : {}),
        action: { label: "Undo", run: () => void restore(result.removed) },
      });
      dialog.current?.close("deleted");
    } catch (err) {
      setProblem(failureText(err, "delete"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} question labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={onClose} fallbackFocus={fallbackFocus}>
      <h2 id={`${ids}-title`}>Delete "{info.name}"?</h2>
      <p id={`${ids}-body`}>
        {deleteWords(info)}
        {obs.kind === "shared" && scenes.length > 0 && (
          <>
            {" "}
            <b>{andWords(scenes)}</b> will show the default layout, {byDefault}, instead.
          </>
        )}
      </p>
      <DeleteInObs obs={obs} />
      {problem && <Banner tone="bad" title="Not deleted" text={problem} asWritten />}
      <div className="row end">
        <Button ref={autofocus} label="Keep it" variant="ghost" onClick={() => dialog.current?.close("keep")} />
        <Button label="Delete layout" variant="danger" busy={busy} onClick={() => void remove()} />
      </div>
    </Dialog>
  );
}
