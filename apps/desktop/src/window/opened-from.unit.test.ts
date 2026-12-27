import path from "node:path";
import { describe, expect, it } from "vitest";
import { packageArg } from "./open-file.js";
import { openedFromOf, wholeArgs, wholeVariables } from "./opened-from.js";
import { restartArgs } from "./second-copy.js";

const HERE = path.resolve("/people/sam/Downloads");
const EXE = path.resolve("/apps/ShowSteward/ShowSteward.exe");

describe("the folder ShowSteward was opened from (H11)", () => {
  it("makes a shared animation named relative to it a whole path, so it opens after the app has left the folder", () => {
    const file = path.join(HERE, "Raid.showsteward-anim");
    expect(packageArg(wholeArgs([EXE, "Raid.showsteward-anim"], HERE))).toBe(file);
    expect(packageArg(wholeArgs([EXE, path.join("..", "Downloads", "Raid.SHOWSTEWARD-ANIM")], HERE))).toBe(path.join(HERE, "Raid.SHOWSTEWARD-ANIM"));
    // Started again ("Restart ShowSteward"), the file still goes with it.
    expect(restartArgs(wholeArgs([EXE, "Raid.showsteward-anim", "--studio"], HERE))).toEqual([file, "--studio"]);
  });

  it("leaves everything else on a command line as it is", () => {
    const whole = path.resolve("/elsewhere/Raid.showsteward-anim");
    const argv = [EXE, whole, ".", "--studio", "-x.showsteward-anim", "notes.txt", "https://example.com/a.showsteward-anim", "a\0.showsteward-anim"];
    expect(wholeArgs(argv, HERE)).toEqual(argv);
    expect(wholeArgs(["odd.showsteward-anim"], HERE)).toEqual(["odd.showsteward-anim"]);
    expect(wholeArgs([EXE, "Raid.showsteward-anim"], "")).toEqual([EXE, "Raid.showsteward-anim"]);
  });

  it("makes the folders in the environment whole, and only those that are set", () => {
    const elsewhere = path.resolve("/elsewhere/pages");
    expect(wholeVariables({ SHOWSTEWARD_DATA_DIR: "data", SHOWSTEWARD_OVERLAY_PAGE_DIR: elsewhere, SHOWSTEWARD_TTS_MODELS: "", PATH: "bin" }, HERE)).toEqual({
      SHOWSTEWARD_DATA_DIR: path.join(HERE, "data"),
      SHOWSTEWARD_OVERLAY_PAGE_DIR: elsewhere,
    });
  });

  it("takes the folder a second copy says it was opened from, else the one Electron gives", () => {
    const program = path.dirname(EXE);
    expect(openedFromOf({ openedFrom: HERE }, program)).toBe(HERE);
    for (const said of [undefined, null, "x", {}, { openedFrom: 3 }, { openedFrom: "Downloads" }]) expect(openedFromOf(said, program)).toBe(program);
  });
});
