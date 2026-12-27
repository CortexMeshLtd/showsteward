import { builtInAnimation, type AnimationPlayPayload, type PlayerTheme, type PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  alertsPreviewState,
  alertsSettingsOf,
  ENTRANCE_CHOICES,
  isAlertsStage,
  lengthHelp,
  previewWords,
  samplePlay,
  secondsWords,
} from "./alerts-widget-format.js";

const stage = (props: Record<string, unknown>): PlayerWidget => ({
  id: "alert-animations",
  type: "animation-stage",
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  layer: 10,
  visible: true,
  props,
});

describe("the Alerts widget's page (S-O03)", () => {
  it("is the alerts lane's stage only, not the effects'", () => {
    expect(isAlertsStage(stage({ lane: "alerts" }))).toBe(true);
    expect(isAlertsStage(stage({}))).toBe(true);
    expect(isAlertsStage(stage({ lane: "effects" }))).toBe(false);
  });

  it("offers the four entrances in order, with the mock-up's plain words", () => {
    expect(ENTRANCE_CHOICES.map((c) => c.label)).toEqual(["As the animation", "Left", "Right", "Top"]);
  });

  it("plays a sample in the theme's set for this layout's time, or for the animation's own length", () => {
    const own = builtInAnimation("neon-follow")!.durationMs;
    const timed = samplePlay("neon", { durationMs: 9000, entrance: "left" }, 5);
    expect(timed.event.payload).toMatchObject({ animation: "neon-follow", lane: "alerts", durationMs: 9000, variables: { user: "mossy_owl" } });
    expect(timed.lengthMs).toBe(9000);
    const plain = samplePlay("neon", { durationMs: null, entrance: "animation" }, 5);
    expect((plain.event.payload as AnimationPlayPayload).durationMs).toBeNull();
    expect(plain.lengthMs).toBe(own);
    // A new id each time, so the preview can take the last one off.
    expect((timed.event.payload as AnimationPlayPayload).id).not.toBe((plain.event.payload as AnimationPlayPayload).id);
  });

  it("says what the sample does, and what the length setting means", () => {
    expect(previewWords({ durationMs: 9000, entrance: "left" }, 9000)).toBe(
      "A sample follow alert: it comes in from the left and stays 9 seconds. Only you see the preview.",
    );
    expect(previewWords({ durationMs: null, entrance: "animation" }, 6000)).toBe(
      "A sample follow alert: it comes in its animation's own way and stays 6 seconds, as long as its animation. Only you see the preview.",
    );
    expect(lengthHelp({ durationMs: 9000, entrance: "animation" })).toMatch(/keeps it$/);
    expect([secondsWords(1000), secondsWords(2500), secondsWords(60_000)]).toEqual(["1 second", "2.5 seconds", "60 seconds"]);
  });

  it("shows the widget at its place on the layout's canvas, in the theme's look, with its own settings", () => {
    const theme = { look: "cosy", accent: null, font: "theme" } as unknown as PlayerTheme;
    const state = alertsPreviewState(stage({ lane: "alerts", durationMs: 4000, entrance: "top" }), theme, { width: 1280, height: 720 });
    expect(state.layout.canvas).toEqual({ width: 1280, height: 720 });
    expect(state.layout.widgets[0]).toMatchObject({ props: { lane: "alerts", durationMs: 4000, entrance: "top" }, live: { look: "cosy" } });
    expect(alertsSettingsOf(state.layout.widgets[0]!)).toEqual({ durationMs: 4000, entrance: "top" });
  });
});
