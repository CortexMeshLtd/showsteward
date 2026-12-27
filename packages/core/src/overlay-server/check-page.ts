/**
 * A tiny built-in page, mounted as "check": /check/. Add it to OBS as a browser source to
 * see that the server and feed work. It shows "connected", answers hello with ready
 * (overlay name "check") and shows the type of the last event. Not a real overlay.
 */
import { PROTOCOL_VERSION } from "@showsteward/protocol";
import { CONTENT_TYPES, virtualFile, type VirtualFile } from "./files.js";

export const CHECK_MOUNT = "check";

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>ShowSteward overlay check</title>
<style>
  body { margin: 0; font: 32px system-ui, sans-serif; color: #fff; background: transparent; }
  p { display: inline-block; margin: 16px; padding: 8px 16px; background: rgba(0, 0, 0, 0.6); border-radius: 8px; }
</style>
</head>
<body>
<p id="state">connecting</p>
<p id="last" hidden></p>
<script src="check.js"></script>
</body>
</html>
`;

const js = `"use strict";
(() => {
  const VERSION = ${PROTOCOL_VERSION};
  const state = document.getElementById("state");
  const last = document.getElementById("last");
  const feed = new URL(location.href);
  feed.protocol = feed.protocol === "https:" ? "wss:" : "ws:";
  feed.pathname = "/feed";
  feed.search = "";
  feed.hash = "";
  let wait = 1000;
  const show = (text) => { last.hidden = false; last.textContent = text; };
  function connect() {
    const ws = new WebSocket(feed.href);
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.kind === "hello") {
        ws.send(JSON.stringify({ kind: "ready", protocolVersion: VERSION, overlay: "check" }));
        state.textContent = "connected";
        wait = 1000;
      } else if (m.kind === "event") {
        show("last event: " + String(m.event && m.event.type));
      } else if (m.kind === "state") {
        show("state received");
      }
    };
    ws.onclose = () => {
      state.textContent = "disconnected, retrying";
      setTimeout(connect, wait);
      wait = Math.min(wait * 2, 15000);
    };
  }
  connect();
})();
`;

export function checkPageFiles(): ReadonlyMap<string, VirtualFile> {
  return new Map([
    ["index.html", virtualFile(CONTENT_TYPES[".html"] ?? "text/html", html)],
    ["check.js", virtualFile(CONTENT_TYPES[".js"] ?? "text/javascript", js)],
  ]);
}
