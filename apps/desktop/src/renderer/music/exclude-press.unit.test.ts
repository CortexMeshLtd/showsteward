import { describe, expect, it } from "vitest";
import { ExcludePress, SETTLED_MS } from "./exclude-press.js";

function setup(): { press: ExcludePress<string>; wait: (ms: number) => void } {
  let now = 1_000_000;
  return {
    press: new ExcludePress<string>(
      (t) => t,
      () => now,
    ),
    wait: (ms) => void (now += ms),
  };
}

describe("a press on Exclude", () => {
  it("is for the track that was shown when the mouse went down", () => {
    const { press, wait } = setup();
    expect(press.press()).toBeNull();
    press.show("a");
    press.hold();
    wait(100);
    press.show("b");
    expect(press.press()).toEqual({ track: "a" });
  });

  it("pressed twice excludes one, also when the next track is there before the second press", () => {
    const { press, wait } = setup();
    press.show("a");
    expect(press.press()).toEqual({ track: "a" });
    wait(50);
    expect(press.press()).toBeNull();
    press.show(null);
    press.show("b");
    wait(150);
    expect(press.press()).toBeNull();
    wait(SETTLED_MS);
    expect(press.press()).toEqual({ track: "b" });
  });

  it("just after a track began is for the one before, so it is for none", () => {
    const { press, wait } = setup();
    press.show("a");
    wait(5_000);
    press.show("b");
    wait(SETTLED_MS - 1);
    expect(press.press()).toEqual({ tooSoon: "b" });
    wait(1);
    // The same track said again is not a new one.
    press.show("b");
    expect(press.press()).toEqual({ track: "b" });
  });

  it("counts again at once when the last one did not work", () => {
    const { press } = setup();
    press.show("a");
    press.press();
    press.failed();
    expect(press.press()).toEqual({ track: "a" });
  });
});
