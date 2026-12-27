/**
 * The layer lists (mock-ups S-A05 and S-A07). Layers stack like sheets of glass: the top of the
 * list is in front.
 *
 *   S-A05's Timeline view has no list of its own: the timeline's names are its layer list (UX-022,
 *   timeline-detail/name-cell.tsx), with the menu, the drag and the renaming from here.
 *   LayersPanel    S-A07 Layer management: "7 layers", Group, Add layer; each row with a grip to drag
 *                  it, its eye, its lock and its menu (Rename F2, Duplicate Ctrl D, Group with selected
 *                  Ctrl G, Remove from group, Bring to front, Send to back, Delete); a group opens and
 *                  closes; dragging shows where the layer will land, or "Moving into" a group.
 *
 * Keyboard: Up and Down move through the list (Shift and Ctrl add to the selection when clicking),
 * F2 renames, Alt + Up or Down moves the layer one place; Delete, Ctrl D and Ctrl G work everywhere
 * in the editor (editor-view.tsx).
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement, type RefObject } from "react";
import { Chip, Icon } from "@showsteward/ui";
import type { AnimationLayer, AssetKind, GroupLayer } from "@showsteward/protocol";
import {
  addLayer,
  bringToFront,
  duplicateLayers,
  groupLayers,
  moveLayer,
  moveStep,
  newAssetLayer,
  newParticleLayer,
  newShapeLayer,
  newTextLayer,
  removeFromGroup,
  removeLayers,
  renameLayer,
  sendToBack,
  setHidden,
  setLocked,
} from "./editor-commands.js";
import { LAYER_ICON, layersWord } from "./editor-format.js";
import { findPlace, layerCount, layerRows, MAX_LAYERS, roomFor, type LayerRow } from "./editor-model.js";
import { assetPicker } from "./editor-registry.js";
import { browseAssetsHref } from "./media/media-format.js";
import { primaryId } from "./editor-store.js";
import { EditorMenu, useRegistry, type EditorMenuItem } from "./editor-ui.js";
import { useEditorState, type EditorApi } from "./use-editor.js";

export const FULL = `Up to ${MAX_LAYERS} layers per animation keeps OBS smooth`;

/** Selects a row the way lists do: a click picks it, Ctrl adds or takes it away, Shift takes the run from the last one. */
export function pick(editor: EditorApi, id: string, rows: readonly LayerRow[], event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): void {
  const { selection } = editor.store.getState();
  if (event.ctrlKey || event.metaKey) {
    editor.store.select(selection.includes(id) ? selection.filter((s) => s !== id) : [...selection, id]);
    return;
  }
  const anchor = primaryId({ selection });
  if (event.shiftKey && anchor) {
    const a = rows.findIndex((r) => r.layer.id === anchor);
    const b = rows.findIndex((r) => r.layer.id === id);
    if (a >= 0 && b >= 0) {
      const run = rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.layer.id);
      editor.store.select([...run.filter((r) => r !== id), id]);
      return;
    }
  }
  editor.store.select([id]);
}

