import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AFTER_PRESS_MS, LONGEST_PRESS_MS, watchPresses } from "./press.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function page() {
  const target = new EventTarget();
  const listen = vi.spyOn(target, "addEventListener");
  const ended = vi.fn();
  const pressing = watchPresses(target, ended);
  const send = (type: string, props: object = {}): void => void target.dispatchEvent(Object.assign(new Event(type), props));
  return { pressing, ended, send, listen };
}

it("lasts from the finger going down to the click, and ends before the click is handed on (REL-01)", () => {
  const { pressing, ended, send, listen } = page();
  send("pointerdown", { pointerId: 1 });
  expect(pressing.active).toBe(true);
  vi.advanceTimersByTime(900);
  send("pointerup", { pointerId: 1 });
  expect(pressing.active).toBe(true);
  send("click");
  expect(pressing.active).toBe(false);
  vi.advanceTimersByTime(LONGEST_PRESS_MS);
  expect(ended).toHaveBeenCalledTimes(1);
  // In the capture phase: a browser tells the page of the click before the button that was pressed.
  expect(listen).toHaveBeenCalledWith("click", expect.any(Function), expect.objectContaining({ capture: true }));
});

it("ends by itself with no click: let go elsewhere, taken over by a scroll, the window left, or never let go", () => {
  const { pressing, send } = page();
  send("pointerdown", { pointerId: 1 });
  send("pointerup", { pointerId: 1 });
  vi.advanceTimersByTime(AFTER_PRESS_MS);
  expect(pressing.active).toBe(false);
  for (const how of ["pointercancel", "blur"]) {
    send("pointerdown", { pointerId: 2 });
    send(how, { pointerId: 2 });
    expect(pressing.active, how).toBe(false);
  }
  send("pointerdown", { pointerId: 3 });
  vi.advanceTimersByTime(LONGEST_PRESS_MS);
  expect(pressing.active).toBe(false);
});

it("lasts until the last finger is up", () => {
  const { pressing, send } = page();
  send("pointerdown", { pointerId: 1 });
  send("pointerdown", { pointerId: 2 });
  send("pointerup", { pointerId: 1 });
  vi.advanceTimersByTime(AFTER_PRESS_MS);
  expect(pressing.active).toBe(true);
  send("pointerup", { pointerId: 2 });
  vi.advanceTimersByTime(AFTER_PRESS_MS);
  expect(pressing.active).toBe(false);
});
