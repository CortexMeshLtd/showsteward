import { describe, expect, it } from "vitest";
import { TOAST_GAP, toastBottom, type Box } from "./toast-place.js";

const view = { width: 1280, height: 800 };
const stack = { width: 300, height: 60 };
/** A bar across the page's whole width along the bottom, this tall. */
const footer = (height: number, left = 240): Box => ({ top: view.height - height, bottom: view.height, left, right: view.width });

describe("where toasts sit", () => {
  it("sits in the corner with nothing under it, and just above a bar of buttons along the bottom", () => {
    expect(toastBottom([], stack, view)).toBe(TOAST_GAP);
    // S-A11's footer with Save changes and Hide it: the stack goes above it, the same gap up.
    expect(toastBottom([footer(64)], stack, view)).toBe(64 + TOAST_GAP);
    // The highest of two bars wins; an empty stack is treated as one toast.
    expect(toastBottom([footer(64), footer(90)], { width: 0, height: 0 }, view)).toBe(90 + TOAST_GAP);
    // A tall window (1080 x 1920) the same.
    expect(toastBottom([{ top: 1850, bottom: 1920, left: 0, right: 1080 }], stack, { width: 1080, height: 1920 })).toBe(70 + TOAST_GAP);
  });

  it("ignores bars that are not in its corner: scrolled away, higher up, left of it, or hidden", () => {
    // Scrolled below the window.
    expect(toastBottom([{ top: 900, bottom: 960, left: 0, right: 1280 }], stack, view)).toBe(TOAST_GAP);
    // Higher up the page than the stack reaches.
    expect(toastBottom([{ top: 500, bottom: 560, left: 0, right: 1280 }], stack, view)).toBe(TOAST_GAP);
    // Along the bottom but ending left of the stack.
    expect(toastBottom([{ top: 740, bottom: 800, left: 0, right: 600 }], stack, view)).toBe(TOAST_GAP);
    // Not drawn (display: none gives an empty box).
    expect(toastBottom([{ top: 0, bottom: 0, left: 0, right: 0 }], stack, view)).toBe(TOAST_GAP);
    // A bar that stops a little short of the bottom edge still counts: it is in the corner.
    expect(toastBottom([{ top: 720, bottom: 790, left: 0, right: 1280 }], stack, view)).toBe(80 + TOAST_GAP);
  });
});
