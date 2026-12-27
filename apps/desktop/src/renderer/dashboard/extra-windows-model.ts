/** The list of the streamer's extra windows (D-60, D-61), as the dashboard and an extra window change it. */
import { extraWindowName, MAX_EXTRA_WINDOWS, type DashboardLayout, type DashboardLayouts, type ExtraWindow } from "@showsteward/protocol";

/** "Window 3" for the third, or the next number that isn't taken. */
export function newWindowName(windows: readonly ExtraWindow[]): string {
  let n = windows.length + 1;
  while (windows.some((w) => w.name === `Window ${n}`)) n++;
  return `Window ${n}`;
}

export const newWindow = (windows: readonly ExtraWindow[]): ExtraWindow => ({
  id: crypto.randomUUID().replaceAll("-", "").slice(0, 16),
  name: newWindowName(windows),
  layout: { root: null },
});

export const roomForMore = (windows: readonly ExtraWindow[]): boolean => windows.length < MAX_EXTRA_WINDOWS;

/** Adds a window, or puts one back where it was in the list; one that is there stays as it is. */
export function withWindow(layouts: DashboardLayouts, window: ExtraWindow, at = layouts.windows.length): DashboardLayouts {
  if (layouts.windows.some((w) => w.id === window.id) || !roomForMore(layouts.windows)) return layouts;
  const windows = [...layouts.windows];
  windows.splice(at, 0, window);
  return { ...layouts, windows };
}

export const withoutWindow = (layouts: DashboardLayouts, id: string): DashboardLayouts => ({
  ...layouts,
  windows: layouts.windows.filter((w) => w.id !== id),
});

const changed = (layouts: DashboardLayouts, id: string, change: (window: ExtraWindow) => ExtraWindow): DashboardLayouts => ({
  ...layouts,
  windows: layouts.windows.map((w) => (w.id === id ? change(w) : w)),
});

export const withWindowLayout = (layouts: DashboardLayouts, id: string, next: (now: DashboardLayout) => DashboardLayout): DashboardLayouts =>
  changed(layouts, id, (w) => ({ ...w, layout: next(w.layout) }));

/** What is typed in the Name box. While nothing is left in it the window keeps the name it had. */
export const withWindowName = (layouts: DashboardLayouts, id: string, typed: string): DashboardLayouts =>
  changed(layouts, id, (w) => ({ ...w, name: extraWindowName(typed) || w.name }));
