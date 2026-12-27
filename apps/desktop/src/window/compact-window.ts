/**
 * D-03: turns the dashboard window into the compact strip and back. The strip stays on top of
 * other windows, cannot be maximised or made full screen, may be made smaller than the dashboard
 * can, and has the mock-up's lower title bar (the system's controls follow it). Where it goes is
 * window/compact.ts's job; this only changes the window.
 */
import type { BrowserWindow } from "electron";
import { COMPACT_MIN_SIZE } from "./compact.js";
import { COMPACT_TITLE_BAR_HEIGHT, frameFor, TITLE_BAR, WINDOW_BACKGROUND, type WindowTheme } from "./frame.js";
import { minimumSize } from "./main-window.js";

/**
 * The system's window controls for a bar of this height in this theme (UX-101: they sit on the page's
 * own bar, so a light theme has light controls).
 */
export function applyControls(win: BrowserWindow, barHeight: number, theme: WindowTheme, platform: NodeJS.Platform = process.platform): void {
  const controls = frameFor(platform, barHeight, theme);
  try {
    if (controls.kind === "overlay") win.setTitleBarOverlay(controls.overlay);
    else win.setWindowButtonPosition(controls.position);
  } catch {
    // A platform without a controls overlay keeps its controls as they are; the window still works.
  }
}

/** UX-101: a theme change reaches the system's controls and what the window shows while its page draws. */
export function applyWindowTheme(win: BrowserWindow, compact: boolean, theme: WindowTheme, platform: NodeJS.Platform = process.platform): void {
  if (win.isDestroyed()) return;
  win.setBackgroundColor(WINDOW_BACKGROUND[theme]);
  applyControls(win, compact ? COMPACT_TITLE_BAR_HEIGHT : TITLE_BAR.height, theme, platform);
}

export function applyCompactLook(win: BrowserWindow, on: boolean, theme: WindowTheme = "dark", platform: NodeJS.Platform = process.platform): void {
  if (on) {
    if (win.isFullScreen()) win.setFullScreen(false);
    if (win.isMaximized()) win.unmaximize();
    // "floating": above ordinary windows (a game in a window, OBS, the browser), as a strip for one monitor needs.
    win.setAlwaysOnTop(true, "floating");
  } else {
    win.setAlwaysOnTop(false);
  }
  win.setMaximizable(!on);
  win.setFullScreenable(!on);
  const min = on ? COMPACT_MIN_SIZE : minimumSize("dashboard");
  win.setMinimumSize(min.width, min.height);
  applyControls(win, on ? COMPACT_TITLE_BAR_HEIGHT : TITLE_BAR.height, theme, platform);
}
