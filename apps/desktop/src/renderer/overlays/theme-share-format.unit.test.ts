import { builtInThemeParts, type OwnThemeExportCheck, type OwnThemeInspection } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  alertLines,
  addNote,
  addedToast,
  exportCardLines,
  fileLine,
  inItWords,
  insideLines,
  otherMistakes,
  pageLineParts,
  refusedFileLine,
  smallerPictureWords,
  takesWords,
} from "./theme-share-format.js";

const MB = 1024 * 1024;
const picture = { name: "stars.png", bytes: 13 * MB };
const font = { name: "BlockyCraft.ttf", bytes: 65_536 };
const fits: OwnThemeExportCheck = { kind: "page", picture, font: null, limitBytes: 10 * MB, page: { fits: true, smallerPicture: null } };

describe("S-O43, what an export is", () => {
  it("says what is in it, and names only the files it has", () => {
    expect(inItWords({ picture, font: null })).toBe("In it: how all five parts look, and its picture, stars.png.");
    expect(inItWords({ picture, font })).toBe("In it: how all five parts look, its picture, stars.png, and its font, BlockyCraft.ttf.");
    expect(inItWords({ picture: null, font: null })).toBe("In it: how all five parts look.");
    expect(inItWords({ picture: null, font: null }, ["alert"])).toBe("In it: how all five parts look, and the HTML and CSS of the alerts.");
  });

  it("says when the page gets a smaller picture, and why a theme doesn't fit a page", () => {
    expect(smallerPictureWords(fits)).toBeNull();
    expect(exportCardLines(fits).file).toBe("Only ShowSteward can open it. For chat apps and email that refuse web pages.");
    const smaller: OwnThemeExportCheck = { ...fits, page: { fits: true, smallerPicture: { bytes: 1.1 * MB } } };
    expect(smallerPictureWords(smaller)).toBe("stars.png is 13 MB, and a page holds up to 10 MB. The copy is 1.1 MB. Your own theme keeps the big one.");
    expect(exportCardLines(smaller).file).toBe("Only ShowSteward can open it. Keeps the picture exactly as it is.");
    const reason = "Its font is 14 MB, and a page holds up to 10 MB. Pick a smaller font in the theme to use this.";
    const big: OwnThemeExportCheck = { ...fits, kind: "file", page: { fits: false, reason } };
    expect(exportCardLines(big)).toEqual({ page: reason, file: "Only ShowSteward can open it. Big pictures and fonts are fine here." });
    expect(smallerPictureWords(big)).toBeNull();
  });
});

describe("S-O45, what arrives", () => {
  const inspection: Extract<OwnThemeInspection, { ok: true }> = {
    ok: true,
    file: { name: "biscuit-tin.showsteward.html", bytes: 100_000, kind: "page" },
    theme: {
      name: "Biscuit Tin",
      madeFrom: "Cosy",
      look: "cosy",
      alertSet: "cosy",
      parts: builtInThemeParts("cosy"),
      picture: { name: "gingham.png", format: "png", width: 160, height: 160, bytes: 1 },
      font: { name: "fraunces.ttf", family: "Fraunces", format: "ttf", bytes: 1 },
    },
    previewPicture: "data:image/png;base64,AAAA",
    previewFont: "AAAA",
    clash: null,
    keepBothName: "Biscuit Tin",
  };
  const words = (change: Partial<typeof inspection>): string[] => insideLines({ ...inspection, ...change }).map((l) => l.text);

  it("lists what is inside, and says so when the drawing can't show it", () => {
    expect(words({})).toEqual(["How all five parts look", "A picture: gingham.png, 160 × 160", "A font: Fraunces"]);
    expect(words({ theme: { ...inspection.theme, picture: null, font: null } })).toEqual(["How all five parts look"]);
    const alerts = (more: { animations?: string[]; picks?: number }): string[] => alertLines({ ...inspection, ...more }).map((l) => l.text);
    expect(alerts({})).toEqual(["Its alerts play Cosy's animations"]);
    expect(alerts({ picks: 1, animations: ["Gold rain", "Our raid"] })).toEqual([
      "Its alerts play Cosy's animations, and 1 plays one picked for it",
      "2 animations: Gold rain and Our raid",
    ]);
    expect(words({ previewPicture: null, previewFont: null }).slice(1)).toEqual([
      "A picture: gingham.png, 160 × 160. It is too large to show here.",
      "A font: Fraunces. It is too large to show here, so the preview uses Nunito until it is added.",
    ]);
    // S-O07: a picture bigger than 1920 × 1080 says the size it is scaled down to, keeping its shape.
    const big = { name: "stars.png", format: "png" as const, width: 4000, height: 3000, bytes: 1 };
    expect(words({ theme: { ...inspection.theme, picture: big } })[1]).toBe(
      "A picture: stars.png, 4000 × 3000. It is scaled down to 1440 × 1080 when it is added, so OBS stays smooth.",
    );
  });

  it("words the file, what is taken and what adding does", () => {
    const path = "C:\\Users\\sam\\Downloads\\biscuit-tin.showsteward.html";
    expect(fileLine("page", path)).toBe("Theme page · from your Downloads folder");
    expect(refusedFileLine(path)).toBe("From your Downloads folder");
    expect(takesWords(inspection.theme)).toBe("The theme's values, picture and font, each one checked");
    expect(takesWords({ ...inspection.theme, picture: null })).toBe("The theme's values and font, each one checked");
    expect(addNote(true)).toContain("changes as soon as you add it");
    expect(addedToast({ name: "Biscuit Tin", replaced: false }, false, false)).toBe("Biscuit Tin added to Your themes");
    expect(addedToast({ name: "Biscuit Tin (2)", replaced: false }, true, false)).toBe("Added as Biscuit Tin (2)");
    expect(addedToast({ name: "Biscuit Tin", replaced: true }, true, true)).toBe("Biscuit Tin replaced with the one from the file. It is live in OBS.");
  });
});

it("S-O46: lists the other mistakes by line, and counts the ones not listed", () => {
  const others = [{ line: 41, text: "Chat text must be a colour such as #ff5fa8." }];
  expect(otherMistakes({ others, mistakes: 2 })).toEqual({ lines: ["Line 41: Chat text must be a colour such as #ff5fa8."], more: null });
  expect(otherMistakes({ others, mistakes: 5 }).more).toBe("And 3 more.");
  expect(otherMistakes({ others: [], mistakes: 1 })).toEqual({ lines: [], more: null });
});

it("S-O46 and S-O48: takes a page's line apart as it is drawn", () => {
  expect(pageLineParts("// ==================== CHANGE THESE ====================")).toEqual({
    kind: "comment",
    text: "// ======== CHANGE THESE ========",
    note: null,
  });
  expect(pageLineParts("[alerts]")).toEqual({ kind: "heading", text: "[alerts]", note: null });
  expect(pageLineParts("corners: 15                 // 0 to 80")).toEqual({ kind: "value", text: "corners: 15", note: "// 0 to 80" });
  expect(pageLineParts("text: #ffffff")).toEqual({ kind: "value", text: "text: #ffffff", note: null });
});
