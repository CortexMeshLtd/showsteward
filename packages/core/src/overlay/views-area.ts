/**
 * What the streamer called each view of the overlay before layouts (S-O05): kept in the `overlay-views`
 * settings area, by the view's name ("Chat only" for "chat-only"), and read for S-O22's names.
 */
import { playerNameSchema } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";
export interface OverlayViewLabels {
  labels: Record<string, string>;
}

export const overlayViewsArea = defineArea<OverlayViewLabels>({
  name: "overlay-views",
  version: 1,
  defaults: { labels: {} },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("must be an object");
    const raw = (data as { labels?: unknown }).labels;
    const labels: Record<string, string> = {};
    if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
      for (const [name, label] of Object.entries(raw)) {
        if (playerNameSchema.safeParse(name).success && typeof label === "string" && label.trim() !== "") labels[name] = label.trim().slice(0, 40);
      }
    }
    return { labels };
  },
});

/** "Chat only" for "chat-only" when the streamer never named it (the starting "alerts" and "chat" views). */
export function viewLabelOf(name: string, labels: Readonly<Record<string, string>>): string {
  const own = labels[name];
  if (own) return own;
  const words = name.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
