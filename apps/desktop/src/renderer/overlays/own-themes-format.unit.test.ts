import { builtInThemeParts, OVERLAY_THEMES, type LookContent, type OwnTheme } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { studioTitle } from "../studio/studio-routes.js";
import {
  changedHtml,
  changedParts,
  copyPart,
  deleteInUseBody,
  draftOf,
  fileNameParts,
  dropGoneFiles,
  fromWords,
  isDirty,
  leaveBody,
  nameProblem,
  ownThemeLine,
  parseHex,
  partBack,
  removeFontToast,
  removePictureBody,
  setPart,
  startName,
  swapHtml,
  switchChoices,
  themeFileRefusal,
  withHtml,
  withoutPicture,
} from "./own-themes-format.js";

const picture = { asset: "p1.png", name: "grass-paper.png", format: "png" as const, bytes: 1_200_000, width: 1920, height: 1080, added: 1 };
const font = { asset: "f1.ttf", name: "BlockyCraft.ttf", family: "BlockyCraft", format: "ttf" as const, bytes: 65_536, added: 1 };
const creeper: OwnTheme = {
  id: "own-creeper",
  name: "Creeper Cosy",
  madeFrom: "Cosy",
  look: "cosy",
  alertSet: "cosy",
  parts: builtInThemeParts("cosy"),
  origin: builtInThemeParts("cosy"),
  picture,
  font,
  created: 2,
  updated: 2,
};

