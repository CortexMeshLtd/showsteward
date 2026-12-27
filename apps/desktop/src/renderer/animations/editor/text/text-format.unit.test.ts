import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseAnimationDocument, type AnimationDocument, type TextLayer } from "@showsteward/protocol";
import { builtInLibrary } from "@showsteward/player";
import { findLayer } from "../editor-model.js";
import { setText } from "../editor-simple.js";
import { createEditorStore } from "../editor-store.js";
import {
  alertTypeOf,
  assetFamily,
  blankWarning,
  countExample,
  countUses,
  cutSample,
  fitWords,
  localFamilies,
  nearestWeight,
  previewSamples,
  resetSamples,
  sfntFamily,
  slantWords,
  styleWeight,
  variableChoices,
  variableWords,
  withCountForms,
} from "./text-format.js";
import { matchTheme, setCountForms, setFlow, setFont, setItalic, setOutline, setSample, setSamples, setSlant, themeCount } from "./text-model.js";

const follow = (): AnimationDocument => {
  const doc = builtInLibrary().get("marquee-follow");
  if (!doc) throw new Error("no marquee-follow");
  return doc;
};
const textOf = (doc: AnimationDocument, id: string): TextLayer => findLayer(doc, id) as TextLayer;

describe("S-A10 variables and the warning", () => {
  it("offers the mock-up's five, then what the triggers give, then what the words and samples use", () => {
    expect(variableChoices(["user"], ["user"], [["user"]])).toEqual(["user", "amount", "message", "months", "reward"]);
    // A cheer gives bits; a command gives {1} to {9}, offered once as {1}; the words use {count}.
    expect(
      variableChoices(
        ["count"],
        ["tier"],
        [
          ["user", "amount", "bits", "message"],
          ["user", "1", "2", "9"],
        ],
      ),
    ).toEqual(["user", "amount", "message", "months", "reward", "bits", "1", "count", "tier"]);
    expect(variableWords("user")).toBe("The viewer's name. Always there.");
    expect(variableWords("bits")).toBe("Bits cheered.");
    expect(variableWords("made_up")).toBe("Filled in when the animation plays.");
  });

  it("says which chips a trigger would leave blank, as S-A10 does for the Follow alert", () => {
    const chips = ["user", "amount", "message"];
    expect(
      blankWarning(
        [
          {
            where: "alert",
            name: "Follow alert",
            alertType: "follow",
            offered: ["user"],
          },
        ],
        chips,
      ),
    ).toBe("This animation is used by the Follow alert. A follow has no amount or message, so those chips would be left blank there.");
    expect(blankWarning([{ where: "command", name: "hype", offered: ["user", "count"] }], ["user", "amount"])).toBe(
      "This animation is used by !hype. !hype has no amount, so that chip would be left blank there.",
    );
    expect(
      blankWarning(
        [
          {
            where: "alert",
            name: "Donation alert",
            alertType: "donation",
            offered: ["user", "amount", "currency", "message"],
          },
        ],
        chips,
      ),
    ).toBeNull();
    expect(blankWarning([], chips)).toBeNull();
    expect(alertTypeOf(["alert:raid"], undefined)).toBe("raid");
    expect(alertTypeOf([], "twitch.follow")).toBe("follow");
  });

  it("puts back the default samples for the variables shown, and fills in examples", () => {
    expect(resetSamples(["user", "amount", "made_up"])).toEqual({
      user: "mossy_owl",
      amount: "£5.00",
    });
    expect(cutSample("xX_TheLegendaryDiamondMiner_2009_Xx")).toBe("xX_TheLegend…");
    expect(cutSample("short")).toBe("short");
    expect(previewSamples({ user: "ada", message: "" }, ["user", "amount", "message"])).toEqual({ user: "ada", amount: "£5.00", message: "" });
  });
});

