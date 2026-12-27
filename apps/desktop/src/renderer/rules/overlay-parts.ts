/**
 * What "Show or hide a widget" (S-17, decision record 48) can be pointed at: everything in any layout,
 * once each (protocol overlay-parts.ts, shared with the Core's list for hotkeys, decks and plugins).
 */
import { overlayParts, type OverlayParts } from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";

export { overlayParts, type OverlayPart, type OverlayParts } from "@showsteward/protocol";

/** The `widget` that means everything on the overlay. */
export const WHOLE_OVERLAY = "*";

export async function readOverlayParts(bridge: Pick<ShowStewardBridge, "request">): Promise<OverlayParts> {
  const { layouts } = await bridge.request("overlayLayouts.get", {});
  return overlayParts(
    await Promise.all(layouts.map(async ({ id, name }) => ({ id, name, widgets: (await bridge.request("overlayLayout.get", { layout: id })).layout.widgets }))),
  );
}
