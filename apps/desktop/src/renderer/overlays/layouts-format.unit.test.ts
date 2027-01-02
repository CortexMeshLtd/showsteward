import { describe, expect, it } from "vitest";
import type { OverlayLayoutsState, OverlayScene, PlayerWidget } from "@showsteward/protocol";
import {
  asGroup,
  copyRows,
  layoutRoute,
  layoutRouteOf,
  layoutWith,
  newLayoutStart,
  openLayout,
  routedWidget,
  saveScenesLabel,
  sceneKey,
  sceneRows,
  scenesToSave,
  showingNow,
  showingWords,
  othersWithWords,
} from "./layouts-format.js";

const scene = (name: string, layout: string | null, more: Partial<OverlayScene> = {}): OverlayScene => ({
  name,
  uuid: `u-${name}`,
  layout,
  inObs: true,
  hasOverlay: true,
  onAir: false,
  holds: layout ? [layout] : [],
  through: null,
  leftOut: false,
  bothKept: false,
  ...more,
});
const widget = (id: string, type: string, props: PlayerWidget["props"] = {}): PlayerWidget => ({
  id,
  type,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  layer: 1,
  visible: true,
  props,
});
const info = (id: string, name: string): OverlayLayoutsState["layouts"][number] => ({
  id,
  name,
  number: 1,
  address: null,
  obs: null,
  widgets: 1,
  alerts: true,
  effects: true,
});

const STATE: OverlayLayoutsState = {
  layouts: [info("main", "Gameplay"), info("chatting", "Just Chatting"), info("brb", "Breaks")],
  defaultLayout: "main",
  showing: "main",
  hidden: false,
  scenes: [
    scene("Gameplay", "main", { onAir: true }),
    scene("Starting Soon", null),
    scene("Ending", null),
    scene("Just Chatting", "chatting"),
    scene("Webcam only", "chatting"),
    scene("BRB", "brb"),
  ],
  obsOpen: true,
  address: null,
  perLayout: false,
  swap: null,
};

