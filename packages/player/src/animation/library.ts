/**
 * Animations the page can play by id: the built-ins and, later, the streamer's own (roadmap 7.2
 * brings those from the Core).
 */
import type { AnimationDocument } from "@showsteward/protocol";

export interface AnimationLibrary {
  get(id: string): AnimationDocument | undefined;
  ids(): string[];
}

/** A library over these documents. A later document with the same id replaces an earlier one. */
export function createAnimationLibrary(documents: readonly AnimationDocument[]): AnimationLibrary {
  const byId = new Map<string, AnimationDocument>();
  for (const doc of documents) byId.set(doc.id, doc);
  return {
    get: (id) => byId.get(id),
    ids: () => [...byId.keys()],
  };
}