/** S-A07's "Add a layer" menu, for the Layers screen's button and S-A05's "+". */
export function addLayerItems(editor: EditorApi): EditorMenuItem[] {
  const state = editor.store.getState();
  const full = roomFor(state.doc) ? undefined : `${FULL}.`;
  const near = primaryId(state);
  const add = (make: () => Parameters<typeof addLayer>[0], toast: string): void => {
    if (editor.run(addLayer(make(), near, editor.store.getState().playhead, editor.boxes.now()))) editor.toaster.show({ kind: "done", title: toast });
  };
  const picker = assetPicker();
  const fromAsset =
    (kind: AssetKind, toast: string): (() => void) =>
    () => {
      if (!picker) return;
      void picker(kind, editor).then((asset) => {
        if (asset) add(() => newAssetLayer(editor.store.getState().doc, asset), toast);
      });
    };
  const asset = (label: string, icon: EditorMenuItem["icon"], hint: string, kind: AssetKind, what: string, toast: string): EditorMenuItem =>
    picker ? { label, icon, hint, disabled: full, onSelect: fromAsset(kind, toast) } : { label, icon, hint, later: what };
  return [
    { label: "Text", icon: "type", hint: "words and names", disabled: full, onSelect: () => add(() => newTextLayer(state.doc), "Text layer added") },
    asset("Image", "image", "PNG, JPG, WebP", "image", "Choosing a picture from your assets", "Image layer added"),
    asset("Video", "video", "see-through works", "video", "Choosing a video from your assets", "Video layer added"),
    { label: "Shape", icon: "max", hint: "box, circle, line", disabled: full, onSelect: () => add(() => newShapeLayer(state.doc), "Shape layer added") },
    {
      label: "Particles",
      icon: "sparkle",
      hint: "confetti and more",
      disabled: full,
      onSelect: () => add(() => newParticleLayer(state.doc), "Particles layer added"),
    },
    asset("Sound", "volume", "plays in OBS", "sound", "Choosing a sound from your assets", "Sound layer added"),
    { label: "Browse assets", icon: "folder", divider: true, onSelect: () => (location.hash = browseAssetsHref(editor.id)) },
  ];
}

/** Up/Down through a list's rows, with only the selected one in the Tab order. */
export function useRovingFocus(rows: readonly LayerRow[], selection: readonly string[]) {
  const refs = useRef(new Map<string, HTMLElement>());
  const primary = primaryId({ selection });
  const tabbable = rows.some((r) => r.layer.id === primary) ? primary : (rows[0]?.layer.id ?? null);
  return {
    tabbable,
    ref: (id: string) => (el: HTMLElement | null) => {
      if (el) refs.current.set(id, el);
      else refs.current.delete(id);
    },
    focus: (id: string) => refs.current.get(id)?.focus(),
    onKeyDown(event: KeyboardEvent<HTMLElement>, editor: EditorApi) {
      if ((event.target as HTMLElement).tagName === "INPUT") return;
      const at = rows.findIndex((r) => refs.current.get(r.layer.id) === document.activeElement);
      if (at < 0) return;
      let to: number;
      if (event.key === "ArrowDown") to = Math.min(rows.length - 1, at + 1);
      else if (event.key === "ArrowUp") to = Math.max(0, at - 1);
      else if (event.key === "Home") to = 0;
      else if (event.key === "End") to = rows.length - 1;
      else return;
      if (event.altKey) return;
      event.preventDefault();
      const id = rows[to]!.layer.id;
      if (event.shiftKey) pick(editor, id, rows, { shiftKey: true, ctrlKey: false, metaKey: false });
      else editor.store.select([id]);
      refs.current.get(id)?.focus();
    },
  };
}

// ---------- shared by S-A07 and the timeline's names (S-A05) ----------

