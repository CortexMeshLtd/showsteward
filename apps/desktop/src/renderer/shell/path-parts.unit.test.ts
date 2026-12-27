import { describe, expect, it } from "vitest";
import { pathParts } from "./path-parts.js";

// Real lengths (lesson 59): the plan's own folders, as Windows names them.
const TEMP = "C:\\Users\\sam\\AppData\\Local\\Temp\\showsteward-plan-qg4QT6\\files\\Music";
const LONG = `${TEMP}\\Stream music (my own tracks and CC BY, cleared for Twitch and YouTube)`;

describe("pathParts: a folder's own name, and the path it is in", () => {
  it("splits a long Windows path at its last folder, so four folders in one place are told apart by their names", () => {
    expect(pathParts(LONG)).toEqual({ name: "Stream music (my own tracks and CC BY, cleared for Twitch and YouTube)", parent: TEMP });
    const names = ["My albums (personal CDs, not for stream)", "Lo-fi starter pack", "Epidemic Sound downloads 2024 to 2026"].map((n) =>
      pathParts(`${TEMP}\\${n}`),
    );
    expect(names.map((p) => p.name)).toEqual(["My albums (personal CDs, not for stream)", "Lo-fi starter pack", "Epidemic Sound downloads 2024 to 2026"]);
    expect(new Set(names.map((p) => p.parent))).toEqual(new Set([TEMP]));
  });

  it("drops separators at the end, and keeps a drive's own", () => {
    expect(pathParts("D:\\Music\\Stream music\\")).toEqual({ name: "Stream music", parent: "D:\\Music" });
    expect(pathParts("D:\\Music\\\\")).toEqual({ name: "Music", parent: "D:\\" });
    expect(pathParts("D:\\Music")).toEqual({ name: "Music", parent: "D:\\" });
  });

  it("shows a drive on its own as itself, with nothing before it", () => {
    expect(pathParts("D:\\")).toEqual({ name: "D:\\", parent: "" });
    expect(pathParts("e:/")).toEqual({ name: "e:/", parent: "" });
    expect(pathParts("D:")).toEqual({ name: "D:", parent: "" });
  });

  it("keeps a network share's server and share together as the root", () => {
    expect(pathParts("\\\\attic\\music\\Stream music\\Lo-fi")).toEqual({ name: "Lo-fi", parent: "\\\\attic\\music\\Stream music" });
    expect(pathParts("\\\\attic\\music\\Stream music")).toEqual({ name: "Stream music", parent: "\\\\attic\\music" });
    expect(pathParts("\\\\attic\\music\\")).toEqual({ name: "music", parent: "\\\\attic" });
  });

  it("keeps forward slashes as written, on Windows and elsewhere", () => {
    expect(pathParts("C:/Users/sam/Music/Stream music")).toEqual({ name: "Stream music", parent: "C:/Users/sam/Music" });
    expect(pathParts("/home/sam/Music/Stream music/")).toEqual({ name: "Stream music", parent: "/home/sam/Music" });
    expect(pathParts("/Volumes/Music")).toEqual({ name: "Music", parent: "/Volumes" });
    expect(pathParts("/Music")).toEqual({ name: "Music", parent: "/" });
    expect(pathParts("/")).toEqual({ name: "/", parent: "" });
  });

  it("leaves a name with no folder around it alone", () => {
    expect(pathParts("Stream music")).toEqual({ name: "Stream music", parent: "" });
    expect(pathParts("")).toEqual({ name: "", parent: "" });
  });
});
