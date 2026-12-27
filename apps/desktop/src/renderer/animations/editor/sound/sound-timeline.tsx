/**
 * The timeline's sound rows (mock-ups S-A05 and S-A06, one timeline at both heights since UX-023):
 * inside a sound layer's bar, its real waveform in green, where the sound really plays (its marker
 * or start, for its trimmed length, cut where the animation or the bar ends), with its fades drawn
 * in. A double click on the bar opens Sound settings (S-A09, detail-timeline.tsx).
 */
import type { ReactElement } from "react";
import type { SoundLayer } from "@showsteward/protocol";
import { useEditorState, type EditorApi } from "../use-editor.js";
import { useWave } from "./sound-audio.js";
import { hearDocument, soundPlace } from "./sound-format.js";
import { clipPeaks, WaveBars } from "./sound-wave.js";

export function SoundWave({ editor, layer, x }: { editor: EditorApi; layer: SoundLayer; x: (ms: number) => number }): ReactElement {
  const doc = useEditorState(editor.store, (s) => s.doc);
  const wave = useWave(layer.asset);
  const ready = wave.kind === "ready" ? wave.wave : null;
  const place = soundPlace(doc, layer, ready?.durationMs ?? null);
  // Placed in the bar, which starts at the layer's start.
  const left = x(place.start) - x(layer.start);
  const width = Math.max(2, x(place.start + place.length) - x(place.start));
  // The fade out as the stream hears it (hearDocument works that out).
  const fadeOutMs = ready ? (hearDocument(doc, layer, ready.durationMs).layers[0] as SoundLayer).fadeOutMs : layer.fadeOutMs;
  return (
    <div className={layer.hidden ? "snd-clip snd-muted" : "snd-clip"} style={{ left, width }} aria-hidden="true">
      {ready ? (
        <WaveBars className="snd-clip-bars" peaks={clipPeaks(ready, layer, place.length, fadeOutMs, width)} height={16} loudest={ready.loudest} />
      ) : (
        <div className="wave" />
      )}
    </div>
  );
}
