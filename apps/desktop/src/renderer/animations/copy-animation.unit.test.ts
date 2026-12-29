import { describe, expect, it } from "vitest";
import { animationSounds, BUILT_IN_ANIMATIONS, parseAnimationDocument, type AnimationDocument } from "@showsteward/protocol";
import { withBuiltInSound } from "./copy-animation.js";

const doc = (id: string): AnimationDocument => {
  const parsed = parseAnimationDocument({
    format: "showsteward-animation",
    version: 3,
    kind: "html",
    id,
    name: "One",
    stage: { width: 1920, height: 1080 },
    durationMs: 3000,
    html: "<p>Hello</p>",
    css: "",
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

describe("a copy of one that comes with ShowSteward", () => {
  it("has the sound that comes with it, once, as loud as it was", () => {
    const { id, sound } = BUILT_IN_ANIMATIONS.find((a) => a.sound !== null)!;
    const copy = withBuiltInSound(doc(id), 0.4);
    expect(animationSounds(copy)).toMatchObject([{ name: sound, volume: 0.4 }]);
    expect(withBuiltInSound(copy)).toBe(copy);
  });

  it("stays as it is when it has none", () => {
    const own = doc("somebody-elses");
    expect(withBuiltInSound(own)).toBe(own);
  });
});
