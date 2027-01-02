import { describe, expect, it } from "vitest";
import { windowChannel } from "./window-top.js";

describe("MV-18: the top of a mod view window", () => {
  it("takes the channel from the window's address, and nothing that isn't one", () => {
    expect(windowChannel("#comedymonkey")).toBe("comedymonkey");
    expect(windowChannel("#Comedy%20Monkey")).toBeNull();
    expect(windowChannel("")).toBeNull();
    expect(windowChannel("#../studio")).toBeNull();
  });
});
