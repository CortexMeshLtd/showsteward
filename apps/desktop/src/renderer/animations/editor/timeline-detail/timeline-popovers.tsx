/**
 * The detailed timeline's two popovers (mock-up S-A06):
 *
 *   Keyframe   "Keyframe · Position  0.60 s": the value it holds (X and Y...), "How it arrives
 *              here" with every easing the format has, the curve drawn, what the easing does, Copy
 *              and Remove. On a layer's own row (all its properties at one moment) it changes the
 *              easing of them all.
 *   Marker     its name, when it is, its kind (a moment, or where the animation starts to leave),
 *              the sounds lined up with it, Remove.
 *
 * Each is placed by the thing it belongs to, inside the timeline's frame, below it when there is
 * room and above it when not. Escape closes it and puts focus back; so does a click outside it.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { EXIT_MARKER, type AnimationDocument, type Easing } from "@showsteward/protocol";
import type { Vec } from "@showsteward/player";
import { Icon } from "@showsteward/ui";
import { rovingKeys, rovingTab } from "../../../shell/roving-keys.js";
import { clock } from "../editor-format.js";
import { findLayer, isVisual } from "../editor-model.js";
import type { EditorApi } from "../use-editor.js";
import {
  EASING_TEXT,
  easingBaseline,
  easingCommand,
  easingPath,
  frameOf,
  freshMarkerName,
  isFirstKey,
  keyValueCommand,
  layerKeys,
  linedUp,
  markerKind,
  markerNameProblem,
  linedUpLengths,
  moveMarkerCommand,
  renameMarkerCommand,
  TRACK_WORDS,
  type KeyRef,
  type TrackName,
} from "./timeline-edit.js";

/** Where a popover hangs from: the thing's box in the window (px), and the window's size. */
export interface Anchor {
  readonly left: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

const POP_W = 300;

/** The popover's frame: placed under (or over) its anchor, closed by Escape or a click outside. */
function Pop({
  anchor,
  label,
  onClose,
  children,
  className,
  focus,
}: {
  anchor: Anchor;
  label: string;
  onClose: (refocus: boolean) => void;
  children: ReactNode;
  className?: string;
  focus?: boolean;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setH(el.scrollHeight);
    if (focus) el.focus({ preventScroll: true });
    const observer = new ResizeObserver(() => setH(el.scrollHeight));
    observer.observe(el);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens
  }, []);
  useEffect(() => {
    const outside = (event: Event): void => {
      if (!box.current?.contains(event.target as Node)) onClose(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [onClose]);
  const left = Math.max(8, Math.min(anchor.width - POP_W - 8, anchor.left + 24));
  const roomBelow = anchor.height - anchor.bottom - 16;
  const roomAbove = anchor.top - 16;
  const under = h <= roomBelow || roomBelow >= roomAbove;
  const room = under ? roomBelow : roomAbove;
  const shown = Math.min(h, Math.max(120, room));
  const top = under ? anchor.bottom + 16 : anchor.top - 8 - shown;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    }
    // Keys typed here are not the timeline's.
    event.stopPropagation();
  };
  return (
    <div
      ref={box}
      className={["tld-pop", className].filter(Boolean).join(" ")}
      style={{ left, top, width: POP_W, maxHeight: Math.max(120, room) }}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

/** A number box with a letter before it (S-A06's X and Y): changes as it is typed, one undo step per field. */
function ValueField({
  letter,
  label,
  value,
  onValue,
  digits = 0,
  autoFocus,
}: {
  letter: string;
  label: string;
  value: number;
  onValue: (v: number) => void;
  digits?: number;
  autoFocus?: boolean;
}): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const shown = digits === 0 ? String(Math.round(value)) : String(Math.round(value * 10 ** digits) / 10 ** digits);
  return (
    <div className="numf">
      <label htmlFor={id} aria-label={label}>
        {letter}
      </label>
      <input
        id={id}
        className="input"
        inputMode="decimal"
        autoFocus={autoFocus}
        value={draft ?? shown}
        onFocus={(e) => setDraft(e.currentTarget.value)}
        onChange={(e) => {
          const text = e.currentTarget.value;
          setDraft(text);
          const v = Number(text.trim());
          if (text.trim() !== "" && Number.isFinite(v)) onValue(v);
        }}
        onBlur={() => setDraft(null)}
      />
    </div>
  );
}

/** The value fields for one property's keyframe, in the words the inspector uses. */
function KeyValues({ editor, doc, target }: { editor: EditorApi; doc: AnimationDocument; target: KeyRef }): ReactElement | null {
  const frame = frameOf(doc, target);
  const layer = findLayer(doc, target.layer);
  if (!frame || !layer || !isVisual(layer)) return null;
  const set = (value: number | Vec): void => {
    editor.run(keyValueCommand(target, value));
  };
  const v = frame.value;
  const pair = (a: number, b: number): Vec => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000];
  switch (target.track) {
    case "position": {
      const [x, y] = v as Vec;
      return (
        <div className="tld-pair">
          <ValueField letter="X" label="Across, px" value={x} onValue={(n) => set(pair(n, y))} />
          <ValueField letter="Y" label="Down, px" value={y} onValue={(n) => set(pair(x, n))} />
        </div>
      );
    }
    case "scale": {
      const [sx, sy] = v as Vec;
      // Shown as the size on the stage, like the inspector's W and H.
      const w = layer.width || 1;
      const h = layer.height || 1;
      return (
        <div className="tld-pair">
          <ValueField letter="W" label="Width, px" value={sx * w} onValue={(n) => set(pair(n / w, sy))} />
          <ValueField letter="H" label="Height, px" value={sy * h} onValue={(n) => set(pair(sx, n / h))} />
        </div>
      );
    }
    case "offset": {
      const [dx, dy] = v as Vec;
      return (
        <div className="tld-pair">
          <ValueField letter="X" label="Moved across, px" value={dx} onValue={(n) => set(pair(n, dy))} />
          <ValueField letter="Y" label="Moved down, px" value={dy} onValue={(n) => set(pair(dx, n))} />
        </div>
      );
    }
    case "anchor": {
      const [ax, ay] = v as Vec;
      return (
        <div className="tld-pair">
          <ValueField letter="X" label="Anchor across, %" value={ax * 100} onValue={(n) => set(pair(n / 100, ay))} />
          <ValueField letter="Y" label="Anchor down, %" value={ay * 100} onValue={(n) => set(pair(ax, n / 100))} />
        </div>
      );
    }
    case "rotation":
      return (
        <div className="tld-pair">
          <ValueField letter="°" label="Rotation, degrees" value={v as number} digits={1} onValue={(n) => set(Math.max(-36_000, Math.min(36_000, n)))} />
        </div>
      );
    default:
      return (
        <div className="tld-pair">
          <ValueField
            letter="%"
            label={`${TRACK_WORDS[target.track]}, per cent`}
            value={(v as number) * 100}
            onValue={(n) => set(Math.max(0, Math.min(1, n / 100)))}
          />
        </div>
      );
  }
}

export interface KeyTarget {
  readonly layer: string;
  readonly t: number;
  /** Null: the layer's own row, every property with a keyframe at t. */
  readonly track: TrackName | null;
}

/** The keyframes a target names. */
export function targetKeys(doc: AnimationDocument, target: KeyTarget): KeyRef[] {
  const layer = findLayer(doc, target.layer);
  if (!layer) return [];
  if (target.track)
    return frameOf(doc, { layer: target.layer, track: target.track, t: target.t }) ? [{ layer: target.layer, track: target.track, t: target.t }] : [];
  return layerKeys(layer).filter((k) => k.t === target.t);
}

export function KeyPopover({
  editor,
  doc,
  target,
  anchor,
  focus,
  onClose,
  onCopy,
  onRemove,
}: {
  editor: EditorApi;
  doc: AnimationDocument;
  target: KeyTarget;
  anchor: Anchor;
  focus: boolean;
  onClose: (refocus: boolean) => void;
  onCopy: () => void;
  onRemove: () => void;
}): ReactElement | null {
  const [preview, setPreview] = useState<Easing | null>(null);
  const easeId = useId();
  const layer = findLayer(doc, target.layer);
  const keys = targetKeys(doc, target);
  if (!layer || keys.length === 0) return null;
  const easings = new Set(keys.map((k) => frameOf(doc, k)!.easing));
  const current = easings.size === 1 ? [...easings][0]! : null;
  const shown = preview ?? current ?? "linear";
  const about = EASING_TEXT.find((e) => e.easing === shown)!;
  const first = keys.every((k) => isFirstKey(doc, k));
  const title = target.track ? `Keyframe · ${TRACK_WORDS[target.track]}` : `Keyframe · ${layer.name}`;
  return (
    <Pop anchor={anchor} label={`${title} at ${clock(target.t)} s`} onClose={onClose} className="tld-key-pop" focus={focus}>
      <div className="row between">
        <b className="truncate">{title}</b>
        <span className="num small dim">{clock(target.t)} s</span>
      </div>
      {target.track ? (
        <KeyValues editor={editor} doc={doc} target={keys[0]!} />
      ) : (
        <span className="small dim">
          {keys.length === 1 ? `${TRACK_WORDS[keys[0]!.track]} at this moment.` : `${keys.map((k) => TRACK_WORDS[k.track]).join(", ")} at this moment.`}
        </span>
      )}
      <div className="field">
        <span className="label" id={easeId}>
          How it arrives here
        </span>
        <div className="row wrap tld-eases" role="radiogroup" aria-labelledby={easeId} onKeyDown={rovingKeys}>
          {EASING_TEXT.map((e, i) => (
            <button
              key={e.easing}
              type="button"
              role="radio"
              aria-checked={current === e.easing}
              tabIndex={rovingTab(
                i,
                EASING_TEXT.findIndex((x) => x.easing === current),
              )}
              className={current === e.easing ? "chip accent tld-ease" : "chip tld-ease"}
              onPointerEnter={() => setPreview(e.easing)}
              onPointerLeave={() => setPreview(null)}
              onFocus={() => setPreview(e.easing)}
              onBlur={() => setPreview(null)}
              onClick={() => editor.run(easingCommand(keys, e.easing))}
            >
              {e.label}
            </button>
          ))}
        </div>
      </div>
      <svg viewBox="0 0 260 60" className="tld-curve" role="img" aria-label={`${about.label} curve`}>
        <path d={easingPath(shown)} fill="none" stroke="var(--accent)" strokeWidth="2" />
        <path d={easingBaseline(260, 60, 8, shown)} fill="none" stroke="var(--line-strong)" strokeDasharray="3 4" />
      </svg>
      <span className="small dim">{about.about}</span>
      {first && (
        <span className="small dim">
          This is the first keyframe in its row: it is where things start, so how it arrives only counts once one is put before it.
        </span>
      )}
      <div className="row">
        <button type="button" className="btn sm ghost" onClick={onCopy}>
          <Icon name="copy" size="sm" /> Copy
        </button>
        <span className="spacer" />
        <button type="button" className="btn sm danger" onClick={onRemove}>
          <Icon name="trash" size="sm" /> Remove
        </button>
      </div>
    </Pop>
  );
}

const secondsText = (ms: number): string => (Math.round(ms) / 1000).toFixed(2);

export function MarkerPopover({
  editor,
  doc,
  name,
  anchor,
  focus,
  focusName,
  onClose,
  onRenamed,
  onRemove,
}: {
  editor: EditorApi;
  doc: AnimationDocument;
  name: string;
  anchor: Anchor;
  focus: boolean;
  focusName: boolean;
  onClose: (refocus: boolean) => void;
  onRenamed: (name: string) => void;
  onRemove: () => void;
}): ReactElement | null {
  const marker = doc.markers.find((m) => m.name === name);
  const [draft, setDraft] = useState(name);
  const [time, setTime] = useState<string | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  const nameId = useId();
  const timeId = useId();
  const input = useRef<HTMLInputElement>(null);
  /** How long its sounds were when typing a time began: digit by digit, the marker passes through times on the way. */
  const lengths = useRef<ReadonlyMap<string, number>>(new Map());
  useEffect(() => setDraft(name), [name]);
  useLayoutEffect(() => {
    if (focusName) input.current?.select();
  }, [focusName]);
  if (!marker) return null;
  const problem = draft === name ? null : markerNameProblem(doc, name, draft);
  const rename = (to: string): void => {
    const clean = to.replace(/\s+/g, " ").trim();
    if (clean === name || markerNameProblem(doc, name, clean)) return;
    if (editor.run(renameMarkerCommand(name, clean))) onRenamed(clean);
  };
  const kind = markerKind(name);
  const otherExit = kind === "moment" ? doc.markers.find((m) => m.name === EXIT_MARKER) : undefined;
  const setKind = (next: "moment" | "exit"): void => {
    if (next === kind) return;
    if (next === "exit") {
      if (otherExit) return;
      setBefore(name);
      rename(EXIT_MARKER);
    } else rename(before && !doc.markers.some((m) => m.name === before) ? before : freshMarkerName(doc, "moment"));
  };
  const sounds = linedUp(doc, name);
  return (
    <Pop anchor={anchor} label={`Marker "${name}"`} onClose={onClose} className="tld-marker-pop" focus={focus && !focusName}>
      <div className="row between">
        <b className="truncate">
          <Icon name="flag" size="sm" /> Marker
        </b>
        <span className="num small dim">{clock(marker.t)} s</span>
      </div>
      <div className="field">
        <label htmlFor={nameId}>Name</label>
        <input
          ref={input}
          id={nameId}
          className="input"
          value={draft}
          maxLength={40}
          autoFocus={focusName}
          aria-invalid={problem ? "true" : undefined}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              rename(draft);
            }
          }}
          onBlur={() => {
            if (!problem) rename(draft);
            else setDraft(name);
          }}
        />
        {problem && <span className="small tld-bad">{problem}</span>}
      </div>
      <div className="field">
        <label htmlFor={timeId}>At (seconds)</label>
        <input
          id={timeId}
          className="input num"
          inputMode="decimal"
          value={time ?? secondsText(marker.t)}
          onFocus={(e) => {
            setTime(e.currentTarget.value);
            lengths.current = linedUpLengths(doc, name);
          }}
          onChange={(e) => {
            const text = e.currentTarget.value;
            setTime(text);
            const v = Number(text.trim());
            if (text.trim() !== "" && Number.isFinite(v)) editor.run(moveMarkerCommand(name, Math.round(v * 1000), `marker-time:${name}`, lengths.current));
          }}
          onBlur={() => {
            setTime(null);
            editor.store.settle();
          }}
        />
      </div>
      <div className="field">
        <span className="label" id={`${nameId}-kind`}>
          Kind
        </span>
        <div className="seg" role="radiogroup" aria-labelledby={`${nameId}-kind`} onKeyDown={rovingKeys}>
          <button
            type="button"
            role="radio"
            aria-checked={kind === "moment"}
            tabIndex={kind === "moment" ? 0 : -1}
            className={kind === "moment" ? "on" : undefined}
            onClick={() => setKind("moment")}
          >
            A moment
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === "exit"}
            tabIndex={kind === "exit" ? 0 : -1}
            aria-disabled={otherExit ? "true" : undefined}
            className={kind === "exit" ? "on" : otherExit ? "is-later" : undefined}
            title={otherExit ? `Only one marker can be the way out: "${EXIT_MARKER}" is at ${clock(otherExit.t)} s.` : undefined}
            onClick={() => setKind("exit")}
          >
            Where it leaves
          </button>
        </div>
        <span className="small dim">
          {kind === "exit"
            ? `Called "${EXIT_MARKER}": its way out starts here. An alert set to stay longer or shorter waits here, or comes here sooner.`
            : "A named moment to line sounds and movement up with. Things you drag click onto it."}
        </span>
      </div>
      {sounds.length > 0 && <span className="small dim">Lined up with it, and moves with it: {sounds.map((s) => s.name).join(", ")}.</span>}
      <div className="row">
        <span className="spacer" />
        <button type="button" className="btn sm danger" onClick={onRemove}>
          <Icon name="trash" size="sm" /> Remove
        </button>
      </div>
    </Pop>
  );
}
