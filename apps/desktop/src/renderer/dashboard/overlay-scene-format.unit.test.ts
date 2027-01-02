import { describe, expect, it } from "vitest";
import type { OverlayLayoutInfo, OverlayLayoutsState, OverlayScene } from "@showsteward/protocol";
import { noOverlayLook, overlayLine, overlayWarning } from "./overlay-scene-format.js";

const layout = (id: string, name: string, obs: Partial<NonNullable<OverlayLayoutInfo["obs"]>> = {}): OverlayLayoutInfo => ({
  id,
  name,
  number: 1,
  address: null,
  widgets: 1,
  alerts: true,
  effects: true,
  obs: { source: `ShowSteward Overlay: ${name}`, size: null, scenes: [], takenOut: [], muted: false, answering: true, ...obs },
});
const scene = (name: string, over: Partial<OverlayScene> = {}): OverlayScene => ({
  name,
  uuid: `u-${name}`,
  layout: null,
  inObs: true,
  hasOverlay: true,
  onAir: false,
  holds: [],
  through: null,
  leftOut: false,
  bothKept: false,
  ...over,
});
const placed = (name: string, hidden = false) => ({ name, uuid: `u-${name}`, how: "placed" as const, via: null, hidden });

/** Gameplay on Gameplay, Breaks on BRB; `onAir` names the scene on air, `change` alters it. */
function state(
  onAir: string,
  change: Partial<OverlayScene> = {},
  over: Partial<OverlayLayoutsState> = {},
  breaks: Partial<NonNullable<OverlayLayoutInfo["obs"]>> = {},
): OverlayLayoutsState {
  const scenes = [
    scene("Gameplay", { layout: "game", holds: ["game"] }),
    scene("BRB", { layout: "breaks", holds: ["breaks"] }),
    scene("Chat with guests", { hasOverlay: false }),
  ].map((s) => (s.name === onAir ? { ...s, onAir: true, ...change } : s));
  return {
    layouts: [layout("game", "Gameplay", { scenes: [placed("Gameplay")] }), layout("breaks", "Breaks", { scenes: [placed("BRB")], ...breaks })],
    defaultLayout: "game",
    showing: "game",
    hidden: false,
    scenes,
    obsOpen: true,
    address: null,
    perLayout: true,
    swap: null,
    ...over,
  };
}
const takenOutOfBrb = { scenes: [], takenOut: [{ name: "BRB", uuid: "u-BRB", since: 1 }] };

describe("D-18: no overlay in the scene on air", () => {
  it("says nothing when the scene on air was left without one, OBS is closed, or before the swap", () => {
    // Taken out of a scene that is not on air: that waits in Connections › OBS.
    expect(overlayWarning(state("Gameplay", {}, {}, takenOutOfBrb))).toBeNull();
    expect(overlayWarning(state("Chat with guests", { leftOut: true }))).toBeNull();
    expect(overlayWarning(state("Chat with guests", {}, { obsOpen: false }))).toBeNull();
    expect(overlayWarning(state("Chat with guests", {}, { perLayout: false }))).toBeNull();
    expect(overlayWarning(null)).toBeNull();
  });
});

it("a source taken out of the scene on air is offered back", () => {
  expect(overlayWarning(state("BRB", { hasOverlay: false, holds: [] }, {}, takenOutOfBrb))).toMatchObject({
    code: "overlay-taken-out",
    action: "overlay-put-back",
  });
});

describe("a scene on air with no layout of its own", () => {
  it("is offered one, not a source to put back", () => {
    expect(overlayWarning(state("Chat with guests"))).toMatchObject({
      text: "It has no layout's source in OBS. Alerts are skipped while it is on air, and listed in Activity.",
      action: "overlay-give-layout",
    });
  });

  it("is still said to hide a message put on stream when it was left without one, and has the button when it wasn't", () => {
    expect(noOverlayLook(state("Chat with guests", { leftOut: true }))).toMatchObject({ problem: null, scene: { name: "Chat with guests" } });
    expect(noOverlayLook(state("BRB", { hasOverlay: false, holds: [] }, {}, takenOutOfBrb))?.problem?.kind).toBe("taken-out");
  });
});

describe("D-17: the OBS panel's sources line", () => {
  it("names the layout shown through a scene inside the one on air", () => {
    // Shown through a nested scene: that scene's place says whether it is hidden.
    const nested = state("Gameplay", { layout: null, holds: [], through: { layout: "breaks", via: "BRB" } });
    expect(overlayLine(nested, null)?.text).toBe("Overlay (Breaks) connected");
  });

  it("says what is wrong with it, and leaves the line from before the swap alone", () => {
    expect(overlayLine(state("BRB", { hasOverlay: false, holds: [] }, {}, takenOutOfBrb), null)).toEqual({
      text: '"ShowSteward Overlay: Breaks" is not in the scene on air',
      tone: "warn",
    });
    expect(overlayLine(state("BRB", {}, {}, { answering: false }), null)?.text).toBe("Overlay (Breaks) isn't answering");
    expect(overlayLine(state("BRB", {}, {}, { muted: true }), null)?.text).toBe("Overlay (Breaks) is muted in OBS");
    expect(overlayLine(state("BRB", { hasOverlay: null }), null)?.tone).toBe("neutral");
    expect(overlayLine(null, null)?.text).toBe("Checking the overlay in OBS…");
    expect(overlayLine(state("Gameplay", {}, { perLayout: false }), "connected")).toBeNull();
  });
});
