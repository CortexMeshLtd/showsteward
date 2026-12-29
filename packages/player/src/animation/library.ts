/**
 * Animations the page can play by id: the built-ins. The streamer's own come from the Core with each play.
 */
import type { AnimationDocument } from "@showsteward/protocol";

export interface AnimationLibrary {
  get(id: string): AnimationDocument | undefined;
  ids(): string[];
}

/**
 * The documents ShowSteward made itself, whose HTML is drawn straight on the page. A copy of one that has been anywhere, such
 * as to the Core and back, isn't one of them, and is drawn in a closed frame like anybody's.
 */
const ours = new WeakSet<AnimationDocument>();
export const madeHere = <D extends AnimationDocument>(doc: D): D => {
  ours.add(doc);
  return doc;
};
export const isOurs = (doc: AnimationDocument): boolean => ours.has(doc);

/** A library over these documents. A later document with the same id replaces an earlier one. */
export function createAnimationLibrary(documents: readonly AnimationDocument[]): AnimationLibrary {
  const byId = new Map<string, AnimationDocument>();
  for (const doc of documents) byId.set(doc.id, doc);
  return {
    get: (id) => byId.get(id),
    ids: () => [...byId.keys()],
  };
}
