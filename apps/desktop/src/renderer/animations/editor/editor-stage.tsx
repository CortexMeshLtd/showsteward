/**
 * The editor's stage (mock-ups S-A05 and S-A07): the animation at the playhead, drawn by the real
 * player (editor-player.ts), with the selection on top.
 *
 *   simple   S-A05 Simple view: a big preview "Over a sample game" (or plain), nothing to drag.
 *   edit     S-A05 Timeline view: the selected layer outlined with corner handles to resize and a
 *            round handle above to turn it; drag a layer to move it; "Centred on the stage" with a
 *            guide when the selected layer is centred (a move snaps to the centre; hold Alt to move
 *            freely). UX-079: only the chosen layer's name is drawn (filled in pink, under its box),
 *            and the layer under the pointer is outlined and named; holding Alt, or Outlines, outlines
 *            and names every layer that is hard to see (particles, shapes, pictures), names that would
 *            sit on top of each other stacked one under the last (editor-stage-labels.ts). UX-022:
 *            "1920 × 1080", Fit / 50% / 100% and Outlines sit in the stage area's bottom right corner
 *            and the chip in its bottom left, over the checkerboard, so the stage has that height.
 *   layers   S-A07: as edit, without the turn handle, with the selected layer's group outlined.
 *
 * The stage fills its area (UX-078: no cap unless a screen gives one), keeping the document's shape.
 * Where the area has no height of its own (the Simple view stacked under 1,100 px), `--ed-fit: width`
 * on it says to fit the width, up to its max-height. Outlines are measured again whenever the player's
 * box changes size, a frame after the player has fitted itself, so they match after a resize.
 *
 * Moves follow the editor's one rule (editor-model.ts): a keyframe at the playhead if the property has
 * keyframes, otherwise its one value. A drag is shown with a CSS transform on the player's own
 * elements and becomes one command, one undo step, when it ends; the arrow keys nudge by 1 px
 * (Shift: 10 px).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement } from "react";
import { Chip, Segmented } from "@showsteward/ui";
import type { AnimationLayer, GroupLayer, VisualLayer } from "@showsteward/protocol";
import { sampleLayer, shownAt, type Vec } from "@showsteward/player";
import { addLayer, newTextLayer, transformLayers } from "./editor-commands.js";
import { findPlace, isVisual, layerMiddle, layerRows, placedByGroup } from "./editor-model.js";
import type { LayerBoxes } from "./editor-place.js";
import { createEditorPlayer, type EditorPlayer } from "./editor-player.js";
import { stackLabels, stageMarks, type LabelPlace } from "./editor-stage-labels.js";
import { primaryId } from "./editor-store.js";
import { useEditorState, type EditorApi } from "./use-editor.js";

export type StageVariant = "simple" | "edit" | "layers";
export type StageZoom = "fit" | 0.5 | 1;
export type StageTool = "move" | "text" | "image";

/** A layer's box as drawn, in CSS px from the stage's top-left corner. */
interface Drawn {
  readonly layer: AnimationLayer;
  readonly parent: GroupLayer | null;
  readonly cx: number;
  readonly cy: number;
  /** Its middle in stage px: worked out from the document for a layer placed by itself, else as drawn. */
  readonly middle: Vec;
  readonly w: number;
  readonly h: number;
  /** Degrees, clockwise. */
  readonly rot: number;
  /** On show at the playhead. */
  readonly shown: boolean;
}

type Drag = {
  kind: "move" | "scale" | "rotate";
  ids: string[];
  pointer: number;
  start: Vec;
  /** The primary box's centre when the drag began, CSS px. */
  centre: Vec;
  /** The same, in stage px (Drawn.middle), and how many stage px one CSS px is: a move snaps in stage px, exactly. */
  middle: Vec;
  perPx: number;
  moved: boolean;
  change: { move?: Vec; scale?: number; rotate?: number };
};

const SNAP_PX = 6;
/** A layer this close to the middle, stage px, is "Centred on the stage". */
const CENTRED_PX = 0.5;

