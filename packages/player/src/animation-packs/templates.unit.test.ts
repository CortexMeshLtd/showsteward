import { ANIMATION_TEMPLATES, animationSounds, checkAnimationHtml, parseAnimationDocument, readAnimationTags, TEMPLATE_STAGES } from "@showsteward/protocol";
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
        expect(parseAnimationDocument(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, value: doc });
        expect(doc).toMatchObject({ id: `my-${template.key}`, name: template.defaultName, group: "mine", stage });
        expect(doc.durationMs).toBe(template.durationMs ?? 7300);
        expect(doc.leavesAt !== null).toBe(template.key !== "blank");
        // "Stays on screen until you hide it" is the Lower third's alone.
        expect(doc.untilHidden).toBe(template.key === "lower-third");
        if (doc.kind === "video") {
          expect([template.key, doc.video.asset]).toEqual(["video-with-sound", asset]);
          continue;
        }
        expect(checkAnimationHtml(doc).problems).toEqual([]);
        if (template.gets.some((g) => g.text.includes("{user}"))) expect(doc.html).toContain("{user}");
        if (asset) expect(doc.html).toContain(asset);
        if (template.key === "full-screen-celebration") expect(readAnimationTags(doc.html).effects).toMatchObject([{ kind: "confetti", count: 220 }]);
      }
    }
    expect(() => templateDocument("image-drop-in", { id: "x", name: "X", stage: TEMPLATE_STAGES[0] })).toThrow("needs a picture");
    expect([videoTemplateLength(null), videoTemplateLength(200), videoTemplateLength(4_000_000)]).toEqual([5000, 1000, 60_000]);
    // Text pop's "Soft chime": the built-in sound the window found in the media library, from the start.
    const pop = templateDocument("text-pop", { id: "pop", name: "Pop", stage: TEMPLATE_STAGES[0], sound: "soft-chime.ogg" });
    expect(animationSounds(pop)).toMatchObject([{ asset: "soft-chime.ogg", at: 0, volume: 0.7 }]);
  });
});
