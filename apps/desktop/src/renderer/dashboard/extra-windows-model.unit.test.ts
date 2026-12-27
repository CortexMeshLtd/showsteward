import { DEFAULT_DASHBOARD_LAYOUTS, isExtraWindowId, MAX_EXTRA_WINDOWS, type DashboardLayouts } from "@showsteward/protocol";
import { expect, it } from "vitest";
import { newWindow, newWindowName, withoutWindow, withWindow, withWindowName } from "./extra-windows-model.js";

const made = (count: number): DashboardLayouts => {
  let all = DEFAULT_DASHBOARD_LAYOUTS;
  for (let i = 0; i < count; i++) all = withWindow(all, newWindow(all.windows));
  return all;
};

it("a new window has an id of its own, an empty board and the next name nobody has", () => {
  const { windows } = made(3);
  expect(windows.map((w) => w.name)).toEqual(["Window 1", "Window 2", "Window 3"]);
  expect(windows.every((w) => isExtraWindowId(w.id) && w.layout.root === null)).toBe(true);
  expect(new Set(windows.map((w) => w.id)).size).toBe(3);
  // Window 1 has gone: 3 is taken.
  expect(newWindowName(windows.slice(1))).toBe("Window 4");
});

it("one deleted goes back where it was, once, and never past the most there may be", () => {
  const all = made(3);
  const second = all.windows[1]!;
  const without = withoutWindow(all, second.id);
  expect(without.windows).toHaveLength(2);
  expect(withWindow(without, second, 1)).toEqual(all);
  expect(withWindow(all, second, 1)).toBe(all);
  const full = made(MAX_EXTRA_WINDOWS);
  expect(withWindow(full, newWindow(full.windows))).toBe(full);
});

it("a name rubbed out leaves the one there was", () => {
  const all = made(1);
  const { id } = all.windows[0]!;
  const named = withWindowName(all, id, " Chat ");
  expect(named.windows[0]!.name).toBe("Chat");
  expect(withWindowName(named, id, "   ").windows[0]!.name).toBe("Chat");
});