/** A name's distance from its box's edge (border and padding), and its line's height (app.css "stage layer names"). */
const LABEL_INSET = 5.5;
const LABEL_H = 14;
/** The selected layer's name has 4 px of pink either side. */
const TAG_PAD = 4;
/** The chosen layer's name sits this far under its box (above it when there is no room under). */
const TAG_GAP = 4;

/**
 * Where a layer's name sits (S-A05: particles at the top left of their box, others at the bottom
 * left; S-A07: a group at the top right; the chosen layer under its box, or over it at the stage's foot).
 */
type LabelCorner = "top" | "bottom" | "end" | "under" | "over";

interface StageLabel {
  readonly key: string;
  readonly text: string;
  readonly box: Drawn;
  readonly corner: LabelCorner;
  /** Filled in pink (the primary selection), or pink text (another selected layer). */
  readonly sel: "primary" | "other" | null;
}

let measurer: CanvasRenderingContext2D | null | undefined;
/** A name's width in CSS px, at the stage's 11 px semibold. */
const textWidth = (text: string, family: string): number => {
  if (measurer === undefined) measurer = document.createElement("canvas").getContext("2d");
  if (!measurer) return text.length * 6.5;
  measurer.font = `600 11px ${family}`;
  return measurer.measureText(text).width;
};

/** Where a name is drawn on the stage before it is stacked: its box's corner, turned with the box. */
const placeOf = (l: StageLabel, family: string): LabelPlace => {
  const w = textWidth(l.text, family) + (l.sel === "primary" ? TAG_PAD * 2 : 0);
  const { cx, cy, w: bw, h: bh, rot } = l.box;
  const outside = l.corner === "under" || l.corner === "over";
  const lx = l.corner === "end" ? bw / 2 - LABEL_INSET - w : outside ? -bw / 2 : -bw / 2 + LABEL_INSET;
  const ly =
    l.corner === "bottom"
      ? bh / 2 - LABEL_INSET - LABEL_H
      : l.corner === "under"
        ? bh / 2 + TAG_GAP
        : l.corner === "over"
          ? -bh / 2 - TAG_GAP - LABEL_H
          : -bh / 2 + LABEL_INSET;
  const a = (rot * Math.PI) / 180;
  return {
    id: l.key,
    x: cx + lx * Math.cos(a) - ly * Math.sin(a),
    y: cy + lx * Math.sin(a) + ly * Math.cos(a),
    w,
    h: LABEL_H,
    dir: l.corner === "bottom" || l.corner === "over" ? -1 : 1,
  };
};

const insideRotated = (p: Vec, d: Drawn): boolean => {
  const a = (-d.rot * Math.PI) / 180;
  const x = p[0] - d.cx;
  const y = p[1] - d.cy;
  const lx = x * Math.cos(a) - y * Math.sin(a);
  const ly = x * Math.sin(a) + y * Math.cos(a);
  return Math.abs(lx) <= d.w / 2 + 2 && Math.abs(ly) <= d.h / 2 + 2;
};

const isTyping = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

export interface EditorStageProps {
  editor: EditorApi;
  variant: StageVariant;
  /** The most the stage is drawn wide, CSS px; none fills the area (UX-078). */
  maxWidth?: number;
  tool?: StageTool;
  /** With a tool other than "move": where on the stage (stage px) the streamer clicked. */
  onPlace?: (at: Vec) => void;
}

/** Outlines on (UX-079): kept while the editor is open, from one view to the next. */
let outlinesOn = false;

/** Whether Alt is held, while `on`: Alt shows every outline (UX-079). Let go when the window loses focus. */
function useAltHeld(on: boolean): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on) return;
    const key = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Alt") setHeld(event.type === "keydown");
      else if (!event.altKey) setHeld(false);
    };
    const off = (): void => setHeld(false);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", off);
    };
  }, [on]);
  return on && held;
}

