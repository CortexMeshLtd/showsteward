/**
 * The one script inside a widget's own look (decision 72), bundled as `look.js` beside the overlay page's own files and the
 * only one the frame's policy lets run (packages/core/src/overlay-server/look-page.ts). It takes OBS's own controls away,
 * builds the look from the data block in its page, and writes in the values the overlay page sends through a port.
 *
 * It keeps no script of the author's: a look is HTML and CSS only. Nothing here asks for anything but the look's own
 * pictures and fonts, and it knows nothing of the feed.
 */
import { LOOK_HELLO, type LookDocument, type LookFromFrame } from "@showsteward/protocol/widget-look-rules";
import { driveLook } from "./drive.js";

// Before anything else. OBS puts its controls (start and stop streaming, change scene) in every frame, closed ones too.
try {
  delete (window as { obsstudio?: unknown }).obsstudio;
} catch {
  // Covered over below.
}
try {
  Object.defineProperty(window, "obsstudio", { value: undefined, writable: false, configurable: false });
} catch {
  // It can't be taken away. Nothing of the author's runs here, which is what keeps it safe.
}

window.addEventListener("message", function hello(event) {
  const [port] = event.ports;
  if (event.source !== window.parent || event.data !== LOOK_HELLO || !port) return;
  window.removeEventListener("message", hello);
  const failed = () => port.postMessage({ kind: "failed", why: "error" } satisfies LookFromFrame);
  window.addEventListener("error", failed);
  window.addEventListener("unhandledrejection", failed);
  driveLook(port, JSON.parse(document.getElementById("look")?.textContent ?? "") as LookDocument, { doc: document, win: window });
});
