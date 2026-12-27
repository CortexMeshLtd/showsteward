import { describe, expect, it } from "vitest";
import { foldRows, inOrder, moreWords, ROWS_SHOWN, type WarningLook } from "./stream-warnings.js";

const look = (code: WarningLook["code"], tone: WarningLook["tone"]): WarningLook => ({
  code,
  tone,
  icon: "alert",
  title: code,
  text: "",
  action: "dismiss",
  mics: [],
});

describe("the warnings strip's rows (UX-040)", () => {
  it("puts red first whatever D-18's order says, then keeps D-18's order", () => {
    // No overlay on air and a waiting scene are amber; the microphone muted or silent is red.
    const looks = [look("waiting-scene", "warn"), look("overlay-none", "warn"), look("mic-muted", "bad"), look("disk-low", "warn"), look("mic-silent", "bad")];
    expect(inOrder(looks).map((w) => w.code)).toEqual(["mic-silent", "mic-muted", "waiting-scene", "disk-low", "overlay-none"]);
    // Red that D-18 puts late still comes before amber that it puts early.
    expect(inOrder([look("waiting-scene", "warn"), look("music-missing", "bad")]).map((w) => w.code)).toEqual(["music-missing", "waiting-scene"]);
  });

  it("shows two rows and folds the rest, most serious first, keeping the order within a tone", () => {
    const rows = [
      { title: "An ad starts in 1 minute", tone: "info" as const },
      { title: "Silent", tone: "bad" as const },
      { title: "BRB", tone: "warn" as const },
      { title: "Muted", tone: "bad" as const },
    ];
    const { shown, folded } = foldRows(rows);
    expect(ROWS_SHOWN).toBe(2);
    expect(shown.map((r) => r.title)).toEqual(["Silent", "Muted"]);
    expect(folded.map((r) => r.title)).toEqual(["BRB", "An ad starts in 1 minute"]);
    // Two or fewer: nothing folds.
    expect(foldRows(rows.slice(0, 2)).folded).toEqual([]);
    // Good news ("We can hear you again") comes after amber and before plain news.
    expect(
      foldRows(
        [
          { title: "ad", tone: "info" as const },
          { title: "heard", tone: "good" as const },
        ],
        5,
      ).shown.map((r) => r.title),
    ).toEqual(["heard", "ad"]);
  });

  it("names every folded line, so nothing is hidden without saying what", () => {
    expect(moreWords(["An ad starts in 1 minute", '"BRB" has been up for 10 minutes'])).toBe(
      'Show 2 more: An ad starts in 1 minute, "BRB" has been up for 10 minutes',
    );
    expect(moreWords(["Low disk space while recording"])).toBe("Show 1 more: Low disk space while recording");
  });
});