describe("S-A10 fit report and counts", () => {
  it("words the player's layout report for the stage's chip", () => {
    expect(fitWords({ shrink: 0.62, overflowed: false, clippedLines: 0 }, "shrink", 3)).toEqual({ text: "Shrunk to 62% to fit the box", tone: "warn" });
    expect(fitWords({ shrink: 1, overflowed: false, clippedLines: 0 }, "shrink", 3)).toBeNull();
    expect(fitWords({ shrink: 0.3, overflowed: true, clippedLines: 0 }, "shrink", 3)?.tone).toBe("bad");
    expect(fitWords({ shrink: 1, overflowed: true, clippedLines: 2 }, "wrap", 3)?.text).toBe("2 more lines left out: it shows 3 at most");
    expect(fitWords({ shrink: 1, overflowed: true, clippedLines: 0 }, "ellipsis", 3)?.text).toBe('Cut off with "…" to fit the box');
  });

  it("reads and writes how a number reads, leaving the rest of the words alone", () => {
    const text = "{user} subscribed for {months|# month|# months}, {{months}} {count}";
    expect(countUses(text)).toEqual([
      { name: "months", forms: { one: "# month", other: "# months" } },
      { name: "count", forms: null },
    ]);
    expect(withCountForms(text, "count", { one: "a {sub}", other: "# subs|x" })).toBe(
      "{user} subscribed for {months|# month|# months}, {{months}} {count|a sub|# subsx}",
    );
    expect(withCountForms(text, "months", null)).toBe("{user} subscribed for {months}, {{months}} {count}");
    expect(countExample({ one: "# month", other: "# months" }, "1")).toBe("1 month");
    expect(countExample({ one: "# month", other: "# months" }, "14")).toBe("14 months");
    expect(
      withCountForms("{count}".repeat(100), "count", {
        one: "a sub",
        other: "# subs",
      }),
    ).toBeNull();
  });
});

describe("S-A10 fonts", () => {
  it("knows the weights a computer's fonts have, and names a font file", () => {
    expect(["Thin", "ExtraLight", "Light", "SemiLight", "Regular", "Medium Italic", "SemiBold", "Bold", "ExtraBold", "Black"].map(styleWeight)).toEqual([
      100, 200, 300, 300, 400, 500, 600, 700, 800, 900,
    ]);
    expect(
      localFamilies([
        { family: "Segoe UI", style: "Bold" },
        { family: "Segoe UI", style: "Regular" },
        { family: "Segoe UI", style: "Italic" },
        { family: "Arial", style: "Regular" },
        { family: "MS ゴシック", style: "Regular" },
      ]),
    ).toEqual([
      { family: "Arial", weights: [400], italic: false },
      { family: "Segoe UI", weights: [400, 700], italic: true },
    ]);
    expect(assetFamily("BlockyCraft.ttf")).toBe("BlockyCraft");
    expect(assetFamily("Pixel & Co (v2).woff2")).toBe("Pixel Co v2");
    expect(assetFamily("★.otf")).toBe("My font");
    expect(nearestWeight([400], 800)).toBe(400);
    expect(nearestWeight([200, 300, 400, 500, 600, 700, 800, 900], 650)).toBe(600);
  });
});

/** A TrueType file's start with only a "name" table holding these Windows English names. */
function sfntWithNames(names: Record<number, string>): Uint8Array {
  const records = Object.entries(names).map(([id, text]) => ({ id: Number(id), data: Buffer.from(text, "utf16le").swap16() }));
  const head = Buffer.alloc(6 + records.length * 12);
  head.writeUInt16BE(records.length, 2);
  head.writeUInt16BE(head.length, 4);
  let offset = 0;
  records.forEach(({ id, data }, i) => {
    const at = 6 + i * 12;
    head.writeUInt16BE(3, at);
    head.writeUInt16BE(1, at + 2);
    head.writeUInt16BE(0x409, at + 4);
    head.writeUInt16BE(id, at + 6);
    head.writeUInt16BE(data.length, at + 8);
    head.writeUInt16BE(offset, at + 10);
    offset += data.length;
  });
  const dir = Buffer.alloc(12 + 16);
  dir.writeUInt32BE(0x00010000, 0);
  dir.writeUInt16BE(1, 4);
  dir.write("name", 12, "ascii");
  dir.writeUInt32BE(dir.length, 12 + 8);
  return new Uint8Array(Buffer.concat([dir, head, ...records.map((r) => r.data)]));
}

it("UX-142: a font file of the streamer's own is called by the family it names itself by", () => {
  // The typographic family before the per-weight family.
  expect(sfntFamily(sfntWithNames({ 1: "Rocket Black", 16: "Rocket" }))).toBe("Rocket");
  expect(sfntFamily(sfntWithNames({ 1: "Plumbo" }))).toBe("Plumbo");
  expect(sfntFamily(new Uint8Array(readFileSync(new URL("../../../../../../../packages/core/built-in-assets/nunito.ttf", import.meta.url))))).toBe("Nunito");
  // Nothing it cannot read: a WOFF2 file, something too short, a name of no letters.
  expect(sfntFamily(new Uint8Array(Buffer.from("wOF2\0\0\0\0")))).toBeNull();
  expect(sfntFamily(new Uint8Array(3))).toBeNull();
  expect(sfntFamily(sfntWithNames({ 1: "★" }))).toBeNull();
});

