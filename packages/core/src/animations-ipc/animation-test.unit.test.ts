import { ANIMATION_FORMAT, ANIMATION_VERSION, ok, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createHeldPlays } from "../overlay/index.js";
import { createAnimationTestHandler } from "./animation-test.js";

const raw = {
  format: ANIMATION_FORMAT,
  version: ANIMATION_VERSION,
  id: "my-card",
  name: "My card",
  stage: { width: 1920, height: 1080 },
  durationMs: 3000,
  samples: { user: "mossy_owl" },
  kind: "html" as const,
  html: "<p>{user}</p>",
  css: "",
};

describe("animations.test (S-A12 Send to OBS as a test) and animations.hide", () => {
  it("shows an amount and a message where the animation asks for them, though it has no samples of its own for those", async () => {
    const sent: StreamEvent[] = [];
    const handler = createAnimationTestHandler({ publish: (e) => (sent.push(e), ok(1)), newId: () => "play-1", now: () => 5, held: createHeldPlays() })[
      "animations.test"
    ];
    await Promise.resolve(handler({ document: { ...raw, html: "<p>{user} gave {amount}: {message}</p>", samples: { user: "mossy_owl", message: "Hello" } } }));
    expect(sent[0]?.payload).toMatchObject({ variables: { user: "mossy_owl", amount: "£5.00", message: "Hello" } });
    // Where it plays, its name tag and the words typed for it go with it.
    const asked = { lane: "effects", variables: { user: "Bo" }, tag: { kind: "command", name: "Bo", what: "!hype" } } as const;
    await Promise.resolve(handler({ document: raw, ...asked }));
    expect(sent[1]?.payload).toMatchObject(asked);
  });
});
