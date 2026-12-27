/**
 * S-A09's changes to a sound layer, as editor commands (editor-store.ts), so each can be undone.
 * Dragging a trim handle or a slider is one undo step (the `coalesce` keys). Volume is the Simple
 * view's own command (editor-simple.ts `setSoundVolume`), so both screens change it the same way.
 */
import type { AnimationDocument, Asset, SoundLayer } from "@showsteward/protocol";
import { addLayer, patchLayer, removeLayers } from "../editor-commands.js";
import { findLayer } from "../editor-model.js";
import type { CommandResult, EditorCommand } from "../editor-store.js";
import { faded, trimmed, withStart, type StartChoice } from "./sound-format.js";

type SoundAsset = Pick<Asset, "id" | "name">;

const onSound = (name: string, id: string, change: (layer: SoundLayer) => SoundLayer, coalesce?: string): EditorCommand =>
  patchLayer(name, id, (layer) => (layer.type === "sound" ? change(layer) : layer), coalesce);

/** The sound layers of a document, in list order (those in groups included). */
export function soundLayers(doc: Pick<AnimationDocument, "layers">): SoundLayer[] {
  return doc.layers.flatMap((l) => (l.type === "sound" ? [l] : l.type === "group" ? l.children.filter((c): c is SoundLayer => c.type === "sound") : []));
}

/** The sound S-A09 shows: the selected layer if it is a sound, else the first sound. */
export function currentSound(doc: Pick<AnimationDocument, "layers">, selected: string | null): SoundLayer | null {
  const layer = selected ? findLayer(doc, selected) : null;
  if (layer?.type === "sound") return layer;
  return soundLayers(doc)[0] ?? null;
}

/**
 * S-A09 "Pick a sound": another file for this layer. Its trim starts again; volume, fades and timing
 * stay. With a fade out, the end is written down (sound-format.ts `trimmed`) when the file's length is known.
 */
export function changeSound(id: string, asset: SoundAsset & { durationMs?: number | null }): EditorCommand {
  return onSound("Change sound", id, (layer) => {
    if (layer.asset === asset.id) return layer;
    const fresh = { ...layer, asset: asset.id, name: asset.name.slice(0, 80), trimStartMs: 0, trimEndMs: null };
    return asset.durationMs ? { ...fresh, ...trimmed(fresh, 0, asset.durationMs, asset.durationMs) } : fresh;
  });
}

/** A new sound layer, at the back of the list, out of the way of the pictures; it becomes the selection. */
export function addSound(asset: SoundAsset): EditorCommand {
  const add = addLayer({ type: "sound", id: "sound", name: asset.name.slice(0, 80), asset: asset.id }, null);
  return {
    name: "Add sound",
    run: (doc): CommandResult | null => {
      const out = add.run(doc);
      if (!out || "layers" in out) return null;
      const added = out.doc.layers[0]!;
      return { doc: { ...out.doc, layers: [...out.doc.layers.slice(1), added] }, select: [added.id] };
    },
  };
}

/** S-A09 "No sound": this sound layer goes. */
export function removeSound(id: string): EditorCommand {
  return { ...removeLayers([id]), name: "Remove sound" };
}

/** S-A09 Trim, from the handles or typed times. */
export function setTrim(id: string, startMs: number, endMs: number, fileMs: number): EditorCommand {
  return onSound("Trim sound", id, (layer) => ({ ...layer, ...trimmed(layer, startMs, endMs, fileMs) }), `trim:${id}`);
}

/** S-A09 Fade in and Fade out. */
export function setFade(id: string, which: "in" | "out", ms: number, fileMs: number): EditorCommand {
  return onSound(
    which === "in" ? "Change fade in" : "Change fade out",
    id,
    (layer) => ({ ...layer, ...faded(layer, which, ms, fileMs) }),
    `fade-${which}:${id}`,
  );
}

/** S-A09 "Starts". Typing a time coalesces. */
export function setStart(id: string, choice: StartChoice): EditorCommand {
  return {
    name: "Change when the sound starts",
    ...(choice.kind === "time" ? { coalesce: `start:${id}` } : {}),
    run: (doc) => patchLayer("", id, (layer) => (layer.type === "sound" ? (withStart(doc, layer, choice) ?? layer) : layer)).run(doc),
  };
}

/** S-A09 "Lower the music while this plays": off, a little, by half, a lot. */
export function setDuck(id: string, duck: SoundLayer["duck"]): EditorCommand {
  return onSound(duck === "off" ? "Stop lowering the music" : "Lower the music", id, (layer) => (layer.duck === duck ? layer : { ...layer, duck }));
}

/** S-A09 "When alerts are muted": what the sound does while "Mute alert sounds" (D-20, a deck button) is on. */
export function setWhenMuted(id: string, whenMuted: SoundLayer["whenMuted"]): EditorCommand {
  return onSound("Change what happens when alerts are muted", id, (layer) => (layer.whenMuted === whenMuted ? layer : { ...layer, whenMuted }));
}

/** S-A09 "Counts as": which dashboard volume (D-20 Alert sounds or Effect sounds) moves it; the overlay bus it plays through. */
export function setBus(id: string, bus: SoundLayer["bus"]): EditorCommand {
  return onSound("Change what the sound counts as", id, (layer) => (layer.bus === bus ? layer : { ...layer, bus }));
}
