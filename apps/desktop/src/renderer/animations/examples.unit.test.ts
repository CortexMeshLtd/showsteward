import { describe, expect, it } from "vitest";
import { animationVideos, checkAnimationHtml } from "@showsteward/protocol";
import { EXAMPLES, freeName, videoAnimation } from "./examples.js";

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

  it("has a GIF as a picture in its HTML", () => {
    const doc = videoAnimation("new-one", { id: `${"c".repeat(32)}.gif`, name: "wave.gif", kind: "animated-image", durationMs: null });
    expect(doc).toMatchObject({ kind: "html", name: "Wave", durationMs: 5000 });
    expect(doc.kind === "html" && checkAnimationHtml(doc).problems).toEqual([]);
  });
});

it("gives a new one a name of its own", () => {
  expect(freeName("My text pop", [])).toBe("My text pop");
  expect(freeName("My text pop", [{ name: "my text pop" }, { name: "My text pop 2" }])).toBe("My text pop 3");
});
