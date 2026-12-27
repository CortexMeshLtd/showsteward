/**
 * Development and tests only (SHOWSTEWARD_TEST_CONTROL=<socket>, never in a packaged build; see
 * main.ts): lets an end-to-end test drive the app's hidden windows, so it checks the real windows
 * (scheme, CSP, bridge) and not a copy in a browser. This process connects to the local socket or
 * named pipe the test listens on; lines of JSON go both ways.
 *
 * In: one command per line.
 *   { "id": 1, "op": "eval", "window": "studio", "js": "..." }   run script in the page (as a user gesture); answers its value
 *   { "id": 2, "op": "capture", "window": "studio" }            a PNG of the page, base64, drawn without showing the window
 *   { "id": 3, "op": "close" }                                   close the dashboard and the Studio, as the X button does
 *   { "id": 4, "op": "pick", "paths": ["C:\\…\\a.png"] }         the next file dialog answers these files and is never opened
 * "window" is "dashboard", "studio" or an extra window's "extra:<id>".
 * Out: one line per answer, {"id":1,"ok":true,"value":...}; for every console message a page logs,
 * {"event":"console","window":"studio","level":"error","message":"...","source":"..."}; and
 * {"event":"ready"} once connected.
 */
import { connect } from "node:net";
import { createInterface } from "node:readline";
import type { BrowserWindow, WebContents } from "electron";
import type { AppWindowId } from "./window/main-window.js";
import { pageOf } from "./window/page-of.js";

interface Command {
  id: number;
  op: "eval" | "capture" | "close" | "pick";
  window?: AppWindowId;
  js?: string;
  paths?: string[];
}

const KINDS = ["dashboard", "studio"] as const;

export interface TestControl {
  /** The files a test chose for the next file dialog (op "pick"), which then never opens; undefined when none were. */
  takePickedFiles(): string[] | undefined;
}

/** Connects to the test's socket and answers its commands. `windowOf` gives the open window of a kind. */
export function startTestControl(socketPath: string, windowOf: (kind: AppWindowId) => BrowserWindow | undefined): TestControl {
  let picked: string[] | undefined;
  const socket = connect(socketPath);
  socket.unref(); // never what keeps this process alive
  const say = (message: unknown): void => {
    if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
  };

  const watched = new WeakSet<WebContents>();
  /** Reports a window's console messages from now on (each window once). */
  const watch = (kind: AppWindowId, contents: WebContents): void => {
    if (watched.has(contents)) return;
    watched.add(contents);
    contents.on("console-message", (event) => {
      say({ event: "console", window: kind, level: event.level, message: event.message, source: `${event.sourceId}:${event.lineNumber}` });
    });
  };
  // Watch the windows as soon as they exist, so messages logged while a page loads are seen too.
  const poll = setInterval(() => {
    for (const kind of KINDS) {
      // A closing window's page can be gone before the window is (window/page-of.ts).
      const page = pageOf(windowOf(kind));
      if (page) watch(kind, page);
    }
  }, 5);
  poll.unref();

  const contentsOf = (kind: AppWindowId = "studio"): WebContents => {
    const page = pageOf(windowOf(kind));
    if (!page) throw new Error(`no ${kind} window is open`);
    watch(kind, page);
    return page;
  };

  const run = async (command: Command): Promise<unknown> => {
    switch (command.op) {
      case "eval":
        return contentsOf(command.window).executeJavaScript(command.js ?? "undefined", true);
      case "capture": {
        const contents = contentsOf(command.window);
        // A hidden window draws no new frames by itself, so a capture can return an old one: the page is
        // counted as visible while it is captured (stayHidden false; the window itself stays hidden),
        // and it draws twice first.
        await contents.executeJavaScript("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))))");
        const image = await contents.capturePage(undefined, { stayHidden: false });
        return image.toPNG().toString("base64");
      }
      case "close":
        for (const kind of KINDS) {
          const win = windowOf(kind);
          if (win && !win.isDestroyed()) win.close();
        }
        return null;
      case "pick":
        picked = [...(command.paths ?? [])];
        return null;
      default:
        throw new Error(`unknown op ${String((command as { op: unknown }).op)}`);
    }
  };

  socket.on("connect", () => say({ event: "ready" }));
  socket.on("error", () => clearInterval(poll));
  socket.on("close", () => clearInterval(poll));
  createInterface({ input: socket }).on("line", (line) => {
    let command: Command;
    try {
      command = JSON.parse(line) as Command;
    } catch {
      return;
    }
    run(command).then(
      (value) => say({ id: command.id, ok: true, value }),
      (err: unknown) => say({ id: command.id, ok: false, error: err instanceof Error ? err.message : String(err) }),
    );
  });

  return {
    takePickedFiles: () => {
      const files = picked;
      picked = undefined;
      return files;
    },
  };
}
