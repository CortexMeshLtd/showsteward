/**
 * The Timeline view's timeline (mock-ups S-A05 and S-A06): one component for both heights (UX-023),
 * the normal one under the stage and the bigger one ("Bigger timeline").
 *
 *   Bar     Play, Back to the start, Repeat; the clock; Add marker; Snap to (Markers and keyframes,
 *           Frames, Off) and 30 or 60 frames a second; zoom; "Showing 0 to 4.7 s"; Fit all; Bigger
 *           (or Smaller) timeline; ? for How the timeline works (timeline-help.tsx).
 *   Markers their own rows above the seconds (UX-080): a name that would touch the one before goes
 *           to a second row, and one that still has no room is cut short (whole on hover and in
 *           its box). Drag to move, click for its name and kind, double-click to add one.
 *   Ruler   the seconds and the pink playhead with its time (drag anywhere on the ruler or the
 *           marker rows to scrub; sounds play a snippet as it passes them).
 *   Names   the layer list (UX-022, name-cell.tsx): fold arrow, type, name, eye, lock; + to add a
 *           layer; drag to reorder; right-click for the layer's menu.
 *   Rows    one per layer: its bar (drag to move it in time, drag an end to change when it starts
 *           or ends; a sound's shows its waveform, sound-timeline.tsx) and its keyframes; opened,
 *           one row per property with that property's keyframes and "+" to add one at the playhead.
 *   Keys    click a diamond to select it and open its popover (easing, value, Copy, Remove);
 *           Shift or Ctrl click adds to the selection; drag on an empty part of a row to select
 *           with a box; drag a diamond to move the selection. Ctrl C, Ctrl X, Ctrl V (at the
 *           playhead), Delete, Ctrl A.
 *
 * Drags snap (snap-settings.ts) with a dashed line and "Snapped to ..."; Alt moves freely. Each
 * drag is drawn as it goes and becomes one command, one undo step, when it ends. Every drag has a
 * key: Left and Right move whatever has focus (a diamond and the rest of the selection, a bar, one
 * of its ends, a marker, otherwise the playhead) one frame, Shift ten.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
} from "react";
import type { AnimationDocument, AnimationLayer } from "@showsteward/protocol";
import { Icon, Segmented } from "@showsteward/ui";
import { clock, clockLength } from "../editor-format.js";
import { findPlace, isVisual, keyTimes, layerRows } from "../editor-model.js";
import { patchDocument } from "../editor-commands.js";
import { primaryId } from "../editor-store.js";
import { togglePlay } from "../editor-timeline.js";
import { SoundWave } from "../sound/sound-timeline.js";
import type { EditorMenuItem } from "../editor-ui.js";
import { useEditorState, type EditorApi } from "../use-editor.js";
import { NameCell, NamesHead, NamesOverlay, useLayerNames } from "./name-cell.js";
import { createScrubSound } from "./scrub-sound.js";
import { TimelineHelpButton } from "./timeline-help.js";
import { useTimelineLayout } from "./timeline-layout.js";
import { getSnap, setSnap, useSnap } from "./snap-settings.js";
import {
  addMarker,
  addTrackKeyCommand,
  allKeys,
  applyDrag,
  clampZoom,
  clipDeltaRange,
  clipWindow,
  copyKeys,
  DETAIL_ZOOM,
  dragCommand,
  frameOf,
  freshMarkerName,
  keyDeltaRange,
  keyId,
  linedUp,
  linedUpLengths,
  markerKind,
  markerLanes,
  markerRowCount,
  moveClipCommand,
  movedKeys,
  moveKeysCommand,
  moveMarkerCommand,
  pasteKeys,
  removeKeysCommand,
  removeMarkerCommand,
  rulerStep,
  rulerTicks,
  showingText,
  sliderToZoom,
  snapDelta,
  snapTargets,
  stepFrames,
  tickLabel,
  trackFixed,
  trackRows,
  TRACK_WORDS,
  trimClipCommand,
  zoomToSlider,
  type KeyClip,
  type KeyRef,
  type SnapTarget,
  type TimelineDrag,
  type TrackName,
} from "./timeline-edit.js";
import { KeyPopover, MarkerPopover, targetKeys, type Anchor, type KeyTarget } from "./timeline-popovers.js";

/** The ruler's height and each marker row's, px (app.css .tld-timeline). */
export const RULER_H = 24;
export const MARKER_ROW_H = 18;
/** A pointer has to move this far before a press becomes a drag. */
const DRAG_PX = 3;
/** Near the left or right side, a drag scrolls the timeline by this much per move. */
const EDGE_PX = 28;

/** Copied keyframes, for the whole window (S-A06: Copy, Ctrl C, Ctrl V). */
let clipboard: KeyClip | null = null;

type Pending = { pointer: number; x0: number; y0: number; moved: boolean; dead?: boolean } & (
  | { kind: "keys"; keys: readonly KeyRef[]; times: number[]; target: KeyTarget }
  | { kind: "clip"; layer: string; times: number[]; sound: boolean }
  | { kind: "trim"; layer: string; edge: "start" | "end"; t0: number; sound: boolean }
  | { kind: "marker"; name: string; t0: number }
  | { kind: "scrub" }
  | { kind: "box"; add: boolean; t: number }
);

type Popover = { kind: "key"; target: KeyTarget; focus?: boolean } | { kind: "marker"; name: string; focusName: boolean; focus?: boolean };

interface Live {
  readonly drag: TimelineDrag | null;
  readonly snap: SnapTarget | null;
  /** The selection box, in the timeline's own px. */
  readonly box: { left: number; top: number; width: number; height: number } | null;
}
const IDLE: Live = { drag: null, snap: null, box: null };

/** A diamond's id in the page: the layer's own row ("S") or one property's ("K"). */
const summaryKid = (layer: string, t: number): string => `S|${layer}|${t}`;
const trackKid = (k: KeyRef): string => `K|${k.layer}|${k.track}|${k.t}`;

const isTyping = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

function lockedLayer(doc: AnimationDocument, id: string): boolean {
  const place = findPlace(doc, id);
  return !!place && (place.layer.locked || !!place.parent?.locked);
}