describe("S-A10 commands", () => {
  it("changes the font keeping a weight it has, outlines, samples and counts, each one undo step", () => {
    const store = createEditorStore(follow());
    const name = () => textOf(store.getState().doc, "name");
    // S-A10: the Marquee name is in Bungee, its one weight.
    expect(name().font).toMatchObject({ face: { kind: "built-in", id: "bungee" }, weight: 400 });
    store.run(
      setFont("name", {
        face: { kind: "asset", asset: "blockycraft.ttf", family: "BlockyCraft" },
        weights: [300, 700],
      }),
    );
    expect(name().font).toMatchObject({
      face: { kind: "asset", asset: "blockycraft.ttf", family: "BlockyCraft" },
      weight: 300,
    });
    // Italic in Nunito, then Bungee, which has no italic: the words go upright with it.
    const nunito = { face: { kind: "built-in", id: "nunito" }, weights: [400, 700], italic: true } as const;
    store.run(setFont("name", nunito));
    store.run(setItalic("name", true));
    store.run(setFont("name", { face: { kind: "built-in", id: "bungee" }, weights: [400], italic: false }));
    expect(name().font).toMatchObject({ face: { id: "bungee" }, italic: false });
    store.undo();
    expect(name().font).toMatchObject({ face: { id: "nunito" }, italic: true });
    store.run(setOutline("name", { colour: "#150a18", width: 6 }));
    expect(name().outline).toEqual({ colour: "#150a18", width: 6 });
    store.run(setSample("user", "x"));
    store.run(setSample("user", "xX_TheLegendaryDiamondMiner_2009_Xx"));
    expect(store.getState().doc.samples.user).toBe("xX_TheLegendaryDiamondMiner_2009_Xx");
    store.undo();
    expect(store.getState().doc.samples.user).toBe("mossy_owl");
    expect(store.run(setSamples("Reset", { user: "mossy_owl" }, true))).toBe(false);
    store.run(setText("name", "{user} gifted {count}"));
    store.run(setCountForms("name", "count", { one: "a sub", other: "# subs" }));
    expect(name().text).toBe("{user} gifted {count|a sub|# subs}");
    expect(parseAnimationDocument(store.getState().doc).ok).toBe(true);
  });

  it("slants any font: a drag is one undo step, kept within 20 degrees, and upright leaves no slant behind", () => {
    const store = createEditorStore(follow());
    const name = () => textOf(store.getState().doc, "name");
    expect(name().font.slant).toBeUndefined();
    // Dragging the slider: many changes, one step until it settles.
    for (const v of [3, 8, 14]) store.run(setSlant("name", v));
    store.settle();
    expect(name().font).toMatchObject({ face: { id: "bungee" }, slant: 14 });
    store.run(setSlant("name", -35));
    store.settle();
    expect(name().font.slant).toBe(-20);
    store.undo();
    expect(name().font.slant).toBe(14);
    store.run(setSlant("name", 0));
    expect("slant" in name().font).toBe(false);
    expect(parseAnimationDocument(store.getState().doc).ok).toBe(true);
    store.undo();
    store.undo();
    expect(name().font.slant).toBeUndefined();
    expect(slantWords(14)).toBe("Leans right 14 degrees");
    expect(slantWords(-1)).toBe("Leans left 1 degree");
    expect(slantWords(0)).toBe("Upright");
  });

  it("lets a line keep its own box, and grow the card again", () => {
    const store = createEditorStore(follow());
    store.run(setFlow("name", false));
    expect(textOf(store.getState().doc, "name").flow).toBe(false);
    store.run(setFlow("name", true));
    expect(textOf(store.getState().doc, "name").flow).toBe(true);
    expect(parseAnimationDocument(store.getState().doc).ok).toBe(true);
  });

  it("matches the theme's colours (S-A05 Match my theme) and leaves the others", () => {
    const doc = follow();
    const before = themeCount(doc);
    const { doc: matched, changed } = matchTheme(doc);
    expect(changed).toBeGreaterThan(0);
    expect(themeCount(matched)).toEqual({
      theme: before.theme + changed,
      fixed: before.fixed - changed,
    });
    expect(textOf(matched, "small-line").colour).toEqual({ theme: "accent-2" });
    // The warm bulb colour is not one of the theme's: it stays.
    expect(JSON.stringify(matched)).toContain("#ffe6b0");
    expect(matchTheme(matched).changed).toBe(0);
    expect(parseAnimationDocument(matched).ok).toBe(true);
  });
});
