import { leafLayerSchema, type AnimationEntry } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  animationNameFor,
  assetsForOf,
  browseAssetsHref,
  fontFaceOf,
  fontFamilyName,
  fontLine,
  fontTextLayer,
  ownAnimations,
  pickerKindOf,
  systemFontsUsed,
  templateOpensAt,
} from "./media-format.js";

describe("media in the editor: routes and the picker", () => {
  it("goes from the editor to the asset browser and back, and opens Blank in the timeline", () => {
    expect(browseAssetsHref("my pop")).toBe("#animations/assets/for/my%20pop");
    expect(assetsForOf(browseAssetsHref("my pop"))).toBe("my pop");
    for (const hash of [
      "#animations/assets",
      "#animations/assets/add",
      "#animations/assets/for/",
      "#animations/assets/for/a/b",
      "#animations/assets/for/%E0%A4%A",
    ])
      expect(assetsForOf(hash), hash).toBeNull();
    expect(templateOpensAt("blank", "my-animation")).toBe("#animations/my-animation/timeline");
    expect(templateOpensAt("text-pop", "my-text-pop")).toBe("#animations/my-text-pop");
    expect(["image", "animated-image", "video", "sound", "font"].map((k) => pickerKindOf(k as never))).toEqual(["image", "image", "video", "sound", null]);
    const entry = (id: string, builtIn: boolean, updatedAt: number | null) => ({ id, builtIn, updatedAt }) as AnimationEntry;
    expect(ownAnimations([entry("marquee-follow", true, null), entry("old", false, 1), entry("new", false, 5)]).map((e) => e.id)).toEqual(["new", "old"]);
    expect(animationNameFor("channel-logo.png")).toBe("channel-logo");
  });
});

describe("S-A03 Fonts", () => {
  it("knows a built-in font's files, names a file of your own, and writes a valid text layer in it", () => {
    expect(fontFaceOf({ id: "bungee.ttf", name: "Bungee", origin: "built-in" })).toEqual({ face: { kind: "built-in", id: "bungee" }, italic: false });
    expect(fontFaceOf({ id: "nunito-italic.ttf", name: "Nunito Italic", origin: "built-in" })).toEqual({
      face: { kind: "built-in", id: "nunito" },
      italic: true,
    });
    expect(fontFaceOf({ id: "abc.ttf", name: "Blocky Craft (v2).ttf", origin: "mine" })).toEqual({
      face: { kind: "asset", asset: "abc.ttf", family: "Blocky Craft v2" },
      italic: false,
    });
    expect([fontFamilyName("ÉÉÉ.otf"), fontFamilyName("--x--.woff2")]).toEqual(["My font", "x--"]);
    const stage = { stage: { width: 1920, height: 1080 } };
    for (const face of [
      fontFaceOf({ id: "abc.ttf", name: "Blocky.ttf", origin: "mine" }),
      { face: { kind: "system", family: "Segoe UI" } as const, italic: false },
    ]) {
      expect(leafLayerSchema.safeParse(fontTextLayer(stage, { ...face, name: "Blocky" })).success).toBe(true);
    }
    expect([fontLine({ origin: "built-in" }), fontLine({ origin: "system" }), fontLine({ origin: "mine", format: "TTF", size: "64 KB" })]).toEqual([
      "Built-in",
      "On this computer · not included when you share",
      "Mine · TTF · 64 KB",
    ]);
  });

  it("lists the fonts on this computer your animations use, once per animation, groups included", () => {
    const text = (family: string) => ({ type: "text", font: { face: { kind: "system", family } } });
    const docs = [
      { id: "a", name: "A", layers: [text("Segoe UI"), { type: "group", children: [text("Segoe UI"), text("Arial")] }] },
      { id: "b", name: "B", layers: [text("Segoe UI"), { type: "text", font: { face: { kind: "built-in", id: "nunito" } } }] },
    ] as never;
    expect(systemFontsUsed(docs)).toEqual([
      { family: "Arial", uses: [{ id: "a", name: "A" }] },
      {
        family: "Segoe UI",
        uses: [
          { id: "a", name: "A" },
          { id: "b", name: "B" },
        ],
      },
    ]);
  });
});

describe("S-A03 Add to an animation", () => {
  it("adds a file in front as a valid layer, and makes a new animation round it", async () => {
    const { newAnimationWith, withLayer } = await import("./media-edit.js");
    const { parseAnimationDocument } = await import("@showsteward/protocol");
    const asset = (kind: string, extra: object = {}) =>
      ({ id: `abc.${kind}`, name: `clip.${kind}`, kind, origin: "mine", width: 1280, height: 720, durationMs: 7300, ...extra }) as never;
    const made = newAnimationWith({ kind: "asset", asset: asset("video") }, { id: "clip", name: "clip" });
    expect(made).toMatchObject({ id: "clip", name: "clip", durationMs: 7300, stage: { width: 1920, height: 1080 } });
    expect(made.layers.map((l) => l.type)).toEqual(["video"]);
    const more = withLayer(made, { kind: "asset", asset: { id: "bungee.ttf", name: "Bungee", kind: "font", origin: "built-in" } as never });
    expect(more?.layers.map((l) => l.type)).toEqual(["text", "video"]);
    expect(more?.layers[0]).toMatchObject({ font: { face: { kind: "built-in", id: "bungee" } } });
    expect(parseAnimationDocument(JSON.parse(JSON.stringify(more)))).toMatchObject({ ok: true });
    const full = { ...made, layers: Array.from({ length: 40 }, (_, i) => ({ ...made.layers[0]!, id: `v${i}` })) };
    expect(withLayer(full, { kind: "system-font", family: "Arial" })).toBeNull();
  });
});

describe("placing a new layer", () => {
  it("keeps a layer added into a group where it was put on the stage", async () => {
    const { addLayer, newTextLayer } = await import("../editor-commands.js");
    const { animationDocumentSchema } = await import("@showsteward/protocol");
    const doc = animationDocumentSchema.parse({
      format: "showsteward-animation",
      version: 2,
      id: "g",
      name: "G",
      stage: { width: 1920, height: 1080 },
      durationMs: 3000,
      layers: [
        {
          type: "group",
          id: "card",
          name: "Card",
          x: 500,
          y: 300,
          width: 400,
          height: 200,
          children: [{ type: "text", id: "name", name: "Name", x: 200, y: 100, width: 300, height: 80, text: "{user}" }],
        },
      ],
    });
    const result = addLayer({ ...newTextLayer(doc), x: 400, y: 250 }, "name", 0).run(doc);
    const group = result && "doc" in result ? result.doc.layers[0] : null;
    // The card's box starts at (300, 200) on the stage, so (400, 250) there is (100, 50) in the card.
    expect(group?.type === "group" ? group.children.map((c) => [c.id, c.type === "sound" ? null : [c.x, c.y]]) : null).toEqual([
      ["text", [100, 50]],
      ["name", [200, 100]],
    ]);
  });
});
