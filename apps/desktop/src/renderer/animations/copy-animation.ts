/** A copy of an animation, to change. One that comes with ShowSteward is copied before it is edited, with the sound that comes with it. */
import { animationSounds, builtInAnimation, builtInSound, writeSound, type AnimationDocument, type AnimationEntry } from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { fetchDocument } from "./library-stage.js";

/** With the sound its catalogue entry names, where the document has none of its own. It counts as the sounds of whatever plays it. */
export function withBuiltInSound(doc: AnimationDocument, volume = 1): AnimationDocument {
  const name = builtInAnimation(doc.id)?.sound;
  if (!name || !builtInSound(name) || doc.kind !== "html" || animationSounds(doc).length > 0) return doc;
  return { ...doc, html: `${doc.html.trimEnd()}\n${writeSound({ name }, { volume })}\n` };
}

export interface CopyTo {
  /** Left out: beside the one copied. */
  readonly folder?: string | undefined;
  /** For one that comes with ShowSteward: how loud its sound was; null leaves the sound out. */
  readonly volume?: number | null;
}

export async function copyAnimation(
  bridge: Pick<ShowStewardBridge, "request">,
  entry: Pick<AnimationEntry, "id" | "builtIn" | "updatedAt">,
  { folder, volume = 1 }: CopyTo = {},
): Promise<AnimationEntry> {
  const to = { id: entry.id, ...(folder ? { folder } : {}) };
  if (!entry.builtIn) return bridge.request("animations.duplicate", to);
  const source = await fetchDocument(bridge as ShowStewardBridge, entry);
  if (!source) throw new Error("This animation isn't in this copy of ShowSteward, so it can't be copied.");
  return bridge.request("animations.duplicate", { ...to, source: volume === null ? source : withBuiltInSound(source, volume) });
}
