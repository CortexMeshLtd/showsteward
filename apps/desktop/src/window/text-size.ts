/**
 * S-19 Text size, a window at a time (decision 98). Chromium gives every page of one address the same zoom; here each
 * window has its own, so that "auto" can be larger in a Studio across a 4K monitor than in a dashboard on a small one.
 */
import { BrowserWindow, type WebContents } from "electron";
import { automaticTextPercent, type TextPercent } from "@showsteward/protocol";

const chosen = new WeakMap<WebContents, TextPercent>();

function apply(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  const contents = win.webContents;
  const percent = chosen.get(contents);
  if (percent === undefined) return;
  // The window's own width, which its zoom doesn't change.
  const factor = (percent === "auto" ? automaticTextPercent(win.getContentSize()[0] ?? 0) : percent) / 100;
  if (Math.abs(contents.getZoomFactor() - factor) > 0.001) contents.setZoomFactor(factor);
}

/** Draws this page's window at `percent` from now on; "auto" follows the window's width. */
export function setTextSize(contents: WebContents, percent: TextPercent): void {
  const win = BrowserWindow.fromWebContents(contents);
  if (!win) return;
  if (!chosen.has(contents)) {
    contents.setZoomMode("isolated");
    win.on("resize", () => apply(win));
  }
  chosen.set(contents, percent);
  apply(win);
}
