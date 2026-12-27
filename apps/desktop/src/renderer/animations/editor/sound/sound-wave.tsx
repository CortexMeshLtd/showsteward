/**
 * Waveforms drawn from the real file (mock-up S-A09's big waveform with its pink trim handles, and
 * the green sound clips on S-A05's timeline). Bars two pixels wide with a two-pixel gap, as the
 * mock-ups draw them, each as tall as the loudest sound in its slice of the file.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement, type RefObject } from "react";
import type { SoundLayer } from "@showsteward/protocol";
import { useHearing, type Wave, type WaveState } from "./sound-audio.js";
import { fadeGain, peaksBetween, seconds, soundSpan, type SoundSpan } from "./sound-format.js";

const BAR = 2;
const GAP = 2;

/** An element's width in px, kept up to date. */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** The bars for `width` px: how many fit. */
export const barsFor = (width: number): number => Math.max(0, Math.floor((width + GAP) / (BAR + GAP)));

/** Bars for these peaks (0 to 1, against `loudest`), centred in `height`. */
export function WaveBars({
  peaks,
  height,
  loudest,
  className,
}: {
  peaks: readonly number[];
  height: number;
  loudest: number;
  className?: string;
}): ReactElement {
  const width = Math.max(1, peaks.length * (BAR + GAP) - GAP);
  let d = "";
  peaks.forEach((p, i) => {
    // On a square-root scale, as sound editors draw it, so a quiet tail still shows.
    const h = Math.max(1.5, Math.sqrt(Math.min(1, p / loudest)) * height);
    d += `M${i * (BAR + GAP)} ${((height - h) / 2).toFixed(1)}h${BAR}v${h.toFixed(1)}h-${BAR}z`;
  });
  return (
    <svg className={className} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

// ---------- S-A09's big waveform ----------

export interface BigWaveProps {
  layer: SoundLayer;
  wave: WaveState;
  /** The file's length, ms, when known. */
  fileMs: number | null;
  disabled: boolean;
  onTrim: (startMs: number, endMs: number) => void;
  onSettle: () => void;
}

const pct = (ms: number, span: SoundSpan): string => `${span.file > 0 ? (ms / span.file) * 100 : 0}%`;

/** The whole file, the cut parts shaded, the fades shown, and the two pink handles. */
export function BigWave({ layer, wave, fileMs, disabled, onTrim, onSettle }: BigWaveProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const drag = useRef<{ pointer: number; which: "start" | "end" } | null>(null);
  const span = soundSpan(layer, fileMs ?? 0);
  const ready = wave.kind === "ready" ? wave.wave : null;

  const at = (clientX: number): number => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || !fileMs) return 0;
    return Math.round(((clientX - rect.left) / rect.width) * fileMs);
  };
  const move = (which: "start" | "end", ms: number): void => {
    if (which === "start") onTrim(ms, span.end);
    else onTrim(span.start, ms);
  };
  const down = (which: "start" | "end") => (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0 || !fileMs) return;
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
    onSettle();
  };
  const key = (which: "start" | "end") => (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || !fileMs) return;
    const now = which === "start" ? span.start : span.end;
    const step = event.shiftKey || event.key === "PageUp" || event.key === "PageDown" ? 100 : 10;
    let to: number | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown" || event.key === "PageDown") to = now - step;
    else if (event.key === "ArrowRight" || event.key === "ArrowUp" || event.key === "PageUp") to = now + step;
    else if (event.key === "Home") to = which === "start" ? 0 : span.start;
    else if (event.key === "End") to = which === "start" ? span.end : fileMs;
    if (to === null) return;
    event.preventDefault();
    move(which, to);
  };

  const handle = (which: "start" | "end"): ReactElement => {
    const value = which === "start" ? span.start : span.end;
    return (
      <div
        className="snd-trim"
        style={{ left: `calc(${pct(value, span)} - 4px)` }}
        role="slider"
        tabIndex={disabled || !fileMs ? -1 : 0}
        aria-label={which === "start" ? "Start of the sound" : "End of the sound"}
        aria-valuemin={which === "start" ? 0 : span.start}
        aria-valuemax={which === "start" ? span.end : span.file}
        aria-valuenow={value}
        aria-valuetext={`${seconds(value)} seconds`}
        aria-disabled={disabled || !fileMs ? "true" : undefined}
        onPointerDown={down(which)}
        onPointerMove={moved}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key(which)}
        onBlur={onSettle}
      />
    );
  };

  return (
    <div className={disabled ? "snd-bigwave is-off" : "snd-bigwave"} ref={box}>
      {ready ? (
        <WaveBars className="snd-bigwave-bars" peaks={peaksBetween(ready.envelope, 0, ready.durationMs, barsFor(width))} height={92} loudest={ready.loudest} />
      ) : (
        <div className="snd-bigwave-note small muted">{wave.kind === "failed" ? "The waveform could not be read from this file." : "Reading the sound…"}</div>
      )}
      {fileMs ? (
        <>
          <div className="snd-cut" style={{ left: 0, width: pct(span.start, span) }} />
          <div className="snd-cut" style={{ right: 0, width: pct(span.file - span.end, span) }} />
          {layer.fadeInMs > 0 && <div className="snd-fade" style={{ left: pct(span.start, span), width: pct(Math.min(layer.fadeInMs, span.plays), span) }} />}
          {layer.fadeOutMs > 0 && (
            <div
              className="snd-fade out"
              style={{ left: pct(span.end - Math.min(layer.fadeOutMs, span.plays), span), width: pct(Math.min(layer.fadeOutMs, span.plays), span) }}
            />
          )}
          <HearHead id={layer.id} span={span} />
          {handle("start")}
          {handle("end")}
        </>
      ) : null}
    </div>
  );
}

/** While "Hear it" plays this layer, a line where it has got to. */
function HearHead({ id, span }: { id: string; span: SoundSpan }): ReactElement | null {
  const hearing = useHearing();
  const [t, setT] = useState(0);
  const on = hearing?.key === id;
  useEffect(() => {
    if (!on || !hearing) return;
    let frame = requestAnimationFrame(function follow() {
      setT(hearing.time());
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [on, hearing]);
  if (!on) return null;
  return <div className="snd-head" style={{ left: pct(Math.min(span.end, span.start + t), span) }} />;
}

// ---------- a clip on the timeline ----------

/** The part of the file that plays, its fades drawn in, for `width` px. */
export function clipPeaks(wave: Wave, layer: SoundLayer, lengthMs: number, fadeOutMs: number, width: number): number[] {
  const span = soundSpan(layer, wave.durationMs);
  const bars = barsFor(width);
  const peaks = peaksBetween(wave.envelope, span.start, span.start + lengthMs, bars);
  return peaks.map((p, i) => p * fadeGain(((i + 0.5) / Math.max(1, bars)) * lengthMs, lengthMs, layer.fadeInMs, fadeOutMs));
}
