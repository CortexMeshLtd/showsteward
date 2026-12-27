import { describe, expect, it } from "vitest";
import type { OverlayLayoutInfo, OverlayLayoutObs, OverlayLayoutsState, OverlayScene } from "@showsteward/protocol";
import {
  fixDoneWords,
  layoutProblems,
  layoutsCheckLine,
  noOverlayLine,
  onAirSource,
  overlaySourceCount,
  problemWords,
  putBackTarget,
  sourceRows,
  sourcesChip,
  takeOutLabel,
} from "./layout-overlay-format.js";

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

  it("words each variant as drawn, naming the layout's source and the scene", () => {
    const state = drawn();
    const [takenOut, notAnswering, noOverlay, two] = layoutProblems(state).map((p) => problemWords(state, p));
    expect(takenOut).toEqual({
      title: `"ShowSteward Overlay: Breaks" isn't in BRB any more`,
      text: "It was taken out of the scene in OBS. While BRB is on air there is no overlay there: nothing is drawn, and alerts are skipped and listed in Activity.",
      works: ["Gameplay"],
      note: `"Put it back" adds the same source to BRB, on top and the size of your canvas. Nothing else in the scene is moved.`,
      details: null,
    });
    expect(notAnswering?.title).toBe(`"ShowSteward Overlay: Just Chatting" isn't answering`);
    expect(notAnswering?.text).toBe(
      "The source is in Just Chatting, Webcam only and BRB, but its page hasn't loaded in OBS. Reloading it usually clears this.",
    );
    expect(notAnswering?.details).toBe(
      `Browser source "ShowSteward Overlay: Just Chatting" (127.0.0.1:38951/overlay/2) · in 3 scenes · no hello from its page`,
    );
    expect(noOverlay?.title).toBe(`"Chat with guests" has no overlay`);
    expect(two?.text).toBe(
      `Breaks, its layout, and "ShowSteward Overlay: Just Chatting", which was added by hand. Both draw on stream; alerts play only on Breaks.`,
    );
    // A name ending in s takes an apostrophe only.
    expect([takeOutLabel({ name: "Breaks" }), takeOutLabel({ name: "Main" })]).toEqual(["Take Breaks' out", "Take Main's out"]);
    expect(fixDoneWords.takenOut("Breaks", "BRB")).toBe("Breaks' source taken out of BRB");
  });
});

describe("S-05: a source for each layout", () => {
  it("lists each layout's scenes, with what it does about a hidden or taken-out one, and counts what to put right", () => {
    const state = drawn();
    const rows = sourceRows(state);
    expect(rows.map((r) => [r.name, r.isDefault])).toEqual([
      ["ShowSteward Overlay: Gameplay", true],
      ["ShowSteward Overlay: Just Chatting", false],
      ["ShowSteward Overlay: Breaks", false],
    ]);
    expect(rows[1]?.chips.map((c) => c.label)).toEqual(["Just Chatting", "Webcam only · added by you", "BRB · added by you"]);
    expect(rows[2]?.chips.map((c) => [c.label, c.fix])).toEqual([["Not in BRB", "put-back"]]);
    const hidden = {
      ...state,
      layouts: state.layouts.map((l) => (l.id === "g" ? { ...l, obs: obs({ scenes: [place("Gameplay", "s1", "placed", true)] }) } : l)),
    };
    expect(sourceRows(hidden)[0]?.chips.map((c) => [c.label, c.fix])).toEqual([["Hidden in Gameplay", "show"]]);
    // Four X-20 problems and the one hidden scene.
    expect(sourcesChip(hidden)).toEqual({ tone: "warn", label: "5 to put right" });
    expect(sourcesChip({ ...state, obsOpen: false })).toEqual({ tone: "neutral", label: "OBS not connected" });
    expect(noOverlayLine(state)).toBe("Which scenes show which layout is chosen in Overlay layouts. A scene with no overlay: Chat with guests.");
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