/** A layer's menu (S-A07's More, the timeline names' right-click): Rename, Duplicate, Group with selected, Remove from group, Bring to front, Send to back, Delete. */
export function layerMenuItems(editor: EditorApi, layer: AnimationLayer, parent: GroupLayer | null, onRename: () => void): EditorMenuItem[] {
  const { doc, selection } = editor.store.getState();
  const t = editor.store.getState().playhead;
  const ids = selection.includes(layer.id) ? selection : [layer.id];
  const others = selection.filter((id) => id !== layer.id);
  return [
    { label: "Rename", icon: "edit", hint: "F2", onSelect: onRename },
    {
      label: "Duplicate",
      icon: "copy",
      hint: "Ctrl D",
      disabled: roomFor(doc, layer.type === "group" ? 1 + layer.children.length : 1) ? undefined : `${FULL}.`,
      onSelect: () => editor.run(duplicateLayers(ids)) && editor.toaster.show({ kind: "done", title: "Layer copied" }),
    },
    {
      label: "Group with selected",
      icon: "folder",
      hint: "Ctrl G",
      disabled:
        layer.type === "group" || others.length === 0
          ? "Select other layers first (Ctrl and click), then group them with this one."
          : roomFor(doc)
            ? undefined
            : `${FULL}.`,
      onSelect: () =>
        editor.run(groupLayers([...others, layer.id], t, editor.boxes.now())) &&
        editor.toaster.show({ kind: "done", title: `${others.length + 1} layers grouped` }),
    },
    {
      label: "Remove from group",
      icon: "x",
      disabled: parent || layer.type === "group" ? undefined : "This layer is not in a group.",
      onSelect: () => editor.run(removeFromGroup(layer.id, t, editor.boxes.now())),
    },
    { label: "Bring to front", icon: "up", divider: true, onSelect: () => editor.run(bringToFront(layer.id, t)) },
    { label: "Send to back", icon: "down", onSelect: () => editor.run(sendToBack(layer.id, t)) },
    {
      label: "Delete",
      icon: "trash",
      danger: true,
      divider: true,
      onSelect: () => editor.run(removeLayers([layer.id])) && editor.toaster.show({ kind: "done", title: "Layer removed. Undo with Ctrl Z" }),
    },
  ];
}

export interface LayerDrag {
  id: string;
  pointer: number;
  startY: number;
  dy: number;
  /** Where it would land: a parent (a group's id, or null for the top) and an index there, counted without it; `line` is the row it goes before. */
  target: { parent: string | null; index: number; line: number; into: GroupLayer | null } | null;
}

/**
 * Dragging a layer up or down the list to a new place, into or out of a group (S-A07's grip, the
 * timeline's names). The rows are found in `list` by their data-row; it is one undo step.
 */
export function useLayerDrag(editor: EditorApi, rows: readonly LayerRow[], closed: ReadonlySet<string>, list: RefObject<HTMLElement | null>) {
  const doc = useEditorState(editor.store, (s) => s.doc);
  const [drag, setDrag] = useState<LayerDrag | null>(null);
  const targetFor = (row: LayerRow, upper: boolean, into: boolean, movingGroup: boolean, id: string): LayerDrag["target"] => {
    const without = (ids: readonly { id: string }[]): string[] => ids.map((l) => l.id).filter((x) => x !== id);
    const line = rows.indexOf(row) + (upper ? 0 : 1);
    if (into && row.layer.type === "group") return { parent: row.layer.id, index: 0, line: line + (upper ? 1 : 0), into: row.layer };
    if (row.parent && !movingGroup) {
      const siblings = without(row.parent.children);
      const at = siblings.indexOf(row.layer.id);
      return { parent: row.parent.id, index: upper ? at : at + 1, line, into: row.parent };
    }
    const top = row.parent ?? row.layer;
    const tops = without(doc.layers);
    const at = tops.indexOf(top.id);
    // Below an open group's row means inside it, before its first layer.
    if (!upper && top.type === "group" && !row.parent && !movingGroup && !closed.has(top.id) && top.children.length > 0)
      return { parent: top.id, index: 0, line, into: top };
    return {
      parent: null,
      index: upper ? at : at + 1,
      line: upper ? line : rows.indexOf(rows.findLast((r) => r.layer.id === top.id || r.parent?.id === top.id)!) + 1,
      into: null,
    };
  };
  return {
    drag,
    /** Whether it has moved far enough to be a drag (the drop line shows). */
    moving: drag !== null && Math.abs(drag.dy) > 3,
    start(id: string, pointer: number, startY: number): void {
      if (editor.store.getState().readOnly) return;
      setDrag({ id, pointer, startY, dy: 0, target: null });
    },
    move(pointer: number, clientY: number): void {
      if (!drag || drag.pointer !== pointer || !list.current) return;
      const dy = clientY - drag.startY;
      const moving = findPlace(doc, drag.id);
      if (!moving) return;
      const els = [...list.current.querySelectorAll<HTMLElement>("[data-row]")];
      const visible = els
        .map((el) => ({ el, row: rows.find((r) => r.layer.id === el.dataset.row)! }))
        .filter((r) => r.row && r.row.layer.id !== drag.id && r.row.parent?.id !== drag.id);
      let target: LayerDrag["target"] = null;
      for (const { el, row } of visible) {
        const r = el.getBoundingClientRect();
        if (clientY > r.bottom) continue;
        const upper = clientY < r.top + r.height / 2;
        const isGroup = row.layer.type === "group" && moving.layer.type !== "group";
        const into = isGroup && clientY > r.top + r.height * 0.3 && clientY < r.top + r.height * 0.7;
        target = targetFor(row, upper, into, moving.layer.type === "group", drag.id);
        break;
      }
      target ??= { parent: null, index: doc.layers.filter((l) => l.id !== drag.id).length, line: rows.length, into: null };
      setDrag({ ...drag, dy, target });
    },
    /** Lets go: moves the layer when it was dragged; true when it was. */
    end(pointer: number): boolean {
      if (!drag || drag.pointer !== pointer) return false;
      const target = drag.target;
      setDrag(null);
      if (!target || Math.abs(drag.dy) <= 3) return false;
      editor.run(moveLayer(drag.id, target.parent, target.index, editor.store.getState().playhead, editor.boxes.now()));
      return true;
    },
    cancel(): void {
      setDrag(null);
    },
  };
}

