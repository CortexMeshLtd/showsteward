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
  it("while the track before is still heard is for that one, so it is for none", () => {
    const { press, wait } = setup();
    press.show("a");
    wait(5_000);
    press.show("b", 1_000_000 + 5_000 + 1_500);
    wait(1_500 + SETTLED_MS - 1);
    expect(press.press()).toEqual({ tooSoon: "b" });
    wait(1);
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
