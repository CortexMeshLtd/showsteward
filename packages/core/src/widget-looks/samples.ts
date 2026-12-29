import { isWidgetType, WIDGET_SAMPLES } from "@showsteward/protocol";

/** Something to draw in the look preview (preview.ts) where nobody has followed or donated yet, or no counter is picked. The other kinds' are LOOK_MADE_UP's. */
const SAMPLED = ["counter", "latest-follower", "latest-donation"] as const;

/** Undefined where the widget has something of its own to show, or none is made up for its kind here. */
export function sampleValues(type: string, props: Readonly<Record<string, unknown>>): Record<string, unknown> | undefined {
  if (!isWidgetType(type) || !(SAMPLED as readonly string[]).includes(type) || WIDGET_SAMPLES[type].has?.(props)) return undefined;
  return (
    WIDGET_SAMPLES[type].live(props, { steps: [], since: 0, began: 0, now: 0, card: { artwork: true, artist: true, requestText: "" }, still: true }) ??
    undefined
  );
}
