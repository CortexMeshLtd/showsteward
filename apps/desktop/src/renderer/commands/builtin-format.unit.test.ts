import { describe, expect, it } from "vitest";
import { readWait } from "./builtin-format.js";

describe("S-12 Built in and S-29: routes and words", () => {
  it("reads a wait in seconds or minutes, or says what to type", () => {
    expect(readWait("2", 60)).toEqual({ seconds: 120 });
    expect(readWait(" 10 ", 1)).toEqual({ seconds: 10 });
    expect(readWait("ten", 60)).toEqual({ error: "Type a whole number of minutes." });
  });
});
