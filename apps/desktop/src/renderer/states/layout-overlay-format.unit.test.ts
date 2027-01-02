import { describe, expect, it } from "vitest";
import type { OverlayLayoutInfo, OverlayLayoutObs, OverlayLayoutsState, OverlayScene } from "@showsteward/protocol";
import { layoutProblems, layoutsCheckLine, onAirSource, overlaySourceCount, putBackTarget } from "./layout-overlay-format.js";

const place = (name: string, uuid: string, how: "placed" | "hand" | "nested" = "placed", hidden = false) => ({ name, uuid, how, via: null, hidden });
const obs = (over: Partial<OverlayLayoutObs>): OverlayLayoutObs => ({
  source: null,
  size: { width: 1920, height: 1080 },
  scenes: [],
  takenOut: [],
  muted: false,
  answering: true,
  ...over,
});
const layout = (id: string, name: string, number: number, o: OverlayLayoutObs | null): OverlayLayoutInfo => ({
  id,
  name,
  number,
  address: `http://127.0.0.1:38951/overlay/${number}?key=${"k".repeat(43)}`,
  obs: o,
  widgets: 1,
  alerts: true,
  effects: true,
});
const scene = (name: string, uuid: string, layoutId: string | null, over: Partial<OverlayScene> = {}): OverlayScene => ({
  name,
  uuid,
  layout: layoutId,
  inObs: true,
  hasOverlay: layoutId !== null,
  onAir: false,
  holds: layoutId ? [layoutId] : [],
  through: null,
  leftOut: false,
  bothKept: false,
  ...over,
});

/** As S-05 and X-20 draw it: Breaks taken out of BRB, Just Chatting not answering, Chat with guests on air with none, and BRB holding Just Chatting's source by hand. */
function drawn(): OverlayLayoutsState {
  return {
    layouts: [
      layout("g", "Gameplay", 1, obs({ source: "ShowSteward Overlay: Gameplay", scenes: [place("Gameplay", "s1"), place("Starting Soon", "s2")] })),
      layout(
        "j",
        "Just Chatting",
        2,
        obs({
          source: "ShowSteward Overlay: Just Chatting",
          answering: false,
          scenes: [place("Just Chatting", "s3"), place("Webcam only", "s4", "hand"), place("BRB", "s5", "hand")],
        }),
      ),
      layout("b", "Breaks", 3, obs({ source: "ShowSteward Overlay: Breaks", takenOut: [{ name: "BRB", uuid: "s5", since: 1 }] })),
    ],
    defaultLayout: "g",
    showing: "g",
    hidden: false,
    scenes: [
      scene("Gameplay", "s1", "g"),
      scene("Starting Soon", "s2", "g"),
      scene("Just Chatting", "s3", "j"),
      scene("Webcam only", "s4", "j"),
      scene("BRB", "s5", "b", { holds: ["b", "j"] }),
      scene("Chat with guests", "s6", null, { onAir: true, hasOverlay: false }),
    ],
    obsOpen: true,
    address: "http://127.0.0.1:38951/overlay/",
    perLayout: true,
    swap: null,
  };
}

describe("X-20: a layout's overlay in OBS", () => {
  it("finds each variant once, in X-20's order, and nothing before the swap or with OBS closed", () => {
    const state = drawn();
    expect(layoutProblems(state).map((p) => p.key)).toEqual(["taken-out|b|s5", "not-answering|j", "no-overlay|s6", "two-layouts|s5|j"]);
    // "Leave it without" and "Keep both" are remembered, so those scenes are not asked about again.
    const answered = {
      ...state,
      scenes: state.scenes.map((s) => (s.uuid === "s6" ? { ...s, leftOut: true } : s.uuid === "s5" ? { ...s, bothKept: true } : s)),
    };
    expect(layoutProblems(answered).map((p) => p.kind)).toEqual(["taken-out", "not-answering"]);
    expect(layoutProblems({ ...state, perLayout: false })).toEqual([]);
    expect(layoutProblems({ ...state, obsOpen: false })).toEqual([]);
  });
});

describe("S-23, X-13 and X-19: naming the layout sources", () => {
  const healthy = (): OverlayLayoutsState => {
    const state = drawn();
    return {
      ...state,
      layouts: state.layouts.map((l) => ({ ...l, obs: obs({ source: `ShowSteward Overlay: ${l.name}`, scenes: [place(l.name, l.id)] }) })),
      scenes: state.scenes.filter((s) => s.uuid !== "s6").map((s) => ({ ...s, holds: s.layout ? [s.layout] : [], onAir: s.uuid === "s3" })),
    };
  };

  it("says every layout's source is loaded and answering, or names each problem", () => {
    expect(layoutsCheckLine(healthy())).toBe("A source for each of your 3 layouts, each loaded in its scenes and answering");
    expect(layoutsCheckLine(drawn())).toBe(
      `"ShowSteward Overlay: Breaks" isn't in BRB any more; "ShowSteward Overlay: Just Chatting" isn't answering; "Chat with guests" has no overlay; "BRB" has two layouts' sources`,
    );
    expect(layoutsCheckLine({ ...drawn(), perLayout: false })).toBeNull();
  });

  it("names the source on air, counts the sources an address change updates, and sends Put it back to the right place", () => {
    expect(onAirSource(healthy())).toBe("ShowSteward Overlay: Just Chatting");
    expect(onAirSource({ ...healthy(), perLayout: false })).toBe("ShowSteward Overlay");
    expect(overlaySourceCount(drawn())).toBe(3);
    expect(overlaySourceCount({ ...drawn(), layouts: drawn().layouts.map((l) => ({ ...l, obs: null })) })).toBe(3);
    expect(overlaySourceCount({ ...drawn(), perLayout: false })).toBe(1);
    // The scene on air has no overlay: X-20's third variant; a healthy one goes to the OBS connection.
    expect(putBackTarget(drawn())).toMatchObject({ kind: "no-overlay", scene: { name: "Chat with guests" } });
    expect(putBackTarget(healthy())).toBe("obs");
    const brbOnAir = { ...drawn(), scenes: drawn().scenes.map((s) => ({ ...s, onAir: s.uuid === "s5" })) };
    expect(putBackTarget(brbOnAir)).toMatchObject({ kind: "taken-out", layout: { name: "Breaks" } });
  });
});
