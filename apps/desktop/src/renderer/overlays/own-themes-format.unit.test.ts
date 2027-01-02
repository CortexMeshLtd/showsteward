import { builtInThemeParts, type LookContent, type OwnTheme } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  changedHtml,
  changedParts,
  copyPart,
  draftOf,
  everyPart,
  fromWords,
  leaveBody,
  lookChanged,
  ownPlaces,
  parseHex,
  partBack,
  setEvery,
  setPart,
  swapHtml,
  withHtml,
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
  it("says which folder a file came from, never its whole path", () => {
    expect(fromWords("C:\\Users\\sam\\Downloads\\midnight-arcade.showsteward-theme")).toBe("your Downloads folder");
    expect(fromWords("/home/sam/Shared/x.showsteward-theme")).toBe("the folder Shared");
  });

  it("follows the changes to a look: what is saved, copying, going back and the files", () => {
    const saved = draftOf(creeper);
    const draft = { ...saved, parts: setPart(copyPart(saved.parts, "chat", "alerts"), "alerts", "borderWidth", 4) };
    expect(changedParts(draft, saved)).toEqual(["alerts", "chat"]);
    expect([lookChanged(draft, saved), lookChanged(saved, saved), lookChanged({ ...saved, name: "Cosier" }, saved)]).toEqual([true, false, true]);
    // Cosy's own: the colour of the empty part of a bar, which only its widgets and its instant replay have.
    const track = { ...draft, knobs: { track: "#112233" } };
    expect(changedParts({ ...track, parts: saved.parts }, saved)).toEqual(["widgets", "tags"]);
    expect(partBack(track, "widgets", saved)).toEqual(draft);
    expect(partBack(draft, "widgets", track)).toEqual(track);
    expect(partBack(track, "chat", saved).knobs).toEqual(track.knobs);
    // The same for a setting that only the HTML of their own has in the part, and one it no longer has.
    const css = { html: "<b></b>", css: "b { color: var(--ss-x-track) }", files: [] };
    const [before, after] = [saved, track].map((d) => withHtml({ ...d, parts: saved.parts }, "chat", css));
    expect(changedParts(after!, before!)).toEqual(["chat", "widgets", "tags"]);
    expect(partBack(after!, "chat", before!).knobs).toEqual({});
    expect(partBack(withHtml(track, "goal", { ...css, css: "" }), "widgets", saved).knobs).toEqual({});
    expect(ownPlaces({ html: { chat: css, "goal/widget/w1": css, goal: null, alert: css } }, (key) => key !== "alert")).toEqual([
      { kind: "chat", html: css.html, css: css.css, instead: true },
      { kind: "goal", html: css.html, css: css.css, instead: false },
      { kind: "alert", html: css.html, css: css.css, instead: false },
    ]);
    // The whole theme's accent, until one part is given another.
    const pink = setEvery(saved.parts, "accent", "#ff00aa");
    expect([everyPart(pink, "accent"), everyPart(setPart(pink, "chat", "accent", "#000000"), "accent")]).toEqual(["#ff00aa", null]);
    expect(pink.alerts).toEqual({ ...saved.parts.alerts, accent: "#ff00aa" });
    expect(parseHex("b6f36a")).toBe("#b6f36a");
    expect(parseHex("#ABC")).toBe("#aabbcc");
    expect(parseHex("green")).toBeNull();
  });

  it("HTML typed, put in or taken out is a change to save, and one put back is none", () => {
    const a: LookContent = { html: "<b>{name}</b>", css: "", files: [] };
    const saved = draftOf(creeper, { goal: a, alert: null });
    const typed = withHtml(saved, "goal", { ...a, css: "b { color: red }" });
    // Its look has nothing to save by itself.
    expect([changedHtml(typed, saved), lookChanged(typed, saved)]).toEqual([["goal"], false]);
    const both = withHtml(withHtml(saved, "goal", null), "alert", a);
    expect(changedHtml(both, saved)).toEqual(["goal", "alert"]);
    expect(leaveBody(["Goal bar", "Alert card"])).toContain("You changed the HTML of Goal bar and Alert card.");
    expect(changedHtml(withHtml(typed, "goal", { ...a }), saved)).toEqual([]);
    // The same again is no step to undo.
    expect(withHtml(saved, "goal", { ...a })).toBe(saved);
    // Changed somewhere else: only a step that had it as it was here has the newer one.
    const theirs = { ...a, html: "<i></i>" };
    expect(swapHtml(saved, "goal", a, theirs).html["goal"]).toBe(theirs);
    expect(swapHtml(typed, "goal", a, theirs)).toBe(typed);
    expect(swapHtml(saved, "poll", null, theirs)).toBe(saved);
  });
});
