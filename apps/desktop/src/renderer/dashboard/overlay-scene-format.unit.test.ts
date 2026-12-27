import { describe, expect, it } from "vitest";
import type { OverlayLayoutInfo, OverlayLayoutsState, OverlayScene } from "@showsteward/protocol";
import { inOrder, type WarningLook } from "../status/stream-warnings.js";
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
  it("says which source was taken out, or that the scene has no layout, with X-20's way to put it right", () => {
    const out = overlayWarning(state("BRB", { hasOverlay: false, holds: [] }, {}, takenOutOfBrb));
    expect(out).toMatchObject({
      code: "overlay-taken-out",
      tone: "warn",
      title: 'No overlay in "BRB", the scene on air',
      text: '"ShowSteward Overlay: Breaks" was taken out of it in OBS. Alerts are skipped until it is back.',
      action: "overlay-put-back",
      overlay: { kind: "taken-out", layout: { id: "breaks" }, scene: { name: "BRB", uuid: "u-BRB" } },
    });
    expect(overlayWarning(state("Chat with guests"))).toMatchObject({
      code: "overlay-none",
      title: 'No overlay in "Chat with guests", the scene on air',
      text: "It has no layout's source in OBS. Alerts are skipped while it is on air, and listed in Activity.",
      action: "overlay-give-layout",
      overlay: { kind: "no-overlay", scene: { name: "Chat with guests", uuid: "u-Chat with guests" } },
    });
    // It sits with the other warnings, before the music source's (D-18's order).
    const music = { code: "music-missing" } as WarningLook;
    expect(inOrder([music, out!]).map((w) => w.code)).toEqual(["overlay-taken-out", "music-missing"]);
  });

  it("says nothing when the scene on air shows its layout, was left without one, OBS is closed, or before the swap", () => {
    expect(overlayWarning(state("Gameplay"))).toBeNull();
    // Taken out of a scene that is not on air: that waits in Connections › OBS.
    expect(overlayWarning(state("Gameplay", {}, {}, takenOutOfBrb))).toBeNull();
    expect(overlayWarning(state("Chat with guests", { leftOut: true }))).toBeNull();
    expect(overlayWarning(state("Chat with guests", {}, { obsOpen: false }))).toBeNull();
    expect(overlayWarning(state("Chat with guests", {}, { perLayout: false }))).toBeNull();
    expect(overlayWarning(null)).toBeNull();
  });
});

describe("D-30: Not on stream", () => {
  it("names the scene on air when it has no layout's source, and carries X-20's problem for the button", () => {
    expect(noOverlayLook(state("Chat with guests"))).toEqual({
      title: "Not on stream: this scene has no overlay",
      text: "\"Chat with guests\" has no layout's source in OBS, so viewers can't see it.",
      problem: { kind: "no-overlay", key: "no-overlay|u-Chat with guests", scene: { name: "Chat with guests", uuid: "u-Chat with guests" } },
      scene: { name: "Chat with guests", uuid: "u-Chat with guests" },
    });
    expect(noOverlayLook(state("BRB", { hasOverlay: false, holds: [] }, {}, takenOutOfBrb))?.problem?.kind).toBe("taken-out");
    // Left without one on purpose: still not on stream, and still offered a layout.
    expect(noOverlayLook(state("Chat with guests", { leftOut: true }))).toMatchObject({ problem: null, scene: { name: "Chat with guests" } });
    expect(noOverlayLook(state("Gameplay"))).toBeNull();
    expect(noOverlayLook(state("Chat with guests", {}, { perLayout: false }))).toBeNull();
  });
});

describe("D-17: the OBS panel's sources line", () => {
  it("names the layout on air and adds Music when that is connected too", () => {
    expect(overlayLine(state("Gameplay"), "connected")).toEqual({ text: "Overlay (Gameplay) and Music connected", tone: "good" });
    expect(overlayLine(state("Gameplay"), "missing")).toEqual({ text: "Overlay (Gameplay) connected", tone: "good" });
    // Shown through a nested scene: that scene's place says whether it is hidden.
    const nested = state("Gameplay", { layout: null, holds: [], through: { layout: "breaks", via: "BRB" } });
    expect(overlayLine(nested, null)?.text).toBe("Overlay (Breaks) connected");
  });

  it("says what is wrong with it, and leaves the line from before the swap alone", () => {
    expect(overlayLine(state("BRB", { hasOverlay: false, holds: [] }, {}, takenOutOfBrb), null)).toEqual({
      text: '"ShowSteward Overlay: Breaks" is not in the scene on air',
      tone: "warn",
    });
    expect(overlayLine(state("Chat with guests"), null)).toEqual({ text: "No overlay in the scene on air", tone: "warn" });
    expect(overlayLine(state("BRB", {}, {}, { answering: false }), null)?.text).toBe("Overlay (Breaks) isn't answering");
    expect(overlayLine(state("BRB", {}, {}, { scenes: [placed("BRB", true)] }), null)?.text).toMatch(/^Overlay \(Breaks\) is hidden in this scene\./);
    expect(overlayLine(state("BRB", {}, {}, { muted: true }), null)?.text).toBe("Overlay (Breaks) is muted in OBS");
    expect(overlayLine(state("BRB", { hasOverlay: null }), null)?.tone).toBe("neutral");
    expect(overlayLine(null, null)?.text).toBe("Checking the overlay in OBS…");
    expect(overlayLine(state("Gameplay", {}, { perLayout: false }), "connected")).toBeNull();
  });
});
