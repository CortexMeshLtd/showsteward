import { describe, expect, it } from "vitest";
import { createDialogStack, focusReturn, meantForQuestion, type FocusTarget } from "./dialog.js";

function target(name: string, log: string[], state: { isConnected?: boolean; disabled?: boolean } = {}): FocusTarget {
  return { isConnected: state.isConnected ?? true, disabled: state.disabled, focus: () => log.push(name) };
}

describe("the dialogs open in the window", () => {
  it("names the one on top, and the one under it as soon as that is told to close", () => {
    const stack = createDialogStack<{ open: boolean }>();
    const seen: (object | null)[] = [];
    stack.watch(() => seen.push(stack.top()));
    const first = { open: true };
    const second = { open: true };
    stack.opened(first);
    stack.opened(second);
    expect(stack.top()).toBe(second);
    second.open = false; // close() was called; its close event comes later
    expect(stack.top()).toBe(first);
    stack.closed(second);
    stack.closed(second); // and again as it leaves the page
    stack.closed(first);
    expect(stack.top()).toBeNull();
    expect(seen).toEqual([first, second, first, null]);
  });
});

describe("presses on a question", () => {
  const click = { type: "click", detail: 1 };
  const key = (name: string, more = {}) => ({ type: "keydown", key: name, ...more });
  it("takes none in its first moment: not a click, Enter, Space or Escape", () => {
    for (const press of [click, { type: "click", detail: 0 }, key("Enter"), key(" "), key("Escape")]) {
      expect(meantForQuestion(press, true)).toBe(false);
      expect(meantForQuestion(press, false)).toBe(true);
    }
  });
  it("never takes the second click of a slow double click, or a key held down", () => {
    expect(meantForQuestion({ type: "click", detail: 2 }, false)).toBe(false);
    expect(meantForQuestion(key("Enter", { repeat: true }), false)).toBe(false);
  });
  it("leaves the other keys, and typing in a box, alone", () => {
    expect(meantForQuestion(key("Tab"), true)).toBe(true);
    expect(meantForQuestion(key("a", { repeat: true }), true)).toBe(true);
    expect(meantForQuestion(key(" ", { typing: true }), true)).toBe(true);
  });
});

describe("dialog focus return", () => {
  it("puts focus back on the element that opened the dialog", () => {
    const log: string[] = [];
    focusReturn(target("opener", log), () => target("fallback", log))();
    expect(log).toEqual(["opener"]);
  });

  it("uses the fallback when the opener has left the page or been disabled", () => {
    const log: string[] = [];
    focusReturn(target("gone", log, { isConnected: false }), () => target("fallback", log))();
    focusReturn(target("off", log, { disabled: true }), () => target("fallback", log))();
    expect(log).toEqual(["fallback", "fallback"]);
  });

  it("leaves the focus where the person has already gone on to", () => {
    const log: string[] = [];
    let goneOn = true;
    const back = focusReturn(
      target("opener", log),
      () => target("fallback", log),
      () => goneOn,
    );
    back();
    expect(log).toEqual([]);
    goneOn = false;
    back();
    expect(log).toEqual(["opener"]);
  });

  it("does nothing when neither is usable", () => {
    const log: string[] = [];
    focusReturn(null)();
    focusReturn(target("gone", log, { isConnected: false }), () => null)();
    expect(log).toEqual([]);
  });
});
