/**
 * The window frame (design brief: "Custom title bar that matches the app, with normal snapping and
 * controls"). Pure, so it is tested alone.
 *
 * The page draws the title bar (wordmark and what the window shows) and the operating system keeps
 * drawing its own window controls on top of it, in the app's colours:
 *
 * - Windows and Linux: the title bar is hidden and the minimise, maximise and close buttons are
 *   drawn by the system over the page's bar (Electron's `titleBarOverlay`). Snap layouts on the
 *   maximise button, Aero snap when dragging, double-click to maximise and resizing at the edges
 *   all stay the system's own.
 * - macOS: the title bar is hidden and the traffic lights stay, placed in the middle of the
 *   page's bar.
 *
 * The page makes its bar a drag region and keeps its words clear of the controls with the window
 * controls overlay's CSS values (env(titlebar-area-*), packages/ui frame.css).
 */
import type { BrowserWindowConstructorOptions } from "electron";

/** The title bar's height and colours: --titlebar-h, --bg-0 and --text-2 in the design system's dark theme. */
export const TITLE_BAR = { height: 38, color: "#0f0d12", symbolColor: "#b4adbf" } as const;

/** The two looks a window can have (S-19 Appearance; Match Windows is worked out by windowTheme). */
export type WindowTheme = "dark" | "light";

/**
 * UX-101: the system's window controls sit on the page's own bar, so they take its colours in each
 * theme: --bg-0 and --text-2 (packages/ui tokens.css; window.unit.test.ts checks they still match).
 */
export const TITLE_BAR_COLOURS: Readonly<Record<WindowTheme, { color: string; symbolColor: string }>> = {
  dark: { color: TITLE_BAR.color, symbolColor: TITLE_BAR.symbolColor },
  light: { color: "#e9e5ee", symbolColor: "#564e63" },
};

/**
 * What a window shows before its page has drawn: close to the page's own background (--bg-1), so a
 * light window does not flash dark as it opens.
 */
export const WINDOW_BACKGROUND: Readonly<Record<WindowTheme, string>> = { dark: "#15121c", light: "#f5f3f8" };

/** A window's theme for the appearance setting's theme ("system" or anything else: Match Windows); `systemDark`: the system is in its dark mode now. */
export function windowTheme(theme: unknown, systemDark: boolean): WindowTheme {
  if (theme === "light" || theme === "dark") return theme;
  return systemDark ? "dark" : "light";
}

/** D-03: the compact strip's lower title bar (the mock-up's 30 px). */
export const COMPACT_TITLE_BAR_HEIGHT = 30;

/** macOS: the traffic lights are about 14 px tall, so this centres them in a bar of this height; x lines them up with the wordmark's padding. */
const trafficLights = (barHeight: number): { x: number; y: number } => ({ x: 14, y: Math.round((barHeight - 14) / 2) });
const TRAFFIC_LIGHTS = trafficLights(TITLE_BAR.height);

/**
 * The bar's bottom line (frame.css border-bottom, 1 px) is its last pixel row. The system draws
 * its controls over everything in the overlay, so the overlay stops one row short and the line
 * runs the full width, under the controls as well.
 */
export const overlayHeight = (barHeight: number): number => barHeight - 1;

export type FrameOptions = Pick<BrowserWindowConstructorOptions, "titleBarStyle" | "titleBarOverlay" | "trafficLightPosition">;

export function frameOptions(platform: NodeJS.Platform, theme: WindowTheme = "dark"): FrameOptions {
  if (platform === "darwin") {
    return { titleBarStyle: "hidden", trafficLightPosition: TRAFFIC_LIGHTS, titleBarOverlay: true };
  }
  return { titleBarStyle: "hidden", titleBarOverlay: { ...TITLE_BAR_COLOURS[theme], height: overlayHeight(TITLE_BAR.height) } };
}

/** What `frameFor` gives: the overlay to set on Windows and Linux, or where macOS puts its traffic lights. */
export type FrameControls =
  { kind: "overlay"; overlay: { color: string; symbolColor: string; height: number } } | { kind: "traffic-lights"; position: { x: number; y: number } };

/**
 * The system's window controls for a title bar of another height (D-03's compact strip, and back
 * to the usual bar), or in the other theme (UX-101): on Windows and Linux the overlay drawn over the
 * bar in the bar's colours, on macOS where the traffic lights sit.
 */
export function frameFor(platform: NodeJS.Platform, barHeight: number, theme: WindowTheme = "dark"): FrameControls {
  if (platform === "darwin") return { kind: "traffic-lights", position: trafficLights(barHeight) };
  return { kind: "overlay", overlay: { ...TITLE_BAR_COLOURS[theme], height: overlayHeight(barHeight) } };
}
