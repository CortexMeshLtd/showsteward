import { describe, expect, it } from "vitest";
import type { AnimationEntry, OwnTheme } from "@showsteward/protocol";
import {
  deletedText,
  deleteLead,
  deleteLines,
  filtered,
  folderPictures,
  foldersOf,
  inFolder,
  keptForProfiles,
  NO_FILTER,
  tileWords,
  nameOfUse,
} from "./animations-format.js";

export const entry = (over: Partial<AnimationEntry> = {}): AnimationEntry => ({
  id: "hype-burst",
  name: "Hype burst",
  group: "celebrations",
  set: null,
  forAlert: null,
  durationMs: 4000,
  footprint: "full-screen",
  variables: ["user"],
  sound: null,
  builtIn: true,
  folder: "base",
  kind: "html",
  usedBy: [],
  basedOn: null,
  madeBy: null,
  createdAt: null,
  updatedAt: null,
  ...over,
});
const quilt = { id: "own-quilt", name: "Sunday quilt", look: "neon", alertSet: "cosy", created: 2 } as OwnTheme;
const older = { id: "own-older", name: "Older", look: "neon", alertSet: "neon", created: 1 } as OwnTheme;
const all = [
  entry({ id: "wave", name: "Wave", group: "command-reactions" }),
  entry(),
  entry({ id: "cosy-follow", name: "Cosy · Follow", folder: "cosy", forAlert: "follow", set: "cosy" }),
  entry({ id: "party", name: "Party", group: "mine", builtIn: false, kind: "video" }),
  entry({ id: "my-raid", name: "My raid", group: "mine", builtIn: false, folder: "own-quilt" }),
];

describe("the animation folders", () => {
  it("has Base first, then the one on stream, the streamer's own and the rest", () => {
    const folders = foldersOf(all, [older, quilt], "cosy");
    expect(folders.slice(0, 4).map((f) => f.id)).toEqual(["base", "cosy", "own-quilt", "own-older"]);
    expect(folders.filter((f) => f.id === "cosy")).toHaveLength(1);
    expect(folders.filter((f) => f.live).map((f) => f.id)).toEqual(["cosy"]);
  });

  it("has a theme of the streamer's own with the animations of its alerts, whatever it looks like, and what is kept with it", () => {
    expect(inFolder("own-quilt", all, [quilt]).map((e) => e.id)).toEqual(["cosy-follow", "my-raid"]);
    expect(inFolder("cosy", all, [quilt]).map((e) => e.id)).toEqual(["cosy-follow"]);
    expect(folderPictures({ id: "base", animations: inFolder("base", all, []) }).map((e) => e.id)).toEqual(["hype-burst", "wave", "party"]);
  });

  it("narrows a folder by its words, its kind and to the videos", () => {
    const base = inFolder("base", all, []);
    const ids = (change: object) => filtered(base, { ...NO_FILTER, ...change }).map((e) => e.id);
    expect(ids({ search: " WA" })).toEqual(["wave"]);
    expect(ids({ group: "mine" })).toEqual(["party"]);
    expect(ids({ videos: true })).toEqual(["party"]);
  });
});

describe("one animation", () => {
  const used = entry({
    sound: "Fanfare",
    usedBy: [
      { kind: "alert", name: "Raid" },
      { kind: "command", name: "hype" },
    ],
  });
  it("says what uses it", () => {
    expect(tileWords(used)).toBe("Hype burst, 4.0 s, with sound. Used by Raid alert, !hype");
    expect(tileWords(entry({ kind: "video" }))).toContain(", video, ");
    expect(nameOfUse({ kind: "profile", name: "Friday" })).toBe("Friday (profile not in use)");
  });

  it("says before it is deleted what will play instead, and after it what does", () => {
    expect(deleteLead(entry())).toBe("Nothing uses it.");
    expect(deleteLead(used)).toBe("It is used in 2 places. When it goes:");
    expect(deleteLines(used)[0]).toEqual({ icon: "bell", title: "Raid alert", text: "Plays its theme's own animation again" });
    expect(deletedText({ changed: [{ kind: "alert", name: "Raid", theme: "Sunday quilt", now: "Cosy · Raid" }] })).toBe(
      "Raid alert now plays Cosy · Raid in Sunday quilt.",
    );
    expect(deletedText({ changed: [] })).toBeUndefined();
  });

  it("can't be deleted while a profile that isn't in use plays it", () => {
    expect(keptForProfiles(used)).toBeNull();
    expect(keptForProfiles(entry({ usedBy: [{ kind: "profile", name: "Friday" }] }))).toContain("Friday");
  });
});