/** How wide a marker's name is drawn (app.css .tld-mk: 600 11px, 4 px each side, a 2 px line), px. */
let measure: CanvasRenderingContext2D | null | undefined;
function markerWidth(name: string): number {
  if (measure === undefined) {
    measure = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    if (measure) measure.font = `600 11px ${getComputedStyle(document.body).fontFamily || "sans-serif"}`;
  }
  return Math.ceil((measure ? measure.measureText(name).width : name.length * 6.5) + 10);
}

export interface DetailTimelineProps {
  editor: EditorApi;
  /** The bigger timeline (UX-023): the button says Smaller timeline. */
  big: boolean;
  onBig: () => void;
  /** The widest the names may be in this window, px: a quarter of a narrow window, so the tracks keep their room. */
  namesMax?: number;
}

export function DetailTimeline({ editor, big, onBig, namesMax = Infinity }: DetailTimelineProps): ReactElement {
  const { store } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const playhead = useEditorState(store, (s) => s.playhead);
  const playing = useEditorState(store, (s) => s.playing);
  const loop = useEditorState(store, (s) => s.loop);
  const selection = useEditorState(store, (s) => s.selection);
  const readOnly = useEditorState(store, (s) => s.readOnly);
  const snap = useSnap();
  const nameW = Math.min(useTimelineLayout().namesWidth, namesMax);
  // S-A05 drew 120 px a second under the stage; the bigger timeline (S-A06) starts closer in.
  const [pps, setPps] = useState<number>(() => (big ? DETAIL_ZOOM.start : 120));
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(primaryId(store.getState()) ? [primaryId(store.getState())!] : []));
  /** Groups folded in the names, their layers out of sight. */
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const sheet = useRef<HTMLDivElement>(null);
  const [keySel, setKeySel] = useState<readonly KeyRef[]>([]);
  const [popover, setPopover] = useState<Popover | null>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [live, setLiveState] = useState<Live>(IDLE);
  const [view, setView] = useState({ left: 0, width: 0 });
  const [focusAfter, setFocusAfter] = useState<string | null>(null);
  const liveRef = useRef<Live>(IDLE);
  const setLive = (next: Live): void => {
    liveRef.current = next;
    setLiveState(next);
  };
  const frame = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const pending = useRef<Pending | null>(null);
  /**
   * What the last press landed on. A press captures the pointer on the timeline (so a drag can leave
   * it), which sends the click and double click to the timeline itself, not to the ruler or marker
   * under the pointer: a double click finds what it was on from here.
   */
  const pressedOn = useRef<HTMLElement | null>(null);
  const zoomAnchor = useRef<{ t: number; ax: number } | null>(null);
  const scrubber = useRef<ReturnType<typeof createScrubSound> | null>(null);

  const D = doc.durationMs;
  const shown = live.drag ? applyDrag(doc, live.drag) : doc;
  const x = (ms: number): number => (ms / 1000) * pps;
  const width = x(D);
  const head = x(playhead);
  const primary = primaryId({ selection });
  const visibleRows = layerRows(shown).filter((r) => !r.parent || !closed.has(r.parent.id));
  const names = useLayerNames(editor, visibleRows, closed, sheet);
  const toggleIn = (set: (f: (s: ReadonlySet<string>) => ReadonlySet<string>) => void, id: string): void =>
    set((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // The selection as it is now: keyframes that are gone (undo, a delete) drop out; during a drag, where they are going.
  const liveSel = keySel.filter((k) => frameOf(doc, k) !== null);
  const shownSel = live.drag?.kind === "keys" ? movedKeys(doc, live.drag.keys, live.drag.delta) : liveSel;
  const selIds = new Set(shownSel.map(keyId));

  // ---- scrubbing sound ----
  useEffect(() => {
    const s = createScrubSound();
    scrubber.current = s;
    return () => {
      s.stop();
      scrubber.current = null;
    };
  }, []);
  useEffect(() => scrubber.current?.update(doc), [doc]);

  // ---- what is in view: "Showing 0 to 4.7 s" ----
  const measureView = useCallback((): void => {
    const el = wrap.current;
    if (!el) return;
    setView((v) => (v.left === el.scrollLeft && v.width === el.clientWidth ? v : { left: el.scrollLeft, width: el.clientWidth }));
  }, []);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    measureView();
    const observer = new ResizeObserver(measureView);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measureView]);
  const from = Math.max(0, (view.left / pps) * 1000);
  const to = Math.min(D, ((view.left + Math.max(0, view.width - nameW)) / pps) * 1000);

  // ---- zoom, kept steady around a point ----
  const zoomTo = (next: number, clientX?: number): void => {
    const el = wrap.current;
    const r = ruler.current;
    const target = clampZoom(Math.round(next));
    if (!el || !r || target === pps) {
      setPps(target);
      return;
    }
    const left = r.getBoundingClientRect().left;
    const box = el.getBoundingClientRect();
    const headX = left + head;
    const ax = clientX ?? (headX >= box.left + nameW && headX <= box.right ? headX : box.left + nameW);
    zoomAnchor.current = { t: ((ax - left) / pps) * 1000, ax };
    setPps(target);
  };
  useLayoutEffect(() => {
    const a = zoomAnchor.current;
    const el = wrap.current;
    const r = ruler.current;
    zoomAnchor.current = null;
    if (a && el && r) el.scrollLeft += r.getBoundingClientRect().left + (a.t / 1000) * pps - a.ax;
    measureView();
  }, [pps, measureView]);
  const fitAll = (): void => {
    const el = wrap.current;
    if (!el) return;
    setPps(clampZoom(Math.floor(((el.clientWidth - nameW - 24) / D) * 1000)));
    el.scrollLeft = 0;
  };

  // Ctrl + scroll zooms (a listener that can stop the window zooming too).
  /** A marker being nudged with the arrow keys: where the last press left it, and how long its lined-up sounds were before the first. */
  const nudging = useRef<{ name: string; t: number; lengths: ReadonlyMap<string, number> } | null>(null);
  const zoomRef = useRef(zoomTo);
  zoomRef.current = zoomTo;
  const ppsRef = useRef(pps);
  ppsRef.current = pps;
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (event: globalThis.WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomRef.current(ppsRef.current * (event.deltaY < 0 ? 1.2 : 1 / 1.2), event.clientX);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Keep the playhead in view while it plays.
  useEffect(() => {
    const el = wrap.current;
    if (!el || !playing) return;
    if (head > el.scrollLeft + el.clientWidth - nameW - 40 || head < el.scrollLeft) el.scrollLeft = Math.max(0, head - 40);
  }, [head, playing, nameW]);

  // Focus follows a diamond moved by the keyboard (it is drawn again at its new time).
  useLayoutEffect(() => {
    if (!focusAfter) return;
    wrap.current?.querySelector<HTMLElement>(`[data-kid="${CSS.escape(focusAfter)}"]`)?.focus({ preventScroll: false });
    setFocusAfter(null);
  }, [focusAfter, doc]);

  // ---- the popover's place ----
  const popoverEl = useCallback((): HTMLElement | null => {
    const root = wrap.current;
    if (!root || !popover) return null;
    if (popover.kind === "marker") return root.querySelector<HTMLElement>(`[data-marker="${CSS.escape(popover.name)}"]`);
    const t = popover.target;
    const kid = t.track ? trackKid({ layer: t.layer, track: t.track, t: t.t }) : summaryKid(t.layer, t.t);
    return root.querySelector<HTMLElement>(`[data-kid="${CSS.escape(kid)}"]`);
  }, [popover]);
  const placePopover = useCallback((): void => {
    const el = popoverEl();
    if (!popover || !el) {
      setAnchor(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setAnchor({ left: r.left, top: r.top, bottom: r.bottom, width: window.innerWidth, height: window.innerHeight });
  }, [popover, popoverEl]);
  useLayoutEffect(placePopover, [placePopover, doc, pps, view, expanded]);
  useEffect(() => {
    window.addEventListener("resize", placePopover);
    return () => window.removeEventListener("resize", placePopover);
  }, [placePopover]);
  // A keyframe or marker that has gone (undo, removed) takes its popover with it.
  useEffect(() => {
    if (!popover) return;
    if (popover.kind === "key" ? targetKeys(doc, popover.target).length === 0 : !doc.markers.some((m) => m.name === popover.name)) setPopover(null);
  }, [doc, popover]);
  const closePopover = useCallback(
    (refocus: boolean): void => {
      const el = popoverEl();
      setPopover(null);
      if (refocus) (el ?? wrap.current)?.focus({ preventScroll: true });
    },
    [popoverEl],
  );

  // ---- helpers ----
  const timeAt = (clientX: number): number => {
    const r = ruler.current?.getBoundingClientRect();
    return r ? ((clientX - r.left) / pps) * 1000 : 0;
  };
  const refuse = (layer?: string): void => {
    if (readOnly)
      editor.toaster.show({ kind: "info", title: "Built-in animations cannot be changed", text: 'Use "Duplicate and edit" to make your own copy.' });
    else
      editor.toaster.show({
        kind: "info",
        title: `${layer ? (findPlace(doc, layer)?.layer.name ?? "This layer") : "This layer"} is locked`,
        text: "Unlock it in the layer list to move it.",
      });
  };
  const seekTo = (t: number, sound: boolean): void => {
    const to = Math.min(D, Math.max(0, Math.round(t)));
    store.setPlaying(false);
    store.seek(to);
    if (sound) scrubber.current?.scrub(to);
  };
  const scrubAt = (clientX: number, free: boolean): void => {
    const raw = Math.min(D, Math.max(0, timeAt(clientX)));
    const s = snapDelta([raw], 0, snapTargets(doc, { playhead, skipPlayhead: true }), getSnap(), pps / 1000, free);
    seekTo(raw + s.delta, true);
  };
  const toggleKeys = (refs: readonly KeyRef[]): void => {
    const ids = new Set(liveSel.map(keyId));
    const all = refs.every((r) => ids.has(keyId(r)));
    const drop = new Set(refs.map(keyId));
    setKeySel(all ? liveSel.filter((k) => !drop.has(keyId(k))) : [...liveSel.filter((k) => !drop.has(keyId(k))), ...refs]);
  };
  const keysFor = (target: KeyTarget): KeyRef[] => {
    const refs = targetKeys(doc, target);
    const ids = new Set(liveSel.map(keyId));
    return refs.length > 0 && refs.every((r) => ids.has(keyId(r))) ? [...liveSel] : refs;
  };
  const copy = (keys: readonly KeyRef[], cut = false): void => {
    const clip = copyKeys(doc, keys);
    if (!clip) return;
    clipboard = clip;
    if (cut) {
      if (editor.run(removeKeysCommand(keys))) setKeySel([]);
      editor.toaster.show({
        kind: "done",
        title: keys.length === 1 ? "Keyframe cut" : `${keys.length} keyframes cut`,
        text: "Paste them at the playhead with Ctrl V.",
      });
    } else
      editor.toaster.show({
        kind: "done",
        title: keys.length === 1 ? "Keyframe copied" : `${keys.length} keyframes copied`,
        text: "Move the playhead and press Ctrl V to paste.",
      });
  };
  const paste = (): void => {
    if (!clipboard) {
      editor.toaster.show({ kind: "info", title: "Nothing to paste", text: "Copy a keyframe first: select it and press Ctrl C." });
      return;
    }
    const into = primary && findPlace(doc, primary) && isVisual(findPlace(doc, primary)!.layer) ? primary : null;
    const result = pasteKeys(doc, clipboard, playhead, into);
    if (result.keys.length === 0) {
      editor.toaster.show({
        kind: "info",
        title: "Nothing pasted",
        text: "The copied keyframes do not fit here: the layer has gone, its group places it, or they would go past the end.",
      });
      return;
    }
    const pasted = clipboard;
    if (editor.run(patchDocument("Paste keyframes", (d) => pasteKeys(d, pasted, playhead, into).doc))) {
      setKeySel(result.keys);
      editor.toaster.show({
        kind: "done",
        title: result.keys.length === 1 ? `Keyframe pasted at ${clock(playhead)} s` : `${result.keys.length} keyframes pasted at ${clock(playhead)} s`,
      });
    }
  };
  const remove = (keys: readonly KeyRef[]): void => {
    if (keys.length === 0) return;
    if (editor.run(removeKeysCommand(keys))) {
      setKeySel([]);
      setPopover(null);
      wrap.current?.focus({ preventScroll: true });
      editor.toaster.show({
        kind: "done",
        title: keys.length === 1 ? "Keyframe removed. Undo with Ctrl Z" : `${keys.length} keyframes removed. Undo with Ctrl Z`,
      });
    }
  };
  const addMarkerAt = (t: number): void => {
    const at = Math.min(D, Math.max(0, Math.round(t)));
    if (doc.markers.length >= 50) {
      editor.toaster.show({ kind: "problem", title: "No room for another marker", text: "An animation can have up to 50 markers." });
      return;
    }
    const name = freshMarkerName(doc);
    if (editor.run(patchDocument("Add marker", (d) => addMarker(d, at, name)))) {
      editor.toaster.show({ kind: "done", title: `Marker added at ${clock(at)} s` });
      setPopover({ kind: "marker", name, focusName: true });
    }
  };
  const removeMarkerNamed = (name: string): void => {
    if (editor.run(removeMarkerCommand(name))) {
      setPopover(null);
      wrap.current?.focus({ preventScroll: true });
      editor.toaster.show({ kind: "done", title: `Marker "${name}" removed. Undo with Ctrl Z` });
    }
  };

  // ---- pointer: press, drag, let go ----
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    pressedOn.current = event.target as HTMLElement;
    const el = (event.target as HTMLElement).closest<HTMLElement>("[data-tl]");
    if (!el || !wrap.current?.contains(el)) return;
    const kind = el.dataset.tl;
    const scroll = wrap.current.scrollLeft;
    const base = { pointer: event.pointerId, x0: event.clientX + scroll, y0: event.clientY, moved: false };
    let p: Pending | null = null;
    if (kind === "key") {
      const layer = el.dataset.layer!;
      const t = Number(el.dataset.t);
      const track = (el.dataset.track || null) as TrackName | null;
      const target: KeyTarget = { layer, t, track };
      const refs = targetKeys(doc, target);
      el.focus({ preventScroll: true });
      if (event.shiftKey || event.ctrlKey || event.metaKey) {
        toggleKeys(refs);
        event.preventDefault();
        return;
      }
      const keys = keysFor(target);
      if (keys !== liveSel && !(keys.length === liveSel.length && keys.every((k, i) => keyId(k) === keyId(liveSel[i]!)))) setKeySel(keys);
      if (!selection.includes(layer)) store.select([layer]);
      p = { ...base, kind: "keys", keys, times: [t, ...new Set(keys.map((k) => k.t))], target };
    } else if (kind === "clip" || kind === "edge") {
      const id = el.dataset.layer!;
      const layer = findPlace(doc, id)?.layer;
      if (!layer) return;
      el.focus({ preventScroll: true });
      if (!selection.includes(id)) store.select([id]);
      const { start, end } = clipWindow(layer, D);
      const sound = layer.type === "sound";
      if (kind === "clip") p = { ...base, kind: "clip", layer: id, times: [start, end], sound };
      else {
        const edge = el.dataset.edge === "end" ? "end" : "start";
        p = { ...base, kind: "trim", layer: id, edge, t0: edge === "start" ? start : end, sound };
      }
    } else if (kind === "marker") {
      const name = el.dataset.marker!;
      const marker = doc.markers.find((m) => m.name === name);
      if (!marker) return;
      el.focus({ preventScroll: true });
      p = { ...base, kind: "marker", name, t0: marker.t };
    } else if (kind === "ruler") {
      wrap.current.focus({ preventScroll: true });
      setPopover(null);
      scrubAt(event.clientX, event.altKey);
      p = { ...base, kind: "scrub" };
    } else if (kind === "track") {
      wrap.current.focus({ preventScroll: true });
      p = { ...base, kind: "box", add: event.shiftKey || event.ctrlKey || event.metaKey, t: timeAt(event.clientX) };
    }
    if (!p) return;
    pending.current = p;
    try {
      wrap.current.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser no longer knows: the drag still follows it while it is over the timeline.
    }
    event.preventDefault();
  };

  const autoScroll = (clientX: number): void => {
    const el = wrap.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    if (clientX > box.right - EDGE_PX) el.scrollLeft += 16;
    else if (clientX < box.left + nameW + EDGE_PX && el.scrollLeft > 0) el.scrollLeft -= 16;
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const p = pending.current;
    const el = wrap.current;
    if (!p || p.pointer !== event.pointerId || !el) return;
    if (p.kind === "scrub") {
      autoScroll(event.clientX);
      scrubAt(event.clientX, event.altKey);
      return;
    }
    const dx = event.clientX + el.scrollLeft - p.x0;
    const dy = event.clientY - p.y0;
    if (!p.moved) {
      if (Math.abs(dx) < DRAG_PX && (p.kind !== "box" || Math.abs(dy) < DRAG_PX)) return;
      p.moved = true;
      if (p.kind !== "box") {
        const layer = p.kind === "keys" ? p.target.layer : p.kind === "marker" ? null : p.layer;
        const locked = p.kind === "keys" ? p.keys.some((k) => lockedLayer(doc, k.layer)) : layer !== null && lockedLayer(doc, layer);
        if (readOnly || locked) {
          p.dead = true;
          refuse(layer ?? undefined);
        }
      }
    }
    if (p.dead) return;
    autoScroll(event.clientX);
    const raw = (dx / pps) * 1000;
    const settings = getSnap();
    const free = event.altKey;
    const pxPerMs = pps / 1000;
    if (p.kind === "keys") {
      const s = snapDelta(p.times, raw, snapTargets(doc, { playhead, skipKeys: new Set(p.keys.map(keyId)) }), settings, pxPerMs, free);
      const range = keyDeltaRange(doc, p.keys);
      const delta = Math.min(range.max, Math.max(range.min, s.delta));
      setLive({ drag: { kind: "keys", keys: p.keys, delta }, snap: delta === s.delta ? s.target : null, box: null });
    } else if (p.kind === "clip") {
      const s = snapDelta(p.times, raw, snapTargets(doc, { playhead, skipLayer: p.layer }), settings, pxPerMs, free);
      const range = clipDeltaRange(doc, p.layer);
      const delta = Math.min(range.max, Math.max(range.min, s.delta));
      const target = delta === s.delta ? s.target : null;
      const marker = p.sound && target?.marker && target.t === p.times[0]! + delta ? target.marker : null;
      setLive({ drag: { kind: "clip", layer: p.layer, delta, marker }, snap: target, box: null });
    } else if (p.kind === "trim") {
      const s = snapDelta([p.t0], raw, snapTargets(doc, { playhead, skipLayer: p.layer }), settings, pxPerMs, free);
      const t = p.t0 + s.delta;
      const marker = p.sound && p.edge === "start" && s.target?.marker ? s.target.marker : null;
      setLive({ drag: { kind: "trim", layer: p.layer, edge: p.edge, t, marker }, snap: s.target, box: null });
    } else if (p.kind === "marker") {
      const s = snapDelta([p.t0], raw, snapTargets(doc, { playhead, skipMarker: p.name }), settings, pxPerMs, free);
      const t = Math.min(D, Math.max(0, p.t0 + s.delta));
      setLive({ drag: { kind: "marker", name: p.name, t }, snap: t === p.t0 + s.delta ? s.target : null, box: null });
    } else if (p.kind === "box") {
      const timeline = el.firstElementChild?.getBoundingClientRect();
      if (!timeline) return;
      const x0 = p.x0 - el.scrollLeft - timeline.left;
      const x1 = event.clientX - timeline.left;
      const y0 = p.y0 - timeline.top;
      const y1 = event.clientY - timeline.top;
      setLive({ drag: null, snap: null, box: { left: Math.min(x0, x1), top: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) } });
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    const p = pending.current;
    const el = wrap.current;
    if (!p || p.pointer !== event.pointerId || !el) return;
    pending.current = null;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    const now = liveRef.current;
    setLive(IDLE);
    if (event.type === "pointercancel" || p.kind === "scrub") return;
    if (!p.moved) {
      if (p.kind === "keys") setPopover({ kind: "key", target: p.target });
      else if (p.kind === "marker") setPopover({ kind: "marker", name: p.name, focusName: false });
      else if (p.kind === "box") {
        if (!p.add) setKeySel([]);
        setPopover(null);
        seekTo(p.t, true);
      }
      return;
    }
    if (p.dead) return;
    if (p.kind === "box") {
      const box = now.box;
      const timeline = el.firstElementChild?.getBoundingClientRect();
      if (!box || !timeline) return;
      const picked: KeyRef[] = [];
      for (const key of el.querySelectorAll<HTMLElement>(".key[data-kid]")) {
        const r = key.getBoundingClientRect();
        const cx = r.left + r.width / 2 - timeline.left;
        const cy = r.top + r.height / 2 - timeline.top;
        if (cx < box.left || cx > box.left + box.width || cy < box.top || cy > box.top + box.height) continue;
        picked.push(...targetKeys(doc, { layer: key.dataset.layer!, t: Number(key.dataset.t), track: (key.dataset.track || null) as TrackName | null }));
      }
      const ids = new Set<string>();
      const merged = [...(p.add ? liveSel : []), ...picked].filter((k) => (ids.has(keyId(k)) ? false : (ids.add(keyId(k)), true)));
      setKeySel(merged);
      setPopover(null);
      return;
    }
    const drag = now.drag;
    if (!drag) return;
    if (editor.run(dragCommand(drag)) && drag.kind === "keys") {
      setKeySel(movedKeys(doc, drag.keys, drag.delta));
      if (popover?.kind === "key") {
        const moved = movedKeys(doc, [{ layer: popover.target.layer, track: popover.target.track ?? "position", t: popover.target.t }], drag.delta)[0]!;
        setPopover({ kind: "key", target: { ...popover.target, t: moved.t } });
      }
    }
    if (drag.kind === "marker" && popover?.kind === "marker") placePopover();
  };

  const onDoubleClick = (event: MouseEvent<HTMLDivElement>): void => {
    const el = (event.target as HTMLElement).closest<HTMLElement>("[data-tl]") ?? pressedOn.current?.closest<HTMLElement>("[data-tl]");
    if (!el || !wrap.current?.contains(el)) return;
    if (el.dataset.tl === "marker") {
      setPopover({ kind: "marker", name: el.dataset.marker!, focusName: true });
      return;
    }
    // A sound's bar: its Sound settings (S-A09).
    const clip = el.dataset.tl === "clip" ? findPlace(doc, el.dataset.layer!)?.layer : undefined;
    if (clip?.type === "sound") {
      store.select([clip.id]);
      editor.openScreen("sound");
      return;
    }
    if (el.dataset.tl !== "ruler") return;
    const raw = Math.min(D, Math.max(0, timeAt(event.clientX)));
    const s = snapDelta([raw], 0, snapTargets(doc, { playhead }), getSnap(), pps / 1000, event.altKey);
    addMarkerAt(raw + s.delta);
  };

  // ---- keys ----
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented || isTyping(event.target)) return;
    const el = event.target as HTMLElement;
    const kind = el.dataset.tl;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key;
    const fps = getSnap().fps;
    const keyTarget = (): KeyTarget => ({ layer: el.dataset.layer!, t: Number(el.dataset.t), track: (el.dataset.track || null) as TrackName | null });
    const done = (): void => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (mod && !event.altKey) {
      const k = key.toLowerCase();
      if (k === "c" || k === "x") {
        const keys = kind === "key" ? keysFor(keyTarget()) : liveSel;
        if (keys.length === 0) return;
        done();
        copy(keys, k === "x");
      } else if (k === "v") {
        done();
        paste();
      } else if (k === "a") {
        done();
        setKeySel(allKeys(doc));
      }
      return;
    }
    if (mod || event.altKey) return;
    if (key === "Delete" || key === "Backspace") {
      // Held down: the first press did it, and the rest must not go on to delete what has the focus next.
      if (event.repeat) {
        done();
        return;
      }
      if (kind === "marker") {
        done();
        removeMarkerNamed(el.dataset.marker!);
        return;
      }
      const keys = kind === "key" ? keysFor(keyTarget()) : liveSel;
      if (keys.length === 0) return;
      done();
      remove(keys);
      return;
    }
    if (key === "Escape") {
      if (popover) {
        done();
        closePopover(true);
        return;
      }
      if (liveSel.length === 0) return;
      done();
      setKeySel([]);
      return;
    }
    if ((key === "Enter" || key === " ") && kind === "key") {
      done();
      const target = keyTarget();
      if (event.shiftKey) toggleKeys(targetKeys(doc, target));
      else {
        setKeySel(keysFor(target));
        setPopover({ kind: "key", target, focus: true });
      }
      return;
    }
    if ((key === "Enter" || key === "F2") && kind === "marker") {
      done();
      setPopover({ kind: "marker", name: el.dataset.marker!, focusName: key === "F2", focus: true });
      return;
    }
    if (key === "ArrowLeft" || key === "ArrowRight") {
      done();
      const n = (event.shiftKey ? 10 : 1) * (key === "ArrowRight" ? 1 : -1);
      if (kind === "key") {
        const target = keyTarget();
        const keys = keysFor(target);
        if (readOnly || keys.some((k) => lockedLayer(doc, k.layer))) return refuse(target.layer);
        const delta = stepFrames(target.t, n, fps) - target.t;
        const moved = movedKeys(doc, keys, delta);
        const d = moved[0] ? moved[0].t - keys[0]!.t : 0;
        if (d !== 0 && editor.run(moveKeysCommand(keys, d, "timeline-nudge-keys"))) {
          setKeySel(moved);
          const t = target.t + d;
          setFocusAfter(target.track ? trackKid({ layer: target.layer, track: target.track, t }) : summaryKid(target.layer, t));
          if (popover?.kind === "key") setPopover({ kind: "key", target: { ...popover.target, t: popover.target.t + d } });
        }
        return;
      }
      if (kind === "clip" || kind === "edge") {
        const id = el.dataset.layer!;
        const layer = findPlace(doc, id)?.layer;
        if (!layer) return;
        if (readOnly || lockedLayer(doc, id)) return refuse(id);
        const { start, end } = clipWindow(layer, D);
        if (kind === "clip") editor.run(moveClipCommand(id, stepFrames(start, n, fps) - start, null, `timeline-nudge-clip:${id}`));
        else {
          const edge = el.dataset.edge === "end" ? "end" : "start";
          const from = edge === "start" ? start : end;
          editor.run(trimClipCommand(id, edge, stepFrames(from, n, fps), layer.type === "sound" ? layer.startMarker : null, `timeline-nudge-${edge}:${id}`));
        }
        return;
      }
      if (kind === "marker") {
        const name = el.dataset.marker!;
        const marker = doc.markers.find((m) => m.name === name);
        if (!marker) return;
        // A sound that a press has pushed against the end is as long as it was before, so pressing back brings all of it back.
        const before = nudging.current?.name === name && nudging.current.t === marker.t ? nudging.current.lengths : null;
        const lengths = new Map([...linedUpLengths(doc, name)].map(([id, now]) => [id, marker.t + now >= doc.durationMs ? (before?.get(id) ?? now) : now]));
        editor.run(moveMarkerCommand(name, stepFrames(marker.t, n, fps), `timeline-nudge-marker:${name}`, lengths));
        nudging.current = { name, t: store.getState().doc.markers.find((m) => m.name === name)?.t ?? marker.t, lengths };
        return;
      }
      seekTo(stepFrames(store.getState().playhead, n, fps), true);
      return;
    }
    if (key === "Home" || key === "End") {
      if (kind === "clip" || kind === "edge" || kind === "key" || kind === "marker") return;
      done();
      seekTo(key === "Home" ? 0 : D, false);
      return;
    }
    if (key === "+" || key === "=") {
      done();
      zoomTo(pps * 1.25);
    } else if (key === "-" || key === "_") {
      done();
      zoomTo(pps / 1.25);
    }
  };

  // ---- drawing ----
  const step = rulerStep(pps);
  const grid: CSSProperties = {
    gridTemplateColumns: `${nameW}px minmax(${Math.ceil(width + 40)}px, 1fr)`,
    "--tl-step": `${(step.minor / 1000) * pps}px`,
  } as CSSProperties;
  const snapLine = live.snap ? x(live.snap.t) : null;
  const clipClass = (layer: AnimationLayer): string => {
    if (layer.id === primary) return "clip a";
    if (layer.type === "particles" || layer.type === "video" || layer.type === "animated-image") return "clip b";
    if (layer.type === "sound") return "clip c";
    return "clip";
  };
  const overlays = (
    <>
      {snapLine !== null && <div className="snap" style={{ left: snapLine }} />}
      <div className="head" style={{ left: head }} />
    </>
  );
  const keyLabel = (name: string, what: string, t: number, on: boolean): string =>
    `${what} of ${name} at ${clock(t)} s${on ? ", selected" : ""}. Enter for its easing; Left and Right move it.`;
  const popKey = popover?.kind === "key" ? popover.target : null;

  const rows: ReactElement[] = [];
  for (const row of visibleRows) {
    const { layer, parent } = row;
    const visual = isVisual(layer);
    const open = visual && expanded.has(layer.id);
    const on = selection.includes(layer.id);
    const locked = layer.locked || !!parent?.locked;
    const { start, end } = clipWindow(layer, D);
    const sound = layer.type === "sound" ? layer : null;
    const fold =
      layer.type === "group"
        ? { kind: "group" as const, open: !closed.has(layer.id), toggle: () => toggleIn(setClosed, layer.id) }
        : visual
          ? { kind: "properties" as const, open, toggle: () => toggleIn(setExpanded, layer.id) }
          : null;
    rows.push(
      <NameCell key={`n-${layer.id}`} editor={editor} names={names} row={row} readOnly={readOnly} fold={fold} />,
      <div key={`t-${layer.id}`} className={on ? "tl-track on" : "tl-track"} data-tl="track" data-layer={layer.id}>
        <div
          className={[clipClass(layer), locked && "tld-locked"].filter(Boolean).join(" ")}
          style={{ left: x(start), width: Math.max(4, x(end) - x(start)) }}
          data-tl="clip"
          data-layer={layer.id}
          tabIndex={0}
          role="slider"
          aria-label={`${layer.name}, on show. Left and Right move it in time.`}
          aria-valuemin={0}
          aria-valuemax={D}
          aria-valuenow={start}
          aria-valuetext={`from ${clock(start)} to ${clock(end)} s${sound?.startMarker ? `, lined up with "${sound.startMarker}"` : ""}`}
          title={
            locked
              ? `${layer.name} is locked`
              : `${layer.name}: drag to move it in time, drag an end to change when it starts or ends. Hold Alt to move freely.`
          }
        >
          {sound && <SoundWave editor={editor} layer={sound} x={x} />}
          {(["start", "end"] as const).map((edge) => (
            <span
              key={edge}
              className={`tld-edge ${edge}`}
              data-tl="edge"
              data-edge={edge}
              data-layer={layer.id}
              tabIndex={0}
              role="slider"
              aria-label={edge === "start" ? `When ${layer.name} starts. Left and Right change it.` : `When ${layer.name} ends. Left and Right change it.`}
              aria-valuemin={0}
              aria-valuemax={D}
              aria-valuenow={edge === "start" ? start : end}
              aria-valuetext={`${clock(edge === "start" ? start : end)} s`}
            />
          ))}
        </div>
        {!open &&
          keyTimes(layer).map((t) => {
            const kid = summaryKid(layer.id, t);
            const sel =
              targetKeys(shown, { layer: layer.id, t, track: null }).some((k) => selIds.has(keyId(k))) ||
              (popKey?.layer === layer.id && popKey.track === null && popKey.t === t);
            return (
              <button
                key={kid}
                type="button"
                className={sel ? "key sel" : "key"}
                style={{ left: x(t) - 4.5 }}
                data-tl="key"
                data-kid={kid}
                data-layer={layer.id}
                data-track=""
                data-t={t}
                aria-label={keyLabel(layer.name, "Keyframes", t, sel)}
                title={`${clock(t)} s`}
              />
            );
          })}
        {overlays}
      </div>,
    );
    if (!open || !visual) continue;
    for (const track of trackRows(layer)) {
      const fixed = trackFixed(track, layer, parent);
      const frames = (layer.tracks[track] ?? []) as readonly { t: number }[];
      const word = TRACK_WORDS[track];
      rows.push(
        <div
          key={`n-${layer.id}-${track}`}
          className={["tl-name sub", parent && "ed-child", frames.length === 0 && "tld-empty"].filter(Boolean).join(" ")}
          title={fixed ? `${word}: set by its group` : word}
        >
          <span className="truncate grow">{word}</span>
          {!fixed && (
            <button
              type="button"
              className="tld-add"
              aria-label={`Add a ${word.toLowerCase()} keyframe to ${layer.name} at ${clock(playhead)} s`}
              title="Add a keyframe here"
              onClick={(e) => {
                e.stopPropagation();
                if (editor.run(addTrackKeyCommand(layer.id, track, store.getState().playhead)))
                  setKeySel([{ layer: layer.id, track, t: store.getState().playhead }]);
              }}
            >
              <Icon name="plus" size="sm" />
            </button>
          )}
        </div>,
        <div key={`t-${layer.id}-${track}`} className={fixed ? "tl-track tld-fixed" : "tl-track"} data-tl="track" data-layer={layer.id}>
          {frames.map((f) => {
            const ref: KeyRef = { layer: layer.id, track, t: f.t };
            const kid = trackKid(ref);
            const sel = selIds.has(keyId(ref)) || (popKey?.layer === layer.id && popKey.track === track && popKey.t === f.t);
            return (
              <button
                key={kid}
                type="button"
                className={sel ? "key sel" : "key"}
                style={{ left: x(f.t) - 4.5 }}
                data-tl="key"
                data-kid={kid}
                data-layer={layer.id}
                data-track={track}
                data-t={f.t}
                aria-label={keyLabel(layer.name, `${word} keyframe`, f.t, sel)}
                title={`${word} · ${clock(f.t)} s`}
              />
            );
          })}
          {overlays}
        </div>,
      );
    }
  }

  const ticks = rulerTicks(D, pps, from - step.label, to + step.label);
  const places = markerLanes(shown.markers, x, markerWidth);
  const lanes = markerRowCount(places);
  /** The right-click menu's extra line: a layer's property rows. */
  const rowsItem = (layer: AnimationLayer): EditorMenuItem[] =>
    isVisual(layer)
      ? [
          {
            label: expanded.has(layer.id) ? "Hide its property rows" : "Show its property rows",
            icon: expanded.has(layer.id) ? "up" : "down",
            divider: true,
            onSelect: () => toggleIn(setExpanded, layer.id),
          },
        ]
      : [];

  return (
    <>
      <div className="tl-bar tld-bar">
        <button
          type="button"
          className="btn primary icon sm"
          aria-label={playing ? "Pause" : "Play"}
          title={playing ? "Pause" : "Play"}
          onClick={() => togglePlay(editor)}
        >
          <Icon name={playing ? "pause" : "play"} size="sm" />
        </button>
        <button type="button" className="btn ghost icon sm" aria-label="Back to the start" title="Back to the start" onClick={() => seekTo(0, false)}>
          <Icon name="prev" size="sm" />
        </button>
        <button
          type="button"
          className={loop ? "btn ghost icon sm on" : "btn ghost icon sm"}
          aria-label="Repeat"
          aria-pressed={loop}
          title="Repeat"
          onClick={() => store.setLoop(!loop)}
        >
          <Icon name="repeat" size="sm" />
        </button>
        <b className="num" aria-label={`At ${clock(playhead)} seconds`}>
          {clock(playhead)}
        </b>
        <span className="num dim">{clockLength(D)}</span>
        <button type="button" className="btn ghost sm" title="Add a marker at the playhead" onClick={() => addMarkerAt(playhead)}>
          <Icon name="flag" size="sm" /> <span className="tld-bar-text">Add marker</span>
        </button>
        <span className="spacer" />
        <span className="small dim" id="tld-snap-label">
          Snap to
        </span>
        <Segmented
          label="Snap to"
          options={[
            { label: "Markers and keyframes", tooltip: "Things you drag click onto markers, keyframes, the start or end of a layer and the playhead." },
            { label: "Frames", tooltip: `Things you drag land on whole frames, ${snap.fps} a second.` },
            { label: "Off", tooltip: "Things you drag move freely." },
          ]}
          value={snap.mode === "marks" ? 0 : snap.mode === "frames" ? 1 : 2}
          onChange={(i) => setSnap({ mode: i === 0 ? "marks" : i === 1 ? "frames" : "off" })}
        />
        <Segmented
          label="Frames per second, for snapping and the arrow keys"
          options={[
            { label: "30", tooltip: "30 frames a second" },
            { label: "60", tooltip: "60 frames a second" },
          ]}
          value={snap.fps === 30 ? 0 : 1}
          onChange={(i) => setSnap({ fps: i === 0 ? 30 : 60 })}
        />
        <Icon name="search" size="sm" className="tld-zoom-icon" />
        <input
          type="range"
          className="slider accent tld-zoom"
          aria-label="Zoom"
          title="Zoom (Ctrl + scroll)"
          min={0}
          max={1000}
          value={zoomToSlider(pps)}
          style={{ "--v": `${zoomToSlider(pps) / 10}%` } as CSSProperties}
          onChange={(e) => zoomTo(sliderToZoom(Number(e.currentTarget.value)))}
        />
        <span className="small dim tld-showing">{showingText(from, to)}</span>
        <button type="button" className="btn ghost sm" onClick={fitAll}>
          Fit all
        </button>
        <button
          type="button"
          className={big ? "btn ghost sm on" : "btn ghost sm"}
          title={big ? "Give the stage its room back" : "Give the timeline the whole height"}
          onClick={onBig}
        >
          <Icon name={big ? "min" : "max"} size="sm" /> <span className="tld-bar-text">{big ? "Smaller timeline" : "Bigger timeline"}</span>
        </button>
        <TimelineHelpButton />
      </div>
      <div className="tld-frame" ref={frame}>
        <div
          className="tl-wrap tld-wrap"
          ref={wrap}
          tabIndex={0}
          role="group"
          aria-label="Timeline. Left and Right move the playhead, or whatever has focus, one frame; Shift moves ten."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={onDoubleClick}
          onKeyDown={onKeyDown}
          onScroll={measureView}
        >
          <div className="timeline tld-timeline" style={grid} ref={sheet}>
            <NamesHead editor={editor} count={layerRows(shown).length} width={nameW} readOnly={readOnly} span={lanes + 1} />
            {Array.from({ length: lanes }, (_, lane) => (
              <div
                key={`mk-${lane}`}
                className="tl-track tld-markers"
                style={{ top: lane * MARKER_ROW_H }}
                data-tl="ruler"
                title="Markers. Drag on the ruler to move through time; double-click to add a marker."
              >
                {places
                  .filter((p) => p.lane === lane)
                  .map((p) => {
                    const m = shown.markers.find((k) => k.name === p.name)!;
                    const exit = markerKind(m.name) === "exit";
                    const sounds = linedUp(shown, m.name);
                    return (
                      <span
                        key={m.name}
                        className={exit ? "mk tld-mk exit" : "mk tld-mk"}
                        style={p.max === null ? { left: x(m.t) } : { left: x(m.t), maxWidth: Math.max(p.max, 8) }}
                        data-tl="marker"
                        data-marker={m.name}
                        tabIndex={0}
                        role="slider"
                        aria-label={`Marker "${m.name}"${exit ? ", where it leaves" : ""}. Enter for its name; Left and Right move it; Delete removes it.`}
                        aria-valuemin={0}
                        aria-valuemax={D}
                        aria-valuenow={m.t}
                        aria-valuetext={`${clock(m.t)} s`}
                        title={`"${m.name}" at ${clock(m.t)} s${exit ? ": where it leaves" : ""}${sounds.length ? `. Lined up: ${sounds.map((s) => s.name).join(", ")}` : ""}`}
                      >
                        {m.name}
                      </span>
                    );
                  })}
                {snapLine !== null && <div className="snap" style={{ left: snapLine }} />}
                <div className="head" style={{ left: head }} />
              </div>
            ))}
            <div
              className="tl-track ruler tld-ruler"
              style={{ top: lanes * MARKER_ROW_H }}
              ref={ruler}
              data-tl="ruler"
              title="Drag to move through time. Double-click to add a marker."
            >
              {ticks.map((t) => (
                <span key={t} style={t === 0 ? { left: 0, transform: "none" } : { left: x(t) }}>
                  {tickLabel(t)}
                </span>
              ))}
              {snapLine !== null && <div className="snap" style={{ left: snapLine }} />}
              <div className="head" style={{ left: head }}>
                <b>{clock(playhead)} s</b>
              </div>
              {live.snap && (
                <span className="chip info tld-snapped" style={{ left: x(live.snap.t) + 10 }}>
                  Snapped to {live.snap.label}
                </span>
              )}
            </div>
            {rows}
            <NamesOverlay editor={editor} names={names} extra={rowsItem} timeline={sheet} />
          </div>
          {live.box && <div className="tld-box" style={{ left: live.box.left, top: live.box.top, width: live.box.width, height: live.box.height }} />}
        </div>
        {popover?.kind === "key" && anchor && (
          <KeyPopover
            editor={editor}
            doc={doc}
            target={popover.target}
            anchor={anchor}
            focus={popover.focus ?? false}
            onClose={closePopover}
            onCopy={() => copy(keysFor(popover.target))}
            onRemove={() => remove(keysFor(popover.target))}
          />
        )}
        {popover?.kind === "marker" && anchor && (
          <MarkerPopover
            editor={editor}
            doc={doc}
            name={popover.name}
            anchor={anchor}
            focusName={popover.focusName}
            focus={popover.focus ?? false}
            onClose={closePopover}
            onRenamed={(name) => setPopover({ kind: "marker", name, focusName: false })}
            onRemove={() => removeMarkerNamed(popover.name)}
          />
        )}
      </div>
    </>
  );
}
