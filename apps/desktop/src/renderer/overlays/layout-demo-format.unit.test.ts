import { LAYOUT_DEMO_WAITS, type LayoutDemoState } from "@showsteward/protocol";
import { expect, it } from "vitest";
import { layoutDemoTip } from "./layout-demo-format.js";

const demo = (over: Partial<LayoutDemoState> = {}): LayoutDemoState => ({ on: true, playing: "main", scene: "Gameplay", why: null, ...over });

it("says where it plays, and that it stops by itself", () => {
  expect(layoutDemoTip(demo())).toBe(
    'Playing in OBS now, in "Gameplay". Made-up alerts and chat, without sound. It stops when you leave this page, stream or record.',
  );
  expect(layoutDemoTip(demo({ scene: null }))).toContain("the scene OBS is on doesn't have this layout");
});

it("switched off, or not known yet, says what it does and never that it plays", () => {
  for (const state of [null, demo({ on: false, playing: null, scene: null })]) {
    expect(layoutDemoTip(state)).toContain("OBS goes to a scene that has it, and back when you leave.");
    expect(layoutDemoTip(state)).not.toMatch(/playing/i);
  }
});

it("has its own words for each reason it doesn't play", () => {
  const said = LAYOUT_DEMO_WAITS.map((why) => layoutDemoTip(demo({ why, scene: null, playing: why === "no-scene" ? "main" : null })));
  expect(new Set(said).size).toBe(LAYOUT_DEMO_WAITS.length);
  expect(said[LAYOUT_DEMO_WAITS.indexOf("recording")]).toContain("OBS is recording");
});
