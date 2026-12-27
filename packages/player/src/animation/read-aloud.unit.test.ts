import { READ_ALOUD_FEED_EVENTS } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { READ_ALOUD_GRACE_MS } from "./read-aloud.js";
import { animationStage } from "./stage-widget.js";
import { animationWidgetHarness, fakeAnimator } from "./testing.js";

const asset = "tts-5b0e9c1e-8f8a-4a43-9d7e-0d6f2b7c1a11";

function setup() {
  const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })]);
  const at = (layer: number) => ({ x: 0, y: 0, width: 1920, height: 1080, layer, visible: true });
  h.host.apply([
    { id: "alerts", type: "animation-stage", props: { lane: "alerts" }, placement: at(10) },
    { id: "alerts-2", type: "animation-stage", props: { lane: "alerts" }, placement: at(12) },
    { id: "effects", type: "animation-stage", props: { lane: "effects" }, placement: at(11) },
  ]);
  /** The audio elements made for readings, newest last, and whether each still plays. */
  const readings = () =>
    h.doc.created.filter((e) => e.tagName === "audio") as unknown as { src: string; volume: number; paused: boolean; dispatch(type: string): void }[];
  return { h, readings };
}

describe("Read aloud on the overlay (decision record 40)", () => {
  it("plays the served reading once, on the first alerts stage only, at its volume, and ends when the file does", () => {
    const { h, readings } = setup();
    h.emit(READ_ALOUD_FEED_EVENTS.play, { id: "r1", asset, durationMs: 4000, volume: 0.6, test: false });
    expect(readings()).toHaveLength(1);
    const [one] = readings();
    expect([one!.src, one!.volume, one!.paused]).toEqual([`/assets/${asset}`, 0.6, false]);
    one!.dispatch("ended");
    expect(one!.paused).toBe(true);
    expect(h.timers.pending()).toBe(0);
  });

  it("plays on the page's hidden sounds stage when the layout's stages play only animations, as a real layout's do", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })]);
    const at = (layer: number, visible = true) => ({ x: 0, y: 0, width: visible ? 1920 : 1, height: visible ? 1080 : 1, layer, visible });
    h.host.apply([
      { id: "alert-animations", type: "animation-stage", props: { lane: "alerts", plays: "animations" }, placement: at(10) },
      { id: "effect-animations", type: "animation-stage", props: { lane: "effects", plays: "animations" }, placement: at(11) },
      { id: "alerts-sounds", type: "animation-stage", props: { lane: "alerts", plays: "sounds" }, placement: at(0, false) },
      { id: "effects-sounds", type: "animation-stage", props: { lane: "effects", plays: "sounds" }, placement: at(0, false) },
    ]);
    h.emit(READ_ALOUD_FEED_EVENTS.play, { id: "r1", asset, durationMs: 4000, volume: 0.6, test: true });
    expect(h.doc.created.filter((e) => e.tagName === "audio")).toHaveLength(1);
    expect(h.reports).toEqual([]);
  });

  it("stops on Skip for its id, ends at its time if the file never does, and ignores what the Core never sends", () => {
    const { h, readings } = setup();
    h.emit(READ_ALOUD_FEED_EVENTS.play, { id: "r1", asset, durationMs: 4000, volume: 1, test: false });
    h.emit(READ_ALOUD_FEED_EVENTS.stop, { id: "someone-else" });
    expect(readings()[0]!.paused).toBe(false);
    h.emit(READ_ALOUD_FEED_EVENTS.stop, { id: "r1" });
    expect(readings()[0]!.paused).toBe(true);

    h.emit(READ_ALOUD_FEED_EVENTS.play, { id: "r2", asset, durationMs: 4000, volume: 1, test: true });
    h.timers.advance(4000 + READ_ALOUD_GRACE_MS);
    expect(readings()[1]!.paused).toBe(true);

    h.emit(READ_ALOUD_FEED_EVENTS.play, { id: "r3", asset: "../../secret.wav", durationMs: 4000, volume: 1, test: false });
    expect(readings()).toHaveLength(2);
    expect(h.reports).toEqual([]);
  });
});
