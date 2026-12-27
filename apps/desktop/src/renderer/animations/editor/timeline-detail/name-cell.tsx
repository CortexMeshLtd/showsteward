/**
 * The timeline's names column is the layer list (UX-022): one list, so each layer is named once.
 *
 *   Head     "Layers 23", + (Add a layer, the same menu as S-A07's, opened in place) and the Layers
 *            page (S-A07, for big moves between groups); its right edge drags to make the column
 *            wider or narrower (kept between visits).
 *   A row    the fold arrow (a layer: its property rows; a group: the layers inside it), the type,
 *            the name (a button: Tab reaches it, Enter or a click chooses it, Shift and Ctrl add to
 *            the choice), the eye (a speaker for a sound) and the lock. Double-click or F2 renames;
 *            right-click, the menu key or Shift F10 opens its menu (editor-layers.tsx's); dragging a
 *            name up or down moves the layer, into and out of groups.
 *
 * Keys on a name: Up and Down move through the list (Shift adds to the choice), Home and End, F2,
 * Alt + Up or Down moves the layer one place. Delete, Ctrl D and Ctrl G work as everywhere in the
 * editor (editor-view.tsx).
 */
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement, type RefObject } from "react";
import { Icon, Tooltip } from "@showsteward/ui";
import type { AnimationLayer } from "@showsteward/protocol";
import { moveStep, renameLayer, setHidden, setLocked } from "../editor-commands.js";
import { LAYER_ICON } from "../editor-format.js";
import { addLayerItems, layerMenuItems, pick, RenameInput, useLayerDrag, useRovingFocus } from "../editor-layers.js";
import type { LayerRow } from "../editor-model.js";
import { EditorMenu, type EditorMenuItem } from "../editor-ui.js";
import { useEditorState, type EditorApi } from "../use-editor.js";
import { NAMES_W, setLayout } from "./timeline-layout.js";

/** Everything the names share: what is open, being renamed or dragged, and which name has the Tab stop. */
export function useLayerNames(editor: EditorApi, rows: readonly LayerRow[], closed: ReadonlySet<string>, list: RefObject<HTMLElement | null>) {
  const selection = useEditorState(editor.store, (s) => s.selection);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; el: HTMLElement } | null>(null);
  const focus = useRovingFocus(rows, selection);
  const reorder = useLayerDrag(editor, rows, closed, list);
  const press = useRef<{ id: string; pointer: number; y0: number; started: boolean } | null>(null);
  return { selection, renaming, setRenaming, menu, setMenu, focus, reorder, press, rows };
}
export type LayerNames = ReturnType<typeof useLayerNames>;

const eyeLabel = (layer: AnimationLayer): string =>
  layer.type === "sound" ? (layer.hidden ? `Unmute ${layer.name}` : `Mute ${layer.name}`) : layer.hidden ? `Show ${layer.name}` : `Hide ${layer.name}`;

export interface NameCellProps {
  editor: EditorApi;
  names: LayerNames;
  row: LayerRow;
  readOnly: boolean;
  /** The fold arrow: what it opens ("properties" for a layer's rows, "group" for a group's layers), or none for a sound. */
  fold: { kind: "properties" | "group"; open: boolean; toggle: () => void } | null;
}

