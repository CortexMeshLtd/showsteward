/**
 * The Studio window's script: draws the Studio (studio/studio-app.tsx) into the frame in studio.html.
 * Bundled with React by scripts/build-window.mjs into dist/renderer/studio.js (served at js/studio.js).
 */
import { createRoot } from "react-dom/client";
import { pageBridge } from "./bridge.js";
import { applyRememberedAppearance } from "./appearance.js";
import { StudioApp } from "./studio/studio-app.js";

// macOS keeps its traffic lights at the left of the title bar (packages/ui frame.css).
if (navigator.userAgent.includes("Macintosh")) document.documentElement.dataset.platform = "mac";
// S-19: the look this window last had, until the Core says (appearance.ts).
applyRememberedAppearance(window.showsteward);

const root = document.getElementById("app");
if (!root) throw new Error("missing #app");
createRoot(root).render(<StudioApp bridge={pageBridge(window.showsteward)} />);