describe("themes of your own in the window", () => {
  it("words S-O01's cards, S-O08's names and S-O11's choices", () => {
    expect(ownThemeLine(creeper)).toBe("Yours · made from Cosy · its own picture and font");
    expect(ownThemeLine({ madeFrom: null, picture, font: null })).toBe("Yours · started from scratch · its own picture, a built-in font");
    expect(startName({ kind: "built-in", id: "cosy" }, null)).toBe("Cosy copy");
    expect(startName({ kind: "scratch" }, null)).toBe("My theme");
    expect(nameProblem(" creeper cosy", [creeper])).toBe("You already have a theme called creeper cosy");
    expect(nameProblem("Creeper Cosy", [creeper], creeper.id)).toBeNull();
    expect(nameProblem("  ", [])).toBe("Give it a name.");
    expect(switchChoices([creeper, { ...creeper, id: "own-arcade", name: "Midnight Arcade" }], creeper.id).map((c) => c.name)).toEqual([
      "Clean",
      ...OVERLAY_THEMES.map((t) => t.name).filter((name) => name !== "Clean"),
      "Midnight Arcade",
    ]);
    expect(deleteInUseBody(creeper)).toContain("Its picture and font are deleted with it.");
    expect(fromWords("C:\\Users\\sam\\Downloads\\midnight-arcade.showsteward-theme")).toBe("your Downloads folder");
    expect(fromWords("/home/sam/Shared/x.showsteward-theme")).toBe("the folder Shared");
  });

  it("follows the editor's changes: dots, the question before leaving, copying and the files", () => {
    const saved = draftOf(creeper);
    const draft = { ...saved, parts: setPart(copyPart(saved.parts, "chat", "alerts"), "alerts", "borderWidth", 4) };
    expect(changedParts(draft, saved)).toEqual(["alerts", "chat"]);
    expect(isDirty(saved, saved)).toBe(false);
    // Cosy's own: the colour of the empty part of a bar, which only its widgets have.
    const track = { ...draft, knobs: { track: "#112233" } };
    expect(changedParts({ ...track, parts: saved.parts }, saved)).toEqual(["widgets"]);
    expect(partBack(track, "widgets", saved)).toEqual(draft);
    expect(partBack(draft, "widgets", track)).toEqual(track);
    expect(partBack(track, "tags", saved).knobs).toEqual(track.knobs);
    expect(leaveBody(draft, saved, String)).toBe(
      "You changed Alerts and Chat. If you don't save, they go back to how they were, and nothing on stream changes.",
    );
    expect(parseHex("b6f36a")).toBe("#b6f36a");
    expect(parseHex("#ABC")).toBe("#aabbcc");
    expect(parseHex("green")).toBeNull();

    const onPicture = { ...saved, parts: setPart(setPart(saved.parts, "alerts", "fill", "picture"), "tags", "fill", "picture") };
    expect(removePictureBody(onPicture)).toBe(
      "Alerts and Name tags use it. They will use their background colour (#FFF4EA) instead. You can add a picture again at any time.",
    );
    expect(withoutPicture(onPicture.parts).alerts.fill).toBe("colour");
    const onFont = { ...saved, parts: setPart(saved.parts, "widgets", "font", "own") };
    expect(removeFontToast(onFont)).toBe("BlockyCraft removed. Widgets now uses Nunito.");
    expect(themeFileRefusal("castle-wall.psd", "picture")).toBe(
      "It's a Photoshop file, and themes can only use PNG, JPG or WebP pictures. Save it as a PNG and add that instead. Nothing in the theme was changed.",
    );
    expect(themeFileRefusal("stars.JPG", "picture")).toBeNull();
    expect(themeFileRefusal("BlockyCraft.woff", "font")).toContain("an older WOFF font");
  });

  it("HTML typed, put in or taken out is a change to save, and one put back is none", () => {
    const a: LookContent = { html: "<b>{name}</b>", css: "", files: [] };
    const saved = draftOf(creeper, { goal: a, alert: null });
    const typed = withHtml(saved, "goal", { ...a, css: "b { color: red }" });
    expect([changedHtml(typed, saved), isDirty(typed, saved)]).toEqual([["goal"], true]);
    const both = withHtml(withHtml(saved, "goal", null), "alert", a);
    expect(changedHtml(both, saved)).toEqual(["goal", "alert"]);
    expect(leaveBody(both, saved, (key) => `the HTML of ${key}`)).toContain("You changed the HTML of goal and the HTML of alert.");
    expect(isDirty(withHtml(typed, "goal", { ...a }), saved)).toBe(false);
    // The same again is no step to undo.
    expect(withHtml(saved, "goal", { ...a })).toBe(saved);
    // Changed somewhere else: only a step that had it as it was here has the newer one.
    const theirs = { ...a, html: "<i></i>" };
    expect(swapHtml(saved, "goal", a, theirs).html["goal"]).toBe(theirs);
    expect(swapHtml(typed, "goal", a, theirs)).toBe(typed);
    expect(swapHtml(saved, "poll", null, theirs)).toBe(saved);
  });

  it("after a save that replaced a file, no undo step brings the deleted file back", () => {
    const first = draftOf(creeper);
    const newer = { ...picture, asset: "p2.png", name: "stars.png" };
    const onPicture = { ...first, parts: setPart(first.parts, "chat", "fill", "picture") };
    const replaced = { ...onPicture, picture: newer };
    const renamed = { ...replaced, name: "Cosier" };
    const steps = [
      { label: "chat background", before: first, after: onPicture },
      { label: "the picture replaced", before: onPicture, after: replaced },
      { label: "the name", before: replaced, after: renamed },
    ];
    const kept = dropGoneFiles(steps, first, renamed);
    expect(kept.map((s) => s.label)).toEqual(["chat background", "the name"]);
    expect(kept.flatMap((s) => [s.before.picture, s.after.picture])).toEqual([newer, newer, newer, newer]);
    // Removed, not replaced: the parts that showed it show their colour.
    const removed = { ...onPicture, picture: null, parts: withoutPicture(onPicture.parts) };
    const after = dropGoneFiles(
      [
        { label: "chat background", before: first, after: onPicture },
        { label: "the picture removed", before: onPicture, after: removed },
      ],
      first,
      removed,
    );
    expect(after.flatMap((s) => [s.before, s.after]).every((d) => d.picture === null && d.parts.chat.fill !== "picture")).toBe(true);
    // Nothing replaced: the steps stay.
    expect(dropGoneFiles(steps, first, { ...first, name: "x" })).toEqual(steps);
  });

  it("has the theme editor's title", () => {
    expect(studioTitle("#overlay-themes/own-creeper", { alertLabel: () => undefined, commandName: () => undefined })).toBe("Studio · Theme editor");
  });
});

it("splits an exported file's name only after its hyphens and before its dot, never inside a word (UX-138)", () => {
  expect(fileNameParts("spooky-season-2026-halloween-week.showsteward-theme")).toEqual([
    "spooky-",
    "season-",
    "2026-",
    "halloween-",
    "week",
    ".showsteward-",
    "theme",
  ]);
  expect(fileNameParts("plain.showsteward-theme").join("")).toBe("plain.showsteward-theme");
});
