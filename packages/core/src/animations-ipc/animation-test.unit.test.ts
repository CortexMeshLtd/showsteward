import { ANIMATION_FORMAT, ANIMATION_VERSION, fail, ok, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { IpcMethodError } from "../ipc/index.js";
import { ANIMATION_HOLD_MAX_MS, createHeldPlays } from "../overlay/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createAnimationTestHandler } from "./animation-test.js";

const raw = {
  format: ANIMATION_FORMAT,
  version: ANIMATION_VERSION,
  id: "my-card",
  name: "My card",
  stage: { width: 1920, height: 1080 },
  durationMs: 3000,
  samples: { user: "mossy_owl" },
  layers: [{ type: "text", id: "big-line", name: "Name", width: 800, height: 120, text: "{user}" }],
};
/** S-A02's Lower third: held at its exit marker until it is hidden. */
const third = { ...raw, id: "my-third", durationMs: 6000, untilHidden: true, markers: [{ name: "exit", t: 5500 }] };

describe("animations.test (S-A12 Send to OBS as a test) and animations.hide", () => {
  it("plays the document once as a test and says how many overlay pages got it", async () => {
    const sent: StreamEvent[] = [];
    const handler = createAnimationTestHandler({ publish: (e) => (sent.push(e), ok(2)), newId: () => "play-1", now: () => 5, held: createHeldPlays() })[
      "animations.test"
    ];
    await expect(Promise.resolve(handler({ document: raw, variables: { user: "Bo" } }))).resolves.toEqual({
      id: "play-1",
      lengthMs: 3000,
      pages: 2,
      holds: false,
    });
    expect(sent[0]?.payload).toMatchObject({ document: { id: "my-card" }, first: true, test: true, lane: "alerts", variables: { user: "Bo" }, tag: null });
    // S-O04 "Name tag": the play names who started it, on the effects stage.
    const tag = { kind: "command", name: "tin_can_tom", what: "!hype" } as const;
    await Promise.resolve(handler({ document: raw, lane: "effects", tag }));
    expect(sent[1]?.payload).toMatchObject({ lane: "effects", tag });
    // No overlay server, or no page open: nothing showed, and the result says so.
    const none = createAnimationTestHandler({ publish: () => undefined, newId: () => "play-2", now: () => 5, held: createHeldPlays() })["animations.test"];
    await expect(Promise.resolve(none({ document: raw }))).resolves.toMatchObject({ pages: 0 });
  });

  it("holds one that stays until hidden like the real thing, until animations.hide or an hour", async () => {
    const time = createFakeTime();
    const sent: StreamEvent[] = [];
    let n = 0;
    const held = createHeldPlays();
    const handlers = createAnimationTestHandler({
      publish: (e) => (sent.push(e), ok(1)),
      newId: () => `id-${++n}`,
      now: () => 5,
      held,
      schedule: time.schedule,
    });
    const hides = () => sent.filter((e) => e.type === "overlay.animation.hide").map((e) => e.payload);
    const test = await Promise.resolve(handlers["animations.test"]({ document: third }));
    expect(test).toMatchObject({ holds: true, lengthMs: 6000 });
    expect(sent[0]?.payload).toMatchObject({ id: test.id, durationMs: null, test: true });
    await time.advance(60_000);
    expect(hides()).toEqual([]); // long past its 6 s, still on screen
    // The same hide as a rule's: a play from a rule of the same animation leaves too.
    const fromRule = held.add("my-third", "alerts");
    expect(await Promise.resolve(handlers["animations.hide"]({ id: "my-third" }))).toEqual({ hidden: 2 });
    expect(hides()).toEqual([{ id: test.id }]);
    expect(fromRule.hidden.aborted).toBe(true);
    fromRule.remove();
    expect(await Promise.resolve(handlers["animations.hide"]({ id: "my-third" }))).toEqual({ hidden: 0 });

    // Left alone, it leaves by itself after an hour.
    const later = await Promise.resolve(handlers["animations.test"]({ document: third }));
    await time.advance(ANIMATION_HOLD_MAX_MS - 1);
    expect(hides()).toEqual([{ id: test.id }]);
    await time.advance(1);
    expect(hides()).toEqual([{ id: test.id }, { id: later.id }]);
    expect(held.list()).toEqual([]);
  });

  it("refuses a broken document or a refused send as bad_request, in plain words", () => {
    const handler = createAnimationTestHandler({ publish: () => fail("too big"), newId: () => "x", now: () => 5, held: createHeldPlays() })["animations.test"];
    for (const document of [{ ...raw, durationMs: -1 }, raw]) {
      let error: unknown;
      try {
        void handler({ document });
      } catch (err) {
        error = err;
      }
      expect(error).toBeInstanceOf(IpcMethodError);
      expect((error as IpcMethodError).code).toBe("bad_request");
    }
  });
});
