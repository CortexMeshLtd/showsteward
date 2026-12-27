/**
 * S-A08's particle cards show each preset drawn by the real player, not a picture of it: a small
 * animation of one particle layer, still until the card is pointed at or has focus, then playing
 * round and round. With "reduce motion" asked for, it stays still.
 */
import { useEffect, useMemo, useRef, type ReactElement } from "react";
import { animationDocumentSchema, ANIMATION_FORMAT, ANIMATION_VERSION, type AnimationDocument, type Colour, type ParticlePreset } from "@showsteward/protocol";
import { createParticleSystem, DEFAULT_COUNTS } from "@showsteward/player";
import { lessMotion } from "../../../less-motion.js";
import { createEditorPlayer } from "../editor-player.js";

/** The stage a thumbnail is drawn on (small, so seven of them stay cheap), and how long one round lasts. */
const THUMB = { width: 640, height: 360, durationMs: 3200 } as const;
/**
 * The particle layer is bigger than the thumbnail, centred across it and level with its top, so the
 * card shows the effect close up from where most of it starts: at the size of a card, pieces drawn
 * to fill a whole stage would be specks.
 */
const BOX = { width: 960, height: 720 } as const;
const thumbCount = (preset: ParticlePreset): number => Math.min(400, DEFAULT_COUNTS[preset] * 2);
/** The moment each still shows: when the most pieces are on screen (asked of the player's own particles), worked out once. */
const stills = new Map<ParticlePreset, number>();
export function stillAt(preset: ParticlePreset): number {
  const known = stills.get(preset);
  if (known !== undefined) return known;
  const system = createParticleSystem(
    { preset, count: thumbCount(preset), size: "medium", speed: "medium", spread: "wide", from: "top", seed: 7, colours: ["#ffffff"] },
    BOX,
    THUMB.durationMs,
  );
  let best = { at: THUMB.durationMs / 2, alive: -1 };
  for (let at = 200; at < THUMB.durationMs - 200; at += 100) {
    system.stepTo(at);
    if (system.alive() > best.alive) best = { at, alive: system.alive() };
  }
  stills.set(preset, best.at);
  return best.at;
}

export function thumbDocument(preset: ParticlePreset, colours: readonly Colour[]): AnimationDocument {
  return animationDocumentSchema.parse({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: `fx-thumb-${preset}`,
    name: preset,
    stage: { width: THUMB.width, height: THUMB.height },
    durationMs: THUMB.durationMs,
    layers: [{ type: "particles", id: "p", name: preset, x: THUMB.width / 2, y: BOX.height / 2, ...BOX, preset, count: thumbCount(preset), colours, seed: 7 }],
  });
}

export function ParticleThumb({
  preset,
  colours,
  live,
  tone,
}: {
  preset: ParticlePreset;
  colours: readonly Colour[];
  live: boolean;
  tone: string;
}): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(colours);
  const doc = useMemo(() => thumbDocument(preset, JSON.parse(key) as Colour[]), [preset, key]);
  const player = useRef<ReturnType<typeof createEditorPlayer> | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const p = createEditorPlayer(el, () => {
      p.seek(0);
      p.play();
    });
    player.current = p;
    try {
      p.show(doc, {}, stillAt(preset));
    } catch {
      // A thumbnail that cannot be drawn stays an empty tile; the name under it still says what it is.
    }
    return () => {
      p.stop();
      player.current = null;
    };
  }, [doc, preset]);

  useEffect(() => {
    const p = player.current;
    if (!p) return;
    if (live && !lessMotion()) {
      p.seek(0);
      p.play();
    } else {
      p.pause();
      p.seek(stillAt(preset));
    }
  }, [live, preset, doc]);

  return (
    <div className={`thumb fx-thumb ${tone}`} aria-hidden="true">
      <div ref={host} className="fx-thumb-host" />
    </div>
  );
}