export function NameCell({ editor, names, row, readOnly, fold }: NameCellProps): ReactElement {
  const { layer, parent } = row;
  const on = names.selection.includes(layer.id);
  const sound = layer.type === "sound";
  const locked = layer.locked || !!parent?.locked;
  const dragged = names.reorder.moving && (names.reorder.drag?.id === layer.id || parent?.id === names.reorder.drag?.id);
  const cell = useRef<HTMLDivElement>(null);

  const openMenu = (): void => {
    if (!names.selection.includes(layer.id)) editor.store.select([layer.id]);
    if (cell.current) names.setMenu({ id: layer.id, el: cell.current });
  };

  // A press on the name becomes a drag once it moves up or down; until then it is a click.
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || readOnly) return;
    const target = event.target as HTMLElement;
    if (target.closest("input") || (target.closest("button") && !target.closest(".ly-pick"))) return;
    names.press.current = { id: layer.id, pointer: event.pointerId, y0: event.clientY, started: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const p = names.press.current;
    if (!p || p.pointer !== event.pointerId) return;
    if ((event.buttons & 1) === 0) {
      names.press.current = null;
      return;
    }
    if (!p.started) {
      if (Math.abs(event.clientY - p.y0) <= 3) return;
      p.started = true;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // A pointer the browser no longer knows: the drag follows it while it is over the name.
      }
      names.reorder.start(p.id, p.pointer, p.y0);
      return;
    }
    names.reorder.move(event.pointerId, event.clientY);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    const p = names.press.current;
    if (!p || p.pointer !== event.pointerId) return;
    names.press.current = null;
    if (p.started) names.reorder.end(event.pointerId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if ((event.target as HTMLElement).tagName === "INPUT") return;
    const stop = (): void => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (event.key === "F2" && !readOnly) {
      stop();
      names.setRenaming(layer.id);
      return;
    }
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      stop();
      openMenu();
      return;
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      stop();
      if (!readOnly) editor.run(moveStep(layer.id, event.key === "ArrowUp" ? -1 : 1, editor.store.getState().playhead));
      requestAnimationFrame(() => names.focus.focus(layer.id));
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "Home" || event.key === "End") {
      names.focus.onKeyDown(event, editor);
      if (event.defaultPrevented) event.stopPropagation();
    }
  };

  return (
    <div
      ref={cell}
      data-row={layer.id}
      className={["tl-name", "tln", on && "on", parent && "ed-child", layer.hidden && "ed-off", dragged && "ed-dragging"].filter(Boolean).join(" ")}
      title={layer.name}
      onClick={(e) => pick(editor, layer.id, names.rows, e)}
      onDoubleClick={() => !readOnly && names.setRenaming(layer.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    >
      <span className="tln-fold">
        {fold && (
          <button
            type="button"
            className="tld-exp"
            tabIndex={-1}
            aria-expanded={fold.open}
            aria-label={
              fold.kind === "group"
                ? fold.open
                  ? `Close ${layer.name}`
                  : `Open ${layer.name}`
                : fold.open
                  ? `Hide ${layer.name}'s properties`
                  : `Show ${layer.name}'s properties`
            }
            onClick={(e) => {
              e.stopPropagation();
              fold.toggle();
            }}
          >
            <Icon name={fold.open ? "down" : "right"} size="sm" />
          </button>
        )}
      </span>
      <Icon name={LAYER_ICON[layer.type]} size="sm" />
      {names.renaming === layer.id ? (
        <RenameInput
          name={layer.name}
          onDone={(name) => {
            names.setRenaming(null);
            if (name !== null) editor.run(renameLayer(layer.id, name));
            requestAnimationFrame(() => names.focus.focus(layer.id));
          }}
        />
      ) : (
        <button
          type="button"
          className={layer.type === "group" ? "ly-pick tln-pick strong" : "ly-pick tln-pick"}
          aria-pressed={on ? "true" : "false"}
          tabIndex={names.focus.tabbable === layer.id ? 0 : -1}
          ref={names.focus.ref(layer.id)}
        >
          {layer.name}
        </button>
      )}
      <button
        type="button"
        className="tln-btn"
        tabIndex={on ? 0 : -1}
        disabled={readOnly}
        aria-pressed={layer.hidden ? "true" : "false"}
        aria-label={eyeLabel(layer)}
        title={sound ? (layer.hidden ? "Muted" : "Mute this sound") : layer.hidden ? "Hidden: will not show on stream either" : "Hide"}
        onClick={(e) => {
          e.stopPropagation();
          editor.run(setHidden(layer.id, !layer.hidden));
        }}
      >
        <Icon name={sound ? (layer.hidden ? "volumeoff" : "volume") : layer.hidden ? "eyeoff" : "eye"} size="sm" />
      </button>
      <button
        type="button"
        className={locked ? "tln-btn on" : "tln-btn tln-unlocked"}
        tabIndex={on ? 0 : -1}
        disabled={readOnly || (!layer.locked && locked)}
        aria-pressed={layer.locked ? "true" : "false"}
        aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
        title={layer.locked ? "Locked: cannot be moved by accident" : locked ? "Locked with its group" : "Lock"}
        onClick={(e) => {
          e.stopPropagation();
          editor.run(setLocked(layer.id, !layer.locked));
        }}
      >
        <Icon name="lock" size="sm" />
      </button>
    </div>
  );
}

/** The menu of the name right-clicked, the line where a dragged layer will land, and what is moving. */
export function NamesOverlay({
  editor,
  names,
  extra,
  timeline,
}: {
  editor: EditorApi;
  names: LayerNames;
  /** More for one layer: showing or hiding its property rows. */
  extra: (layer: AnimationLayer) => EditorMenuItem[];
  timeline: RefObject<HTMLElement | null>;
}): ReactElement {
  const { menu, reorder } = names;
  const row = menu ? names.rows.find((r) => r.layer.id === menu.id) : undefined;
  let line: CSSProperties | null = null;
  const drag = reorder.drag;
  if (reorder.moving && drag?.target && timeline.current) {
    const els = [...timeline.current.querySelectorAll<HTMLElement>("[data-row]")];
    const base = timeline.current.getBoundingClientRect();
    const before = names.rows[drag.target.line];
    const el = before ? els.find((e) => e.dataset.row === before.layer.id) : els.at(-1);
    if (el) {
      const r = el.getBoundingClientRect();
      const top = (before ? r.top : r.bottom) - base.top;
      line = {
        top: top - 1,
        left: (timeline.current.parentElement?.scrollLeft ?? 0) + (drag.target.into ? 28 : 6),
        width: r.width - (drag.target.into ? 34 : 12),
      };
    }
  }
  const moving = drag ? names.rows.find((r) => r.layer.id === drag.id)?.layer : undefined;
  return (
    <>
      {line && <div className="tln-drop" style={line} />}
      {moving && reorder.moving && (
        <span className="sr-only" role="status">
          Moving {moving.name}
          {drag?.target?.into ? ` into "${drag.target.into.name}"` : ""}
        </span>
      )}
      {menu && row && (
        <EditorMenu
          label={`${row.layer.name} layer`}
          className="ed-layer-menu"
          align="left"
          opener={() => menu.el}
          items={[
            ...layerMenuItems(editor, row.layer, row.parent, () => names.setRenaming(row.layer.id)),
            ...extra(row.layer),
            { label: "Layers page", icon: "layers", divider: true, hint: "moves between groups", onSelect: () => editor.openScreen("layers") },
          ]}
          onClose={(back) => {
            names.setMenu(null);
            if (back) names.focus.focus(row.layer.id);
          }}
        />
      )}
    </>
  );
}

/** The names column's head: "Layers 23", Add layer, the Layers page, and the edge that sets the column's width. */
export function NamesHead({
  editor,
  count,
  width,
  readOnly,
  span,
}: {
  editor: EditorApi;
  count: number;
  width: number;
  readOnly: boolean;
  span: number;
}): ReactElement {
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  // A press on "+" while the menu is open closes it (the press outside), and must not open it again.
  const closedAt = useRef(0);
  const resize = useRef<{ pointer: number; x0: number; w0: number } | null>(null);
  return (
    <div className="tl-name tld-corner tln-head" style={{ gridRow: `span ${span}` }}>
      <b className="tln-title">Layers</b>
      <span className="small dim grow">{count}</span>
      <Tooltip text="Layers page: move layers between groups">
        <button type="button" className="btn ghost icon sm" aria-label="Layer management" onClick={() => editor.openScreen("layers")}>
          <Icon name="layers" size="sm" />
        </button>
      </Tooltip>
      <Tooltip text="Add layer">
        <button
          ref={addButton}
          type="button"
          className="btn ghost icon sm"
          aria-label="Add layer"
          aria-haspopup="menu"
          aria-expanded={adding ? "true" : "false"}
          disabled={readOnly}
          onClick={() => {
            if (performance.now() - closedAt.current > 300) setAdding(!adding);
          }}
        >
          <Icon name="plus" size="sm" />
        </button>
      </Tooltip>
      {adding && (
        <EditorMenu
          label="Add a layer"
          heading="Add a layer"
          className="ed-add-menu is-compact"
          align="left"
          items={addLayerItems(editor)}
          opener={() => addButton.current}
          onClose={(back) => {
            closedAt.current = performance.now();
            setAdding(false);
            if (back) addButton.current?.focus();
          }}
        />
      )}
      <div
        className="tln-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Width of the layer names"
        aria-valuemin={NAMES_W.min}
        aria-valuemax={NAMES_W.max}
        aria-valuenow={width}
        tabIndex={0}
        title="Drag to make the names wider or narrower"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          resize.current = { pointer: e.pointerId, x0: e.clientX, w0: width };
        }}
        onPointerMove={(e) => {
          const r = resize.current;
          if (r?.pointer === e.pointerId) setLayout({ namesWidth: r.w0 + e.clientX - r.x0 });
        }}
        onPointerUp={(e) => {
          if (resize.current?.pointer === e.pointerId) resize.current = null;
        }}
        onPointerCancel={() => (resize.current = null)}
        onDoubleClick={() => setLayout({ namesWidth: NAMES_W.start })}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          e.stopPropagation();
          setLayout({ namesWidth: width + (e.key === "ArrowRight" ? 16 : -16) });
        }}
      />
    </div>
  );
}
