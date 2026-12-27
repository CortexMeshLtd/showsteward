/**
 * S-A03's sound rows (UX-141): each sound's own waveform, read from the file as the editor's sound
 * screen reads it (sound-audio.ts keeps one per file), drawn with the editor's bars. A row starts
 * reading its file once it scrolls into view, so a long list does not decode every sound at once.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { useWave } from "../animations/editor/sound/sound-audio.js";
import { peaksBetween } from "../animations/editor/sound/sound-format.js";
import { barsFor, WaveBars } from "../animations/editor/sound/sound-wave.js";

/** The waveform's width and height, px. */
export const ASSET_WAVE_WIDTH = 300;
const HEIGHT = 18;

export function AssetWave({ asset }: { asset: string }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = box.current;
    if (seen || !el) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setSeen(true);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [seen]);
  const wave = useWave(seen ? asset : null);
  const ready = wave.kind === "ready" ? wave.wave : null;
  return (
    <div className="as-wave" ref={box} aria-hidden="true" data-wave={ready ? "ready" : wave.kind}>
      {ready && (
        <WaveBars
          className="as-wave-bars"
          peaks={peaksBetween(ready.envelope, 0, ready.durationMs, barsFor(ASSET_WAVE_WIDTH))}
          height={HEIGHT}
          loudest={ready.loudest}
        />
      )}
    </div>
  );
}
