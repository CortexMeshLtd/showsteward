/**
 * An extra window's script (D-61): draws the window (extra-window/extra-window-app.tsx) into the frame in
 * extra-window.html. Bundled with React by scripts/build-window.mjs into dist/renderer/extra-window.js (served at
 * js/extra-window.js).
 */
import { createRoot } from "react-dom/client";
import { applyRememberedAppearance } from "./appearance.js";
import { pageBridge } from "./bridge.js";
import { ExtraWindowApp } from "./extra-window/extra-window-app.js";

// macOS keeps its traffic lights at the left of the title bar (packages/ui frame.css).
if (navigator.userAgent.includes("Macintosh")) document.documentElement.dataset.platform = "mac";
// S-19: the look this window last had, until the Core says (appearance.ts).
applyRememberedAppearance(window.showsteward);

const root = document.getElementById("app");
if (!root) throw new Error("missing #app");
createRoot(root).render(<ExtraWindowApp bridge={pageBridge(window.showsteward)} />);
