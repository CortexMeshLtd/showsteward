import { describe, expect, it } from "vitest";
import { fakeFrames } from "../testing/fakes.js";
import { createFrameLoop } from "./frame-loop.js";

describe("frame loop", () => {
  it("requests no frame until something asks, and stops when the last demand goes", () => {
    const frames = fakeFrames();
    const loop = createFrameLoop(frames);
    expect(frames.requested).toBe(0);
    expect(loop.running()).toBe(false);

    const seen: number[] = [];
    const stopA = loop.demand((_, delta) => seen.push(delta));
    const stopB = loop.demand(() => {});
    expect(frames.pending()).toBe(1); // one loop, however many ask
    frames.frame(1000);
    frames.frame(1016);
    expect(seen).toEqual([0, 16]);
    expect(loop.fps()).toBe(2);

    stopA();
    expect(loop.running()).toBe(true);
    stopB();
    expect(loop.running()).toBe(false);
    expect(frames.pending()).toBe(0);
    expect(loop.fps()).toBe(0);

    loop.demand(() => {});
    expect(frames.pending()).toBe(1);
  });

  it("asks for one frame, not two, when a callback asks for frames of its own", () => {
    const frames = fakeFrames();
    const loop = createFrameLoop(frames);
    let more: (() => void) | null = null;
    loop.demand(() => (more ??= loop.demand(() => {})));
    frames.frame(0);
    expect(frames.pending()).toBe(1);
  });

  it("drops a callback that throws, reports it, and stops if nothing else wants frames", () => {
    const frames = fakeFrames();
    const loop = createFrameLoop(frames);
    const errors: unknown[] = [];
    loop.demand(
      () => {
        throw new Error("boom");
      },
      (e) => errors.push(e),
    );
    frames.frame(0);
    expect(errors).toHaveLength(1);
    expect(loop.running()).toBe(false);
    expect(frames.pending()).toBe(0);
  });
});