// ---------- S-A07: Layer management ----------

export function LayersPanel({ editor, addMenu, onAddMenu }: { editor: EditorApi; addMenu: boolean; onAddMenu: (open: boolean) => void }): ReactElement {
  useRegistry();
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const selection = useEditorState(store, (s) => s.selection);
  const readOnly = useEditorState(store, (s) => s.readOnly);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const menuButtons = useRef(new Map<string, HTMLButtonElement>());
  const all = layerRows(doc);
  const rows = all.filter((r) => !r.parent || !closed.has(r.parent.id));
  const focus = useRovingFocus(rows, selection);
  const reorder = useLayerDrag(editor, rows, closed, list);
  const drag = reorder.drag;
  const t = (): number => store.getState().playhead;
  const count = layerCount(doc);
  const full = !roomFor(doc);

  const groupable = selection.length > 0 && selection.every((id) => findPlace(doc, id)?.layer.type !== "group");
  const group = (): void => {
    const n = selection.length;
    if (editor.run(groupLayers(selection, t(), editor.boxes.now())))
      editor.toaster.show({ kind: "done", title: n === 1 ? "Layer grouped" : `${n} layers grouped` });
  };

  const menuItems = (layer: AnimationLayer, parent: GroupLayer | null): EditorMenuItem[] => layerMenuItems(editor, layer, parent, () => setRenaming(layer.id));

  // ---- dragging to reorder, by the grip ----
  const onGripDown = (event: PointerEvent<HTMLElement>, id: string): void => {
    if (readOnly || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    editor.store.select([id]);
    reorder.start(id, event.pointerId, event.clientY);
  };
  const onGripMove = (event: PointerEvent<HTMLElement>): void => reorder.move(event.pointerId, event.clientY);
  const onGripUp = (event: PointerEvent<HTMLElement>): void => void reorder.end(event.pointerId);

  const onListKey = (event: KeyboardEvent<HTMLElement>): void => {
    if ((event.target as HTMLElement).tagName === "INPUT") return;
    const id = primaryId({ selection });
    if (event.key === "F2" && id) {
      event.preventDefault();
      setRenaming(id);
      return;
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown") && id) {
      event.preventDefault();
      editor.run(moveStep(id, event.key === "ArrowUp" ? -1 : 1, t()));
      requestAnimationFrame(() => focus.focus(id));
      return;
    }
    focus.onKeyDown(event, editor);
  };

  const moving = drag ? findPlace(doc, drag.id)?.layer : undefined;
  return (
    <aside className="pane ed-layers" aria-label="Layers">
      <div className="pane-h">
        <h3 aria-level={2}>Layers</h3>
        <span className="small dim">{layersWord(count)}</span>
        <span className="spacer" />
        <button
          type="button"
          className="btn ghost sm"
          onClick={group}
          disabled={!groupable || full || readOnly}
          title={groupable ? undefined : "Select the layers to group first (Ctrl and click to choose more than one)."}
        >
          <Icon name="folder" size="sm" /> Group
        </button>
        <button
          ref={addButton}
          type="button"
          className="btn sm primary"
          aria-haspopup="menu"
          aria-expanded={addMenu ? "true" : "false"}
          onClick={() => onAddMenu(!addMenu)}
          disabled={readOnly}
          title={full ? `${FULL}; this one has ${count}.` : undefined}
        >
          <Icon name="plus" size="sm" /> Add layer
        </button>
      </div>
      <div className="scroll grow ed-layer-list" ref={list} role="list" aria-label="Layers, front to back" onKeyDown={onListKey}>
        {rows.map((row, i) => {
          const { layer, parent } = row;
          const on = selection.includes(layer.id);
          const dragged = drag?.id === layer.id || (drag && parent?.id === drag.id);
          const sound = layer.type === "sound";
          const isGroup = layer.type === "group";
          return [
            drag?.target && drag.target.line === i && Math.abs(drag.dy) > 3 ? (
              <div key="drop" className={drag.target.into ? "dropline" : "dropline top"} />
            ) : null,
            <div
              key={layer.id}
              data-row={layer.id}
              role="listitem"
              className={["ly", on && "on", parent && "in", layer.hidden && "off", dragged && "ed-dragging"].filter(Boolean).join(" ")}
              style={drag?.id === layer.id && Math.abs(drag.dy) > 3 ? { transform: `translate(14px, ${drag.dy}px)` } : undefined}
              onClick={(e) => pick(editor, layer.id, rows, e)}
              onDoubleClick={() => !readOnly && setRenaming(layer.id)}
            >
              <span
                className="ed-grip"
                aria-hidden="true"
                onPointerDown={(e) => onGripDown(e, layer.id)}
                onPointerMove={onGripMove}
                onPointerUp={onGripUp}
                onPointerCancel={onGripUp}
              >
                <Icon name="grip" size="sm" />
              </span>
              {isGroup && (
                <button
                  type="button"
                  className="ly-twist"
                  tabIndex={-1}
                  aria-label={closed.has(layer.id) ? `Open ${layer.name}` : `Close ${layer.name}`}
                  aria-expanded={closed.has(layer.id) ? "false" : "true"}
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = new Set(closed);
                    if (next.has(layer.id)) next.delete(layer.id);
                    else next.add(layer.id);
                    setClosed(next);
                  }}
                >
                  <Icon name={closed.has(layer.id) ? "right" : "down"} size="sm" />
                </button>
              )}
              <Icon name={LAYER_ICON[layer.type]} size="sm" />
              {renaming === layer.id ? (
                <RenameInput
                  name={layer.name}
                  onDone={(name) => {
                    setRenaming(null);
                    if (name !== null) editor.run(renameLayer(layer.id, name));
                    requestAnimationFrame(() => focus.focus(layer.id));
                  }}
                />
              ) : (
                <button
                  type="button"
                  className={isGroup ? "ly-pick grow truncate strong" : "ly-pick grow truncate"}
                  aria-pressed={on ? "true" : "false"}
                  tabIndex={focus.tabbable === layer.id ? 0 : -1}
                  ref={focus.ref(layer.id)}
                >
                  {layer.name}
                </button>
              )}
              {isGroup && <span className="small dim">{layer.children.length}</span>}
              {layer.locked && <Chip className="ed-chip">Locked</Chip>}
              {layer.hidden && !sound && <Chip className="ed-chip">Hidden</Chip>}
              {sound && <span className="small dim">{layer.hidden ? "Muted" : "Sound"}</span>}
              {drag?.id === layer.id && drag.target?.into && <span className="small dim">Moving into "{drag.target.into.name}"</span>}
              <button
                type="button"
                className="btn ghost icon sm"
                tabIndex={on ? 0 : -1}
                disabled={readOnly}
                aria-pressed={layer.hidden ? "true" : "false"}
                aria-label={sound ? (layer.hidden ? `Unmute ${layer.name}` : `Mute ${layer.name}`) : layer.hidden ? `Show ${layer.name}` : `Hide ${layer.name}`}
                title={sound ? "Mute this sound" : layer.hidden ? "Hidden: will not show on stream either" : "Hide"}
                onClick={(e) => {
                  e.stopPropagation();
                  editor.run(setHidden(layer.id, !layer.hidden));
                }}
              >
                <Icon name={sound ? "volume" : layer.hidden ? "eyeoff" : "eye"} size="sm" />
              </button>
              <button
                type="button"
                className={layer.locked ? "btn ghost icon sm on" : "btn ghost icon sm ed-unlocked"}
                tabIndex={on ? 0 : -1}
                disabled={readOnly}
                aria-pressed={layer.locked ? "true" : "false"}
                aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                title={layer.locked ? "Locked: cannot be moved by accident" : "Lock"}
                onClick={(e) => {
                  e.stopPropagation();
                  editor.run(setLocked(layer.id, !layer.locked));
                }}
              >
                <Icon name="lock" size="sm" />
              </button>
              <button
                ref={(el) => {
                  if (el) menuButtons.current.set(layer.id, el);
                  else menuButtons.current.delete(layer.id);
                }}
                type="button"
                className="btn ghost icon sm"
                tabIndex={on ? 0 : -1}
                disabled={readOnly}
                aria-label={`More for ${layer.name}`}
                aria-haspopup="menu"
                aria-expanded={menuFor === layer.id ? "true" : "false"}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!selection.includes(layer.id)) editor.store.select([layer.id]);
                  setMenuFor(menuFor === layer.id ? null : layer.id);
                }}
              >
                <Icon name="more" size="sm" />
              </button>
              {menuFor === layer.id && (
                <EditorMenu
                  label={`${layer.name} layer`}
                  className="ed-layer-menu"
                  opener={() => menuButtons.current.get(layer.id)}
                  items={menuItems(layer, parent)}
                  onClose={(back) => {
                    setMenuFor(null);
                    if (back) menuButtons.current.get(layer.id)?.focus();
                  }}
                />
              )}
            </div>,
          ];
        })}
        {drag?.target && drag.target.line === rows.length && Math.abs(drag.dy) > 3 && <div className="dropline top" />}
        {rows.length === 0 && <p className="small muted ed-empty">No layers yet. Use Add layer to put words, shapes or particles on the stage.</p>}
        {moving && (
          <span className="sr-only" role="status">
            Moving {moving.name}
          </span>
        )}
      </div>
      <div className="transport small muted">
        <Icon name="info" size="sm" /> Hidden layers are left out on stream too. Locked layers still play; they just cannot be moved by accident.
      </div>
      {addMenu && (
        <EditorMenu
          label="Add a layer"
          heading="Add a layer"
          className="ed-add-menu"
          opener={() => addButton.current}
          items={addLayerItems(editor)}
          onClose={(back) => {
            onAddMenu(false);
            if (back) addButton.current?.focus();
          }}
        />
      )}
    </aside>
  );
}

export function RenameInput({ name, onDone }: { name: string; onDone: (name: string | null) => void }): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const finish = (value: string | null): void => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  return (
    <input
      ref={input}
      className="input grow ed-rename"
      defaultValue={name}
      maxLength={80}
      aria-label="Layer name"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(e.currentTarget.value);
        if (e.key === "Escape") finish(null);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}
