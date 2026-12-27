/**
 * S-57 "The part that plays": the whole file's waveform with the parts left out shaded, and two handles. Drag a
 * handle, or move it with Left and Right by a tenth of a second (Home and End go as far as it may). The part is
 * kept inside the file, at least a tenth of a second long and no longer than its kind may play (sounds-format
 * movePart). What is dragged shows at once and is saved when the handle is let go or loses the focus.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from "react";
import type { Sound } from "@showsteward/protocol";
import { useWave } from "../animations/editor/sound/sound-audio.js";
import { peaksBetween } from "../animations/editor/sound/sound-format.js";
import { barsFor, useWidth, WaveBars } from "../animations/editor/sound/sound-wave.js";
import { movePart, partWords, secondsText, type Part } from "./sounds-format.js";

const STEP_MS = 100;
/** Keys moved a handle: saved this long after the last press (and at once when the editor goes). */
const KEYS_SAVE_MS = 600;
const HEIGHT = 64;

export interface SoundPartProps {
  asset: string;
  kind: Sound["kind"];
  fileMs: number;
  part: Part;
  disabled: boolean;
  /** The part as let go: saved. */
  onChange: (part: Part) => void;
}

export function SoundPart({ asset, kind, fileMs, part, disabled, onChange }: SoundPartProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const wave = useWave(asset);
  const ready = wave.kind === "ready" ? wave.wave : null;
  const [moving, setMoving] = useState<Part | null>(null);
  // The part as last moved, so two quick key presses build on each other (lesson 48).
  const latest = useRef<Part | null>(null);
  const drag = useRef<{ pointer: number; which: "start" | "end" } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const save = useRef(onChange);
  save.current = onChange;
  // A part moved with the keys and not saved yet is saved when the editor goes, never dropped (lesson 3).
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (latest.current) save.current(latest.current);
    },
    [],
  );
  const shown = moving ?? part;
  const usable = !disabled && fileMs > 0;
  const pct = (ms: number): string => `${fileMs > 0 ? (ms / fileMs) * 100 : 0}%`;

  const move = (which: "start" | "end", ms: number): void => {
    const next = movePart(which, ms, latest.current ?? part, fileMs, kind);
    latest.current = next;
    setMoving(next);
  };
  const settle = (): void => {
    clearTimeout(timer.current);
    const done = latest.current;
    latest.current = null;
    setMoving(null);
    if (done && (done.startMs !== part.startMs || done.endMs !== part.endMs)) save.current(done);
  };
  const at = (clientX: number): number => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return ((clientX - rect.left) / rect.width) * fileMs;
  };
  const down = (which: "start" | "end") => (event: PointerEvent<HTMLDivElement>) => {
    if (!usable || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, which };
  };
  const moved = (event: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (d?.pointer === event.pointerId) move(d.which, at(event.clientX));
  };
  const up = (event: PointerEvent<HTMLDivElement>): void => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    settle();
  };
  const key = (which: "start" | "end") => (event: KeyboardEvent<HTMLDivElement>) => {
    if (!usable) return;
    const now = latest.current ?? part;
    const value = which === "start" ? now.startMs : now.endMs;
    let to: number | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") to = value - STEP_MS;
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") to = value + STEP_MS;
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = fileMs;
    else if (event.key === "Enter") return settle();
    if (to === null) return;
    event.preventDefault();
    move(which, to);
    clearTimeout(timer.current);
    timer.current = setTimeout(settle, KEYS_SAVE_MS);
  };

  const handle = (which: "start" | "end"): ReactElement => {
    const value = which === "start" ? shown.startMs : shown.endMs;
    return (
      <div
        className="sn-trim"
        style={{ left: `calc(${pct(value)} - 4px)` }}
        role="slider"
        tabIndex={usable ? 0 : -1}
        aria-label={which === "start" ? "Where it starts" : "Where it ends"}
        aria-valuemin={which === "start" ? 0 : shown.startMs}
        aria-valuemax={which === "start" ? shown.endMs : fileMs}
        aria-valuenow={value}
        aria-valuetext={secondsText(value)}
        aria-disabled={usable ? undefined : "true"}
        onPointerDown={down(which)}
        onPointerMove={moved}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key(which)}
        onBlur={settle}
      />
    );
  };

  const words = partWords(shown, fileMs);
  return (
    <>
      <div ref={box} className={kind === "video" ? "sn-bigwave vid" : "sn-bigwave"} data-wave={wave.kind}>
        {ready && fileMs > 0 && width > 0 && (
          <WaveBars className="sn-bigwave-bars" peaks={peaksBetween(ready.envelope, 0, fileMs, barsFor(width))} height={HEIGHT} loudest={ready.loudest} />
        )}
        <div className="sn-cut" style={{ left: 0, width: pct(shown.startMs) }} />
        <div className="sn-cut" style={{ right: 0, width: `${fileMs > 0 ? 100 - (shown.endMs / fileMs) * 100 : 0}%` }} />
        {handle("start")}
        {handle("end")}
      </div>
      <div className="row small muted sn-part-words" aria-live="polite">
        <span>
          Starts at <b className="num">{words.starts}</b>
        </span>
        <span className="spacer" />
        <span>
          Plays for <b className="num">{words.plays}</b>
        </span>
        <span className="spacer" />
        <span>
          Ends at <b className="num">{words.ends}</b> of {words.of}
        </span>
      </div>
    </>
  );
}
