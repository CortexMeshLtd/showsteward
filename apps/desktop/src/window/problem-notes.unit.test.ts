import { describe, expect, it } from "vitest";
import { createProblemNotes, type Note } from "./problem-notes.js";

function setup() {
  const gone: string[] = [];
  const note = (name: string): Note => ({ close: () => gone.push(name) });
  return { notes: createProblemNotes(), gone, note };
}

describe("messages about a problem (decision 108)", () => {
  it("go when their warning does, and no others", () => {
    const { notes, gone, note } = setup();
    notes.noticed({ kind: "warning", about: "Mic muted" }, note("muted"));
    notes.noticed({ kind: "warning", about: "Frames dropped" }, note("frames"));
    notes.noticed({ kind: "info" }, note("a raid"));
    notes.warningsOn(new Set(["Mic muted", "Frames dropped"]));
    expect(gone).toEqual([]);
    notes.warningsOn(new Set(["Frames dropped"]));
    expect(gone).toEqual(["muted"]);
    notes.warningsOn(new Set());
    notes.warningsOn(new Set());
    expect(gone).toEqual(["muted", "frames"]);
  });

  it("go when the connection is back, whether or not that is told to Windows too", () => {
    const { notes, gone, note } = setup();
    notes.noticed({ kind: "problem", connection: "obs" }, note("OBS lost"));
    notes.noticed({ kind: "problem", connection: "twitch" }, note("Twitch lost"));
    notes.warningsOn(new Set());
    expect(gone).toEqual([]);
    notes.noticed({ kind: "done", connection: "obs" }, null);
    expect(gone).toEqual(["OBS lost"]);
    notes.noticed({ kind: "done", connection: "twitch" }, note("Twitch back"));
    notes.noticed({ kind: "problem", connection: "twitch" }, null);
    expect(gone).toEqual(["OBS lost", "Twitch lost"]);
  });
});
