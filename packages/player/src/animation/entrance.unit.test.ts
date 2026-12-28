/**
 * S-O03's "Where they enter from" on the Alerts widget: a play on the alerts lane comes in from the side
 * the widget says, the effects lane and a play that is already on screen do not, and a wrong value is
 * refused with words the Studio can show.
 */
import { ALERT_ENTRANCE_MS, ANIMATION_FEED_EVENTS } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { animationStage, parseAnimationStageProps } from "./stage-widget.js";
import { animationWidgetHarness, fakeAnimator } from "./testing.js";

function setup(props: Record<string, unknown>) {
  const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })]);
  h.place("alerts", "animation-stage", props);
  const play = (id: string, extra: Record<string, unknown> = {}) =>
    h.emit(ANIMATION_FEED_EVENTS.play, { id, animation: "marquee-follow", lane: props.lane ?? "alerts", variables: { user: "mossy_owl" }, ...extra });
  const shown = () => h.root("alerts").find("ss-anim");
  return { h, play, shown };
}

/** Lets a play that waits for its fonts start. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await Promise.resolve();
};

describe("where alerts enter from (S-O03)", () => {
  it("brings an alert in from the left for the entrance's time when the Alerts widget says Left", async () => {
    const { play, shown } = setup({ lane: "alerts", entrance: "left" });
    play("a");
    await settle();
    const [element] = shown();
    expect(element?.dataset.enter).toBe("left");
    expect(element?.style.getPropertyValue("--ss-anim-enter-ms")).toBe(`${ALERT_ENTRANCE_MS}ms`);
  });

  it("leaves the entrance to the animation by default, and on the effects lane", async () => {
    const plain = setup({ lane: "alerts" });
    plain.play("a");
    const effects = setup({ lane: "effects", entrance: "top" });
    effects.play("b");
    await settle();
    expect(plain.shown()[0]?.dataset.enter).toBeUndefined();
    expect(effects.shown()[0]?.dataset.enter).toBeUndefined();
  });

  it("does not bring in again a play carried on from another layout's page", async () => {
    const { play, shown } = setup({ lane: "alerts", entrance: "right" });
    play("a", { startAtMs: 1500 });
    await settle();
    expect(shown()[0]?.dataset.enter).toBeUndefined();
  });

  it("one that was ending as the scene changed is left out, so the next plays", async () => {
    const { play, shown } = setup({ lane: "alerts" });
    play("a", { startAtMs: 60_000 });
    play("b");
    await settle();
    expect(shown().map((e) => e.dataset.play)).toEqual(["b"]);
  });

  it.each([
    ["at its own length", null, 1500],
    ["held for longer, where its animation is over by itself", 20_000, 12_000],
    ["held for longer, on its way out", 20_000, 19_800],
    ["shorter than its animation", 3000, 2800],
  ])("one carried on %s ends when it would have, and the next plays then", async (_what, durationMs, startAtMs) => {
    const { h, play, shown } = setup({ lane: "alerts" });
    play("a", { startAtMs, ...(durationMs === null ? {} : { durationMs }) });
    play("b");
    await settle();
    const left = (durationMs ?? builtInLibrary().get("marquee-follow")!.durationMs) - startAtMs;
    h.timers.advance(left - 60);
    expect(shown().map((e) => e.dataset.play)).toEqual(["a"]);
    h.timers.advance(120);
    expect(shown().map((e) => e.dataset.play)).toEqual(["b"]);
  });

  it("follows a change of setting for the next alert", async () => {
    const { h, play, shown } = setup({ lane: "alerts", entrance: "left" });
    h.place("alerts", "animation-stage", { lane: "alerts", entrance: "top" });
    play("a");
    await settle();
    expect(shown()[0]?.dataset.enter).toBe("top");
  });

  it("refuses an entrance or a length the Studio does not offer, in plain words", () => {
    expect(parseAnimationStageProps({ lane: "alerts", entrance: "bottom" })).toEqual({
      ok: false,
      error: "where they enter from must be animation, left, right, top",
    });
    const long = parseAnimationStageProps({ lane: "alerts", durationMs: 120_000 });
    expect(long.ok).toBe(false);
    expect(parseAnimationStageProps({ lane: "alerts", durationMs: 9000, entrance: "left" })).toMatchObject({ ok: true, value: { entrance: "left" } });
  });
});
