import { ANIMATION_TEMPLATES, allLayers, EXIT_MARKER, parseAnimationDocument, TEMPLATE_STAGES } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { templateDocument, videoTemplateLength } from "./templates.js";

describe("S-A02 templates", () => {
  it("builds a valid document for every template at both stage sizes, matching what S-A02 says it gives", () => {
    for (const template of ANIMATION_TEMPLATES) {
      for (const stage of TEMPLATE_STAGES) {
        const asset =
          template.needs === "image"
            ? "0123456789abcdef0123456789abcdef.png"
            : template.needs === "video"
              ? "0123456789abcdef0123456789abcdef.webm"
              : undefined;
        const doc = templateDocument(template.key, { id: `my-${template.key}`, name: template.defaultName, stage, asset, assetDurationMs: 7300 });
        // Saved and read back by the Core exactly as made.
        expect(parseAnimationDocument(JSON.parse(JSON.stringify(doc)))).toMatchObject({ ok: true });
        expect(doc).toMatchObject({ id: `my-${template.key}`, name: template.defaultName, group: "mine", stage });
        expect(doc.durationMs).toBe(template.durationMs ?? 7300);
        const layers = allLayers(doc);
        // Only shapes, text, particles, and the streamer's own file where the template is built round one.
        expect(layers.filter((l) => "asset" in l).every((l) => "asset" in l && l.asset === asset)).toBe(true);
        expect(layers.length === 0).toBe(template.key === "blank");
        expect(doc.markers.some((m) => m.name === EXIT_MARKER)).toBe(template.key !== "blank");
        const gets = template.gets.map((g) => g.text).join(" ");
        if (gets.includes("{user}")) expect(layers.some((l) => l.type === "text" && l.text.includes("{user}"))).toBe(true);
        if (template.key === "full-screen-celebration")
          expect(layers.find((l) => l.type === "particles")).toMatchObject({ preset: "confetti", width: stage.width, height: stage.height });
        if (template.key === "video-with-sound") expect(layers.map((l) => l.type)).toEqual(["video", "sound"]);
        // "Stays on screen until you hide it" is the Lower third's alone.
        expect(doc.untilHidden).toBe(template.key === "lower-third");
      }
    }
    expect(() => templateDocument("image-drop-in", { id: "x", name: "X", stage: TEMPLATE_STAGES[0] })).toThrow("needs a picture");
    expect([videoTemplateLength(null), videoTemplateLength(200), videoTemplateLength(4_000_000)]).toEqual([5000, 1000, 60_000]);
    // Text pop's "Soft chime": the built-in sound the window found in the media library, from the start.
    const pop = templateDocument("text-pop", { id: "pop", name: "Pop", stage: TEMPLATE_STAGES[0], sound: "soft-chime.ogg" });
    expect(pop.layers.find((l) => l.type === "sound")).toMatchObject({ name: "Soft chime", asset: "soft-chime.ogg", start: 0 });
    expect(parseAnimationDocument(JSON.parse(JSON.stringify(pop)))).toMatchObject({ ok: true });
  });
});
