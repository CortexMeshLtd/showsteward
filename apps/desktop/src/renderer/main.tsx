/**
 * The dashboard window's script: draws the app (app.tsx) into the frame in index.html.
 * Bundled with React by scripts/build-window.mjs into dist/renderer/main.js (served at js/main.js).
 */
import { createRoot } from "react-dom/client";
import { App } from "./app.js";
import { pageBridge } from "./bridge.js";
import { applyRememberedAppearance } from "./appearance.js";

// macOS keeps its traffic lights at the left of the title bar (packages/ui frame.css).
if (navigator.userAgent.includes("Macintosh")) document.documentElement.dataset.platform = "mac";
// S-19: the look this window last had, until the Core says (appearance.ts).
applyRememberedAppearance(window.showsteward);

const root = document.getElementById("app");
if (!root) throw new Error("missing #app");
createRoot(root).render(<App bridge={pageBridge(window.showsteward)} />);
