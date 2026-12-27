/**
 * S-A11, choosing what plays an animation. The screen opens at #animations/<id>/use in Animation
 * Studio's own frame (studio-app.tsx draws it there, without the editor around it, as the mock-up
 * shows it). It is also registered as the editor's "use" screen, so S-A05's links to it are live.
 */
import { createElement } from "react";
import { registerEditorScreen } from "../editor-registry.js";
import { UseScreen } from "./use-screen.js";

export { UsedByChip } from "./used-by-chip.js";
export { openUse, UseScreen, s11ReturnRoute } from "./use-screen.js";
export { assignRoute, assignRouteOf } from "./triggers-format.js";

registerEditorScreen({
  id: "use",
  crumb: "Use",
  Component: ({ editor }) => createElement(UseScreen, { id: editor.id, library: editor.library, connection: "connected" }),
});
