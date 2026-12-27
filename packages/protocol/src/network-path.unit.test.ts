import { describe, expect, it } from "vitest";
import { onAnotherComputer, sameFolderPath } from "./network-path.js";

describe("paths on another computer", () => {
  it.each([
    "\\\\nas\\music",
    "//nas/music",
    "\\/nas\\music",
    "\\\\?\\UNC\\nas\\music",
    "\\??\\UNC\\nas\\music",
    "\\\\.\\GLOBALROOT\\Device\\Mup\\nas\\music",
    "\\\\81.2.69.160\\share",
    "/net/nas/music",
    "/Network/Servers/nas",
  ])("%s is", (path) => {
    expect(onAnotherComputer(path)).toBe(true);
  });

  it.each(["C:\\Music", "Z:\\Music", "\\\\?\\C:\\Music", "/Users/a/Music", "/Volumes/USB", "/network/x", "music"])("%s is not", (path) => {
    expect(onAnotherComputer(path)).toBe(false);
  });

  it("knows one folder written two ways", () => {
    expect(sameFolderPath("\\\\NAS\\Music", "//nas/music/")).toBe(true);
    expect(sameFolderPath("\\\\nas\\music", "\\\\nas\\music 2")).toBe(false);
  });
});
