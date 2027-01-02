import { describe, expect, it } from "vitest";
import { animationVideos, checkAnimationHtml } from "@showsteward/protocol";
import { EXAMPLES, videoAnimation } from "./examples.js";

const PICTURE = `${"a".repeat(32)}.png`;

describe("the examples a new animation starts from", () => {
  it("work as they are, with nothing for the checks to say", () => {
    for (const { key, name, make } of EXAMPLES) {
      const doc = make("new-one", name, PICTURE);
      expect(doc.kind, key).toBe("html");
      if (doc.kind === "html") expect(checkAnimationHtml(doc).problems, key).toEqual([]);
      expect(doc.leavesAt, key).toBeLessThan(doc.durationMs);
    }
  });
});

describe("one made from a file", () => {
  const file = { id: `${"b".repeat(32)}.webm`, name: "party-parrot.webm", kind: "video" as const, durationMs: 90_000 };

  it("plays the video over the whole screen for as long as an animation can be", () => {
    const doc = videoAnimation("new-one", file);
    expect(doc).toMatchObject({ kind: "video", name: "Party parrot", durationMs: 60_000, video: { box: null } });
    expect(animationVideos(doc)).toMatchObject([{ asset: file.id }]);
  });
});
