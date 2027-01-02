/** The setup wizard's progress over the real settings store, with the disk in memory. */
import { describe, expect, it } from "vitest";
import { setupArea } from "./index.js";

describe("setup", () => {
  it("reads a file from before it kept what was done before setup was started again (FIXC3-4)", () => {
    expect(setupArea.parse({ status: "later", steps: { family: "done" }, music: [] })).toMatchObject({ doneBefore: [], steps: { family: "done" } });
  });

  it("sends nobody back for a step added since (W-26), and asks it of those who had not got that far", () => {
    const steps = { twitch: "done", obs: "done", theme: "done", alerts: "done", commands: "done", music: "todo", donations: "todo", finish: "todo" } as const;
    const from = (kept: Record<string, string>) => setupArea.parse({ status: "open", steps: kept, music: [] }).steps;
    expect(from(steps).family).toBe("todo");
    expect(from({ ...steps, music: "skipped" })).toMatchObject({ family: "skipped", donations: "todo" });
    expect(from({ ...steps, music: "done", donations: "done", finish: "done" }).family).toBe("skipped");
    expect(from({ ...steps, music: "done", family: "todo" }).family).toBe("todo"); // it was there, and is still to do
    expect(from({}).family).toBe("todo");
  });
});