export function EditorStage({ editor, variant, maxWidth, tool = "move", onPlace }: EditorStageProps): ReactElement {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const selection = useEditorState(store, (s) => s.selection);
  const playhead = useEditorState(store, (s) => s.playhead);
  const playing = useEditorState(store, (s) => s.playing);
  const readOnly = useEditorState(store, (s) => s.readOnly);
  const [zoom, setZoom] = useState<StageZoom>("fit");
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<EditorPlayer | null>(null);
  const [k, setK] = useState(0);
  const [drawn, setDrawn] = useState<readonly Drawn[]>([]);
  const [broken, setBroken] = useState(false);
  const drag = useRef<Drag | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [outlines, setOutlines] = useState(outlinesOn);
  const alt = useAltHeld(variant !== "simple");
  const { W, H } = { W: doc.stage.width, H: doc.stage.height };
  const variables = editor.tries[editor.tryIndex]?.variables ?? doc.samples;

  // ---- the size the stage is drawn at: as big as its area allows (UX-078), the corner controls over it (UX-022) ----
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fit = (): void => {
      const style = getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      // An area with no height of its own fits the width, up to its max-height.
      const byWidth = style.getPropertyValue("--ed-fit").trim() === "width";
      const most = parseFloat(style.maxHeight);
      const high = byWidth ? (Number.isFinite(most) ? most : Infinity) : el.clientHeight;
      const room = Math.max(0, Math.min((el.clientWidth - padX) / W, (high - padY) / H, (maxWidth ?? Infinity) / W));
      setK(zoom === "fit" ? room : zoom);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    // A max-height in vh changes with the window, which a stage smaller than it never sees.
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [W, H, zoom, maxWidth]);

  // ---- measuring what the player drew, for the outlines and for clicking on layers ----
  const measureFrame = useRef(0);
  const measure = useCallback((): void => {
    cancelAnimationFrame(measureFrame.current);
    measureFrame.current = requestAnimationFrame(() => {
      const box = stage.current;
      const root = host.current;
      if (!box || !root) return;
      const origin = box.getBoundingClientRect();
      const state = store.getState();
      const t = state.playhead;
      const scale = origin.width / state.doc.stage.width;
      // The player's own stage, which it fits to whole CSS px: drawn boxes turn into stage px by it.
      const drawnStage = root.querySelector<HTMLElement>(":scope > .ss-anim")?.getBoundingClientRect();
      const perPx = drawnStage && drawnStage.width > 0 ? state.doc.stage.width / drawnStage.width : 1 / (scale || 1);
      const live = drag.current;
      /** A layer's middle in stage px: from the document (with a move being dragged) for one placed by itself, else as drawn. */
      const middle = (layer: VisualLayer, parent: GroupLayer | null, x: number, y: number): Vec => {
        const change = live?.ids.includes(layer.id) ? live.change : null;
        if (parent || layer.type === "group" || change?.scale !== undefined || change?.rotate !== undefined) return [x * perPx, y * perPx];
        const at = layerMiddle(layer, t, state.doc);
        return change?.move ? [at[0] + change.move[0], at[1] + change.move[1]] : at;
      };
      const out: Drawn[] = [];
      for (const { layer, parent } of layerRows(state.doc)) {
        if (!isVisual(layer) || layer.hidden || parent?.hidden) continue;
        const el = root.querySelector<HTMLElement>(`.ss-anim__layer[data-layer="${CSS.escape(layer.id)}"] > .ss-anim__box`);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const own = sampleLayer(layer, t, state.doc);
        const up = parent ? sampleLayer(parent, t, state.doc) : null;
        const sx = Math.abs(own.scale[0] * (up?.scale[0] ?? 1));
        const sy = Math.abs(own.scale[1] * (up?.scale[1] ?? 1));
        const cx = rect.left + rect.width / 2 - origin.left;
        const cy = rect.top + rect.height / 2 - origin.top;
        const shownLeft = (drawnStage?.left ?? origin.left) - origin.left;
        const shownTop = (drawnStage?.top ?? origin.top) - origin.top;
        out.push({
          layer,
          parent,
          cx,
          cy,
          middle: middle(layer, parent, cx - shownLeft, cy - shownTop),
          w: el.offsetWidth * sx * scale,
          h: el.offsetHeight * sy * scale,
          rot: own.rotation + (up?.rotation ?? 0),
          shown: shownAt(layer, t, state.doc.durationMs) && (!parent || shownAt(parent, t, state.doc.durationMs)),
        });
      }
      setDrawn(out);
    });
  }, [store]);
  useEffect(() => () => cancelAnimationFrame(measureFrame.current), []);
  // UX-079: measured again whenever the player's box changes size (a window restored or maximised). The
  // player fits itself to the box in its own ResizeObserver, which may run after a measure made in the same
  // frame; measure() reads in the next frame, after it.
  useEffect(() => {
    const el = host.current;
    if (!el || variant === "simple") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, variant]);

  // ---- the player ----
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const p = createEditorPlayer(el, () => {
      const s = store.getState();
      if (s.loop) {
        p.seek(0);
        p.play();
        return;
      }
      store.setPlaying(false);
      store.tick(s.doc.durationMs);
    });
    player.current = p;
    const boxes = (): LayerBoxes => new Map(p.layout()?.layers.map((l) => [l.id, l.box]));
    editor.boxes.from = boxes;
    let last = { seek: store.getState().seekCount, playing: store.getState().playing };
    const stop = store.subscribe(() => {
      const s = store.getState();
      if (s.seekCount !== last.seek) p.seek(s.playhead);
      if (s.playing !== last.playing) {
        if (s.playing) p.play();
        else p.pause();
      }
      last = { seek: s.seekCount, playing: s.playing };
    });
    return () => {
      stop();
      p.stop();
      player.current = null;
      if (editor.boxes.from === boxes) editor.boxes.from = null;
    };
  }, [store, editor.boxes]);

  // A changed document or sample builds the stage again, at most once a frame.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      try {
        player.current?.show(doc, variables, store.getState().playhead);
        setBroken(false);
      } catch {
        setBroken(true);
      }
      drag.current = null;
      measure();
    });
    return () => cancelAnimationFrame(id);
  }, [doc, variables, store, measure]);

  // While playing, the playhead follows the player.
  useEffect(() => {
    if (!playing) return;
    let id = requestAnimationFrame(function follow() {
      const p = player.current;
      if (p) store.tick(p.time());
      id = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(id);
  }, [playing, store]);

  useEffect(measure, [playhead, selection, k, measure]);

  // ---- dragging ----
  const primary = primaryId({ selection });
  const primaryDrawn = drawn.find((d) => d.layer.id === primary);
  const elementsOf = (id: string): { outer: HTMLElement | null; box: HTMLElement | null } => {
    const outer = host.current?.querySelector<HTMLElement>(`.ss-anim__layer[data-layer="${CSS.escape(id)}"]`) ?? null;
    return { outer, box: outer?.querySelector<HTMLElement>(":scope > .ss-anim__box") ?? null };
  };
  const clearPreview = (ids: readonly string[]): void => {
    for (const id of ids) {
      const { outer, box } = elementsOf(id);
      outer?.style.removeProperty("transform");
      box?.style.removeProperty("transform");
    }
  };

  /** The layers a drag moves: a layer its group places moves its group; locked layers stay. */
  const moversOf = (ids: readonly string[]): string[] => {
    const out: string[] = [];
    for (const id of ids) {
      const place = findPlace(doc, id);
      if (!place || !isVisual(place.layer)) continue;
      const target = placedByGroup(place.layer, place.parent) && place.parent ? place.parent : place.layer;
      if (!target.locked && !out.includes(target.id)) out.push(target.id);
    }
    return out;
  };

  const point = (event: PointerEvent): Vec => {
    const r = stage.current!.getBoundingClientRect();
    return [event.clientX - r.left, event.clientY - r.top];
  };

  /** The layer a click at `at` chooses: shown, not a group, not locked; the first in the list's order. */
  const hitAt = (at: Vec): Drawn | null => drawn.find((d) => d.shown && d.layer.type !== "group" && !d.layer.locked && insideRotated(at, d)) ?? null;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (variant === "simple" || event.button !== 0 || !stage.current) return;
    stage.current.focus({ preventScroll: true });
    const at = point(event);
    if (tool !== "move") {
      if (k > 0) onPlace?.([Math.round(at[0] / k), Math.round(at[1] / k)]);
      return;
    }
    const handle = (event.target as HTMLElement).dataset.handle as Drag["kind"] | undefined;
    let ids: readonly string[] = selection;
    if (!handle) {
      const id = hitAt(at)?.layer.id ?? null;
      if (!id) {
        store.select([]);
        return;
      }
      if (event.shiftKey || event.ctrlKey || event.metaKey) {
        ids = selection.includes(id) ? selection.filter((s) => s !== id) : [...selection, id];
        store.select(ids);
        return;
      }
      if (!selection.includes(id)) ids = [id];
      store.select([...ids.filter((s) => s !== id), id]);
    }
    if (readOnly) return;
    const movers = moversOf(handle && handle !== "move" ? [primary ?? ""] : ids);
    if (movers.length === 0) return;
    const centreOf = (primaryDrawn && handle ? primaryDrawn : drawn.find((d) => d.layer.id === (ids.at(-1) ?? ""))) ?? null;
    const shown = host.current?.querySelector<HTMLElement>(":scope > .ss-anim")?.getBoundingClientRect();
    const perPx = shown && shown.width > 0 ? W / shown.width : 1 / k;
    drag.current = {
      kind: handle ?? "move",
      ids: movers,
      pointer: event.pointerId,
      start: at,
      centre: centreOf ? [centreOf.cx, centreOf.cy] : at,
      middle: centreOf ? centreOf.middle : [at[0] * perPx, at[1] * perPx],
      perPx,
      moved: false,
      change: {},
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d && variant !== "simple" && stage.current) {
      // UX-079: the layer under the pointer is outlined and named.
      const over = hitAt(point(event))?.layer.id ?? null;
      if (over !== hovered) setHovered(over);
      return;
    }
    if (!d || d.pointer !== event.pointerId || k <= 0) return;
    const at = point(event);
    if (!d.moved && Math.hypot(at[0] - d.start[0], at[1] - d.start[1]) < 3) return;
    d.moved = true;
    if (d.kind === "move") {
      // In stage px, so a move that snaps puts the layer's middle exactly on the stage's.
      let dx = (at[0] - d.start[0]) * d.perPx;
      let dy = (at[1] - d.start[1]) * d.perPx;
      if (!event.altKey) {
        const near = SNAP_PX * d.perPx;
        if (Math.abs(d.middle[0] + dx - W / 2) < near) dx = W / 2 - d.middle[0];
        if (Math.abs(d.middle[1] + dy - H / 2) < near) dy = H / 2 - d.middle[1];
      }
      d.change = { move: [dx, dy] };
      for (const id of d.ids) {
        const { outer } = elementsOf(id);
        outer?.style.setProperty("transform", `translate(${dx}px, ${dy}px)`);
      }
    } else if (d.kind === "scale") {
      const before = Math.hypot(d.start[0] - d.centre[0], d.start[1] - d.centre[1]) || 1;
      const now = Math.hypot(at[0] - d.centre[0], at[1] - d.centre[1]);
      const factor = Math.max(0.05, Math.round((now / before) * 1000) / 1000);
      d.change = { scale: factor };
      for (const id of d.ids) elementsOf(id).box?.style.setProperty("transform", `scale(${factor})`);
    } else {
      const angle = (p: Vec): number => (Math.atan2(p[1] - d.centre[1], p[0] - d.centre[0]) * 180) / Math.PI;
      let deg = angle(at) - angle(d.start);
      if (event.shiftKey) deg = Math.round(deg / 15) * 15;
      deg = Math.round(deg * 10) / 10;
      d.change = { rotate: deg };
      for (const id of d.ids) elementsOf(id).box?.style.setProperty("transform", `rotate(${deg}deg)`);
    }
    measure();
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const changed = d.moved && editor.run(transformLayers(d.ids, d.change, store.getState().playhead));
    // A change builds the stage again, which takes the preview away; otherwise take it away now.
    if (!changed) {
      clearPreview(d.ids);
      drag.current = null;
      measure();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (variant === "simple" || isTyping(event.target)) return;
    const steps: Record<string, Vec> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = steps[event.key];
    if (!step || selection.length === 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const n = event.shiftKey ? 10 : 1;
    editor.run(transformLayers(selection, { move: [step[0] * n, step[1] * n] }, store.getState().playhead, "nudge"));
  };

  // ---- what is drawn over the player ----
  const sel = new Set(selection);
  const centred =
    primaryDrawn && k > 0
      ? { x: Math.abs(primaryDrawn.middle[0] - W / 2) <= CENTRED_PX, y: Math.abs(primaryDrawn.middle[1] - H / 2) <= CENTRED_PX }
      : { x: false, y: false };
  const boxStyle = (d: Drawn): CSSProperties => ({
    left: d.cx - d.w / 2,
    top: d.cy - d.h / 2,
    width: d.w,
    height: d.h,
    transform: d.rot ? `rotate(${d.rot}deg)` : undefined,
  });
  const group = variant === "layers" && primaryDrawn?.parent ? drawn.find((d) => d.layer.id === primaryDrawn.parent?.id) : undefined;
  const zoomed = zoom !== "fit";
  const stageClass = [
    "stage",
    variant === "simple" && editor.backdrop === "game" ? "game" : "checker",
    "ed-stage",
    variant !== "simple" && tool !== "move" && "ed-placing",
  ]
    .filter(Boolean)
    .join(" ");
  const name = doc.name;
  // UX-079: what is outlined and named; every hard-to-see layer only while Alt is held (not while it frees a move) or with Outlines.
  const all = outlines || (alt && !drag.current?.moved);
  const marks = stageMarks(
    drawn.map((d) => ({ id: d.layer.id, kind: d.layer.type === "text" || d.layer.type === "group" ? d.layer.type : "other" })),
    { primary: primary ?? null, selected: sel, hovered, all },
  );
  /** A name outside its box: under it, or over it where the stage's foot would cut it off. */
  const outside = (d: Drawn): LabelCorner => (d.cy + d.h / 2 + TAG_GAP + LABEL_H > H * k ? "over" : "under");
  const labels: StageLabel[] =
    variant === "simple"
      ? []
      : [
          ...drawn
            .filter((d) => marks.names.has(d.layer.id))
            .map((d): StageLabel => ({
              key: d.layer.id,
              text: d.layer.name,
              box: d,
              // The chosen layer's name, and a text layer's, sit outside the box, so they cover nothing in it.
              corner: d.layer.id === primary || d.layer.type === "text" ? outside(d) : d.layer.type === "particles" ? "top" : "bottom",
              sel: d.layer.id === primary ? "primary" : sel.has(d.layer.id) ? "other" : null,
            })),
          ...(group ? [{ key: `group:${group.layer.id}`, text: `Group: ${group.layer.name}`, box: group, corner: "end", sel: null } satisfies StageLabel] : []),
        ];
  const family = stage.current ? getComputedStyle(stage.current).fontFamily : "sans-serif";
  const offsets = stackLabels(labels.map((l) => placeOf(l, family)));
  const labelOf = (key: string): ReactElement | null => {
    const l = labels.find((x) => x.key === key);
    if (!l) return null;
    const by = offsets.get(key) ?? 0;
    const className = ["ed-label", `ed-label-${l.corner}`, l.sel && `ed-label-${l.sel}`].filter(Boolean).join(" ");
    return (
      <span className={className} style={by ? { transform: `translateY(${l.corner === "bottom" || l.corner === "over" ? -by : by}px)` } : undefined}>
        {l.text}
      </span>
    );
  };

  return (
    <div className={zoomed ? "stagewrap ed-wrap ed-zoomed" : "stagewrap ed-wrap"} ref={wrap} data-variant={variant}>
      <div
        ref={stage}
        className={stageClass}
        style={{ width: W * k, height: H * k, aspectRatio: "auto" }}
        tabIndex={variant === "simple" ? undefined : 0}
        role={variant === "simple" ? "img" : "group"}
        aria-label={
          variant === "simple"
            ? `Preview of ${name} ${editor.backdrop === "game" ? "over a sample game" : "on a plain background"}`
            : "Stage. Drag a layer to move it; the arrow keys nudge the selected layer."
        }
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setHovered(null)}
        onKeyDown={onKeyDown}
      >
        <div ref={host} className="ed-host" />
        {broken && <p className="alerts-stage-note">This animation cannot be shown as it is. Undo the last change, or fix the problem the editor names.</p>}
        {variant === "simple" && editor.backdrop === "game" && <span className="chip ed-over">Over a sample game</span>}
        {variant !== "simple" && (
          <div className="ed-overlay" aria-hidden="true" data-outlines={all ? "all" : undefined}>
            {drawn.map((d) =>
              marks.outlines.has(d.layer.id) ? (
                <div key={d.layer.id} className={d.layer.type === "particles" ? "ph ed-ph dotted" : "ph ed-ph"} style={boxStyle(d)} data-layer={d.layer.id}>
                  {labelOf(d.layer.id)}
                </div>
              ) : null,
            )}
            {group && (
              <div className="ph ed-ph ed-group" style={boxStyle(group)}>
                {labelOf(`group:${group.layer.id}`)}
              </div>
            )}
            {drawn
              .filter((d) => sel.has(d.layer.id))
              .map((d) => (
                <div
                  key={d.layer.id}
                  className={d.layer.id === primary ? "ph sel ed-sel" : "ph sel ed-sel other"}
                  style={boxStyle(d)}
                  data-handle="move"
                  data-layer={d.layer.id}
                >
                  {labelOf(d.layer.id)}
                  {d.layer.id === primary && !readOnly && (
                    <>
                      <span className="hd tl" data-handle="scale" />
                      <span className="hd tr" data-handle="scale" />
                      <span className="hd bl" data-handle="scale" />
                      <span className="hd br" data-handle="scale" />
                      {variant === "edit" && <span className="hd rot" data-handle="rotate" />}
                    </>
                  )}
                </div>
              ))}
            {variant === "edit" && centred.x && <div className="guide ed-guide-v" />}
            {variant === "edit" && centred.y && <div className="guide ed-guide-h" />}
          </div>
        )}
      </div>
      {variant === "edit" && (
        <>
          {(centred.x || centred.y) && (
            <Chip tone="info" className="ed-centred">
              Centred on the stage
            </Chip>
          )}
          <div className="row ed-zoom">
            <span className="small dim">
              {W} × {H}
            </span>
            <Segmented
              label="Stage size"
              options={[{ label: "Fit" }, { label: "50%" }, { label: "100%" }]}
              value={zoom === "fit" ? 0 : zoom === 0.5 ? 1 : 2}
              onChange={(i) => setZoom(i === 0 ? "fit" : i === 1 ? 0.5 : 1)}
            />
            <div className="seg">
              <button
                type="button"
                className={outlines ? "on" : undefined}
                aria-pressed={outlines}
                title="Show every layer's outline (or hold Alt)"
                onClick={() => {
                  outlinesOn = !outlines;
                  setOutlines(outlinesOn);
                }}
              >
                Outlines
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** S-A05's "Add text" tool: a text layer where the streamer clicked. */
export function placeText(editor: EditorApi, at: Vec): void {
  const state = editor.store.getState();
  if (editor.run(addLayer({ ...newTextLayer(state.doc), x: at[0], y: at[1] }, primaryId(state), state.playhead))) {
    editor.toaster.show({ kind: "done", title: "Text layer added" });
  }
}