describe("a layout's tab and the line under the canvas", () => {
  it("never say a layout shows when viewers do not see it", () => {
    const words = (state: OverlayLayoutsState, id: string): string =>
      Object.values(showingWords(state, id, [widget("alerts", "animation-stage", { lane: "alerts" })])).join("");
    expect(words(STATE, "main")).toBe("Showing in OBS now, so changes appear straight away.");
    expect(words(STATE, "chatting")).toBe("Not showing at the moment. It shows when you switch to Just Chatting or Webcam only.");
    const shut = { ...STATE, obsOpen: false };
    expect(showingNow(shut)).toBeNull();
    expect(words(shut, "main")).toMatch(/^OBS isn't open\./);
    const without = { ...STATE, scenes: [scene("Gameplay", "main", { onAir: true, hasOverlay: false })] };
    expect(showingNow(without)).toBeNull();
    expect(words(without, "main")).toContain("The overlay isn't in Gameplay");
    expect(words({ ...STATE, hidden: true }, "main")).toBe("Hidden at the moment. A command or a rule hid the whole overlay.");
    expect(words({ ...STATE, hidden: true }, "chatting")).toContain("Not showing at the moment.");
    // Decision 77: layouts of a group that isn't in use, whatever scene is on air.
    const other = { ...STATE, offStream: true };
    expect(showingNow(other)).toBeNull();
    expect(words(other, "main")).toBe("Not on stream. It shows when you pick a game that uses these layouts.");
  });

  it("know which scenes of a group not in use are without its source, which the Core only says for the one in use (decision 77)", () => {
    const obs = { source: "ShowSteward Overlay: Blocks: Main", size: null, scenes: [], takenOut: [], muted: false, answering: true };
    const now = {
      ...STATE,
      perLayout: true,
      group: "g1",
      layouts: [{ ...info("b1", "Main"), obs }],
      scenes: [scene("Gameplay", "b1"), scene("BRB", "b1", { holds: [] }), scene("Ending", "b1", { holds: [], through: { layout: "b1", via: "Frame" } })],
    };
    const all = { groups: [{ id: "g1", name: "Blocks" }] } as never;
    const off = asGroup(now, all, true);
    expect(off).toMatchObject({ groupName: "Blocks", offStream: true });
    expect(off.layouts[0]!.obs!.takenOut).toEqual([{ name: "BRB", uuid: "u-BRB", since: null }]);
    expect(asGroup(now, all, false).layouts[0]!.obs!.takenOut).toEqual([]);
    // None of it is in OBS (a new PC): it isn't taken out, there is nothing yet.
    expect(asGroup({ ...now, layouts: [{ ...info("b1", "Main"), obs: { ...obs, source: null } }] }, all, true).layouts[0]!.obs!.takenOut).toEqual([]);
  });
});

it("keeps the layout being edited, and falls back to the default when it has gone", () => {
  expect(openLayout({ ...STATE, showing: "brb" }, null)).toBe("brb");
  expect(openLayout({ ...STATE, showing: "brb" }, "chatting")).toBe("chatting");
  expect(openLayout({ ...STATE, showing: "brb" }, "deleted")).toBe("main");
});

describe("a new layout", () => {
  it("offers the first scene with no layout of its own whose name is free, ticked", () => {
    expect(newLayoutStart(STATE)).toEqual({ name: "Starting Soon", scene: "u-Starting Soon" });
    expect(newLayoutStart({ ...STATE, scenes: [scene("breaks", null), scene("Ending", null)] }).name).toBe("Ending");
    expect(newLayoutStart({ ...STATE, scenes: [] })).toEqual({ name: "Layout 4", scene: null });
  });
});

describe("choosing scenes", () => {
  it("keeps a scene that is missing from OBS when the rest is saved", () => {
    const state = {
      ...STATE,
      scenes: [scene("Just Chatting", "chatting"), scene("Webcam only", "chatting", { inObs: false }), scene("Old", "brb", { inObs: false })],
    };
    const rows = sceneRows(state, "chatting", new Map());
    expect(rows.map((r) => [r.scene.name, r.gone])).toEqual([
      ["Just Chatting", false],
      ["Webcam only", true],
    ]);
    expect(scenesToSave(state, "chatting", new Map([["u-Just Chatting", false]]))).toEqual([{ name: "Webcam only", uuid: "u-Webcam only" }]);
  });

  it("follows a scene that is renamed in OBS while it is ticked", () => {
    const ticks = new Map([[sceneKey(STATE.scenes[5]!), true]]);
    const renamed = { ...STATE, scenes: STATE.scenes.map((s) => (s.name === "BRB" ? { ...s, name: "Back soon" } : s)) };
    expect(scenesToSave(renamed, "chatting", ticks)).toContainEqual({ name: "Back soon", uuid: "u-BRB" });
  });
});

describe("one widget in several layouts", () => {
  const contents = new Map([
    ["main", [widget("chat", "chat"), widget("c1", "counter", { counter: "deaths" }), widget("fx", "animation-stage", { lane: "effects" })]],
    ["chatting", [widget("chat2", "chat"), widget("chat", "chat"), widget("c9", "counter", { counter: "wins" })]],
    ["brb", []],
  ]);

  it("matches by kind, the very same one first, and a counter only with its own counter", () => {
    const rows = copyRows(STATE, "main", contents.get("main")![0]!, contents);
    expect(rows.map((r) => [r.name, r.words, r.there.map((w) => w.id)])).toEqual([
      ["Just Chatting", "Has 2 of these: pick the one to change", ["chat", "chat2"]],
      ["Breaks", "Has no Chat: it will be added", []],
    ]);
    expect(copyRows(STATE, "main", contents.get("main")![1]!, contents)[0]!.there).toEqual([]);
  });

  it("a widget's settings say who else has one, and a link that names no layout finds one that has it", () => {
    const [chat, counter] = contents.get("main")!;
    expect(othersWithWords(STATE, "main", chat!, contents)).toBe("Just Chatting has its own Chat.");
    expect(othersWithWords(STATE, "brb", chat!, contents)).toBe("Gameplay and Just Chatting have their own Chat.");
    expect(othersWithWords(STATE, "main", counter!, contents)).toBe("No other layout has Counter.");
    const has = (type: string) => (ws: readonly PlayerWidget[]) => ws.some((w) => w.type === type);
    expect(layoutWith({ ...STATE, showing: "chatting" }, contents, has("chat"))).toBe("chatting");
    expect(layoutWith({ ...STATE, showing: "brb" }, contents, has("chat"))).toBe("main");
    expect(layoutWith(STATE, contents, has("poll"))).toBeNull();
  });
});

it("reads back every route it writes into the editor", () => {
  const all = [{}, { layout: "brb" }, { layout: "brb", widget: "chat" }, { widget: "chat-highlight" }, { counter: "deaths" }];
  expect(all.map((to) => layoutRoute(to))).toEqual([
    "#overlay-layout",
    "#overlay-layout/brb",
    "#overlay-layout/brb/chat",
    "#overlay-layout/-/chat-highlight",
    "#overlay-layout/-/counter/deaths",
  ]);
  for (const to of all) expect(layoutRouteOf(layoutRoute(to))).toEqual({ layout: null, widget: null, counter: null, ...to });
  expect(routedWidget(layoutRouteOf("#overlay-layout/-/counter/deaths"), [widget("x", "counter", { counter: "deaths" })])?.id).toBe("x");
});

describe("after the swap, each layout's own source (decision record 61, S-O19, S-O20)", () => {
  // S-O20 as drawn: Starting Soon and Ending are the default layout's own scenes, and Chat with guests has no overlay.
  const SOURCES: OverlayLayoutsState = {
    ...STATE,
    perLayout: true,
    scenes: [
      scene("Gameplay", "main", { onAir: true }),
      scene("Starting Soon", "main"),
      scene("Ending", "main"),
      scene("Just Chatting", "chatting"),
      scene("Webcam only", "chatting"),
      scene("BRB", "brb"),
      scene("Chat with guests", null, { hasOverlay: false }),
    ],
  };
  const words = (state: OverlayLayoutsState, id: string, ticks = new Map<string, boolean>()): string[] =>
    sceneRows(state, id, ticks).map((r) => `${r.ticked ? "x" : "-"} ${r.scene.name}: ${r.words}${r.chip ? ` [${r.chip}]` : ""}`);

  it("count a source the streamer added, or one in a nested scene, as already there", () => {
    const hand: OverlayLayoutsState = {
      ...SOURCES,
      layouts: SOURCES.layouts.map((l) =>
        l.id === "chatting"
          ? {
              ...l,
              obs: {
                source: "ShowSteward Overlay: Just Chatting",
                size: null,
                scenes: [
                  { name: "Just Chatting", uuid: "u-Just Chatting", how: "placed", via: null, hidden: false },
                  { name: "Webcam only", uuid: "u-Webcam only", how: "hand", via: null, hidden: false },
                ],
                takenOut: [],
                muted: false,
                answering: true,
              },
            }
          : l,
      ),
      scenes: [
        scene("Just Chatting", "chatting"),
        scene("Webcam only", "chatting"),
        scene("Guest corner", null, { through: { layout: "chatting", via: "Overlays" } }),
        scene("BRB", "brb", { holds: ["brb", "chatting"] }),
      ],
    };
    expect(words(hand, "chatting")).toEqual([
      "x Just Chatting: Shows this layout. Its source is in the scene.",
      "x Webcam only: You added this layout's source here yourself, so it counts as one of its scenes. ShowSteward leaves it where you put it. [Added by you]",
      'x Guest corner: Shows this layout through the scene "Overlays" nested in it. Nothing is added. [Nested]',
      "- BRB: Has two layouts' sources: Breaks, its own, and this one, which you added yourself. Alerts play on Breaks. Tick it to make this its layout and take Breaks' source out.",
    ]);
    expect(saveScenesLabel(hand, sceneRows(hand, "chatting", new Map()), "chatting")).toBe("Save");
    // The nested scene stays one of its scenes when the rest is saved.
    expect(scenesToSave(hand, "chatting", new Map()).map((s) => s.name)).toEqual(["Just Chatting", "Webcam only", "Guest corner"]);
  });
});
