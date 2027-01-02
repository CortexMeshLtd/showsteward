import { DEFAULT_DASHBOARD_LAYOUTS, MAX_EXTRA_WINDOWS, type DashboardLayouts } from "@showsteward/protocol";
import { expect, it } from "vitest";
import { newWindow, newWindowName, withWindow } from "./extra-windows-model.js";

const made = (count: number): DashboardLayouts => {
  let all = DEFAULT_DASHBOARD_LAYOUTS;
  for (let i = 0; i < count; i++) all = withWindow(all, newWindow(all.windows));
  return all;
};

it("a new window has an id of its own and the next name nobody has", () => {
  const { windows } = made(3);
  expect(new Set(windows.map((w) => w.id)).size).toBe(3);
  // Window 1 has gone: 3 is taken.
  expect(newWindowName(windows.slice(1))).toBe("Window 4");
});

it("one deleted goes back once, and never past the most there may be", () => {
  const all = made(3);
  const second = all.windows[1]!;
  expect(withWindow(all, second, 1)).toBe(all);
  const full = made(MAX_EXTRA_WINDOWS);
  expect(withWindow(full, newWindow(full.windows))).toBe(full);
});
