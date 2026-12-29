import { describe, expect, it } from "vitest";
import type { OverlayLayoutsState, OverlayScene, PlayerWidget } from "@showsteward/protocol";
import {
  asGroup,
  copyRows,
  createLabel,
  deletedToast,
  layoutRoute,
  layoutRouteOf,
  layoutWith,
  nameCountWords,
  newLayoutScenes,
  newLayoutStart,
  openLayout,
  routedWidget,
  saveScenesLabel,
  sceneKey,
  sceneRows,
  scenesSavedToast,
  scenesToSave,
  othersWithWords,
  sharedGoalWords,
  showingNow,
  showingWords,
  tabWords,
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
const only = (scenes: OverlayScene[]): OverlayLayoutsState => ({ ...STATE, layouts: [info("main", "Main")], scenes });

it("says which layouts' goal bars have this one's number, and no others", () => {
  const goal = (props: PlayerWidget["props"] = {}, id = "goal") => widget(id, "goal", { target: 100, currency: "GBP", counts: "donations", ...props });
  const words = (chatting: PlayerWidget, brb: PlayerWidget) =>
    sharedGoalWords(
      STATE,
      "main",
      goal(),
      new Map([
        ["main", [goal()]],
        ["chatting", [chatting]],
        ["brb", [brb]],
      ]),
    );
  expect(words(goal({ label: "Charity", target: 5 }), goal())).toBe("The goal bars in Just Chatting and Breaks share this number.");
  expect(words(goal(), goal({ currency: "USD" }))).toBe("The goal bar in Just Chatting shares this number.");
  for (const other of [goal({ counts: undefined }), goal({ follows: "twitch" }), goal({}, "another")]) expect(words(other, widget("chat", "chat"))).toBe("");
});

describe("a layout's tab and the line under the canvas", () => {
  it("say which scenes it shows on", () => {
    expect(STATE.layouts.map((l) => tabWords(STATE, l.id))).toEqual(["Default · Gameplay and 2 more scenes", "Just Chatting, Webcam only", "BRB"]);
    expect(tabWords(only([scene("A", null)]), "main")).toBe("Default · every scene");
    expect(tabWords({ ...STATE, scenes: STATE.scenes.filter((s) => s.layout !== "brb" && s.layout !== "main") }, "main")).toBe("Default · every other scene");
    expect(tabWords({ ...STATE, scenes: [] }, "brb")).toBe("No scenes yet");
  });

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

  it("point at Put it back, never Scenes and address, when the scene on air has this layout but its source was taken out (UX-074)", () => {
    const words = (state: OverlayLayoutsState): string =>
      Object.values(showingWords(state, "main", [widget("alerts", "animation-stage", { lane: "alerts" })])).join("");
    const obs = { source: "ShowSteward Overlay: Main", size: null, scenes: [], muted: false, answering: true };
    const out = (
      takenOut: { name: string; uuid: string; since: number | null }[],
      live = scene("Live Scene", "main", { onAir: true, hasOverlay: false, holds: [] }),
    ) => ({
      ...only([live]),
      perLayout: true,
      layouts: [{ ...info("main", "Main"), obs: { ...obs, takenOut } }],
    });
    const said = words(out([{ name: "Live Scene", uuid: "u-Live Scene", since: null }]));
    expect(said).toBe("Not showing at the moment: its source was taken out of Live Scene. Press Put it back above.");
    expect(said).not.toContain("Scenes and address");
    // Not in the taken-out list yet, but the scene is Main's and its source is not in it.
    expect(words(out([]))).toBe("Not showing at the moment: its source was taken out of Live Scene. Press Put it back above.");
    // A scene on air with no layout of its own still points at Scenes and address.
    expect(words(out([], scene("Live Scene", null, { onAir: true, hasOverlay: false })))).toContain("Press Scenes and address");
  });

  it("say that a layout with no Alerts element plays none, and effects do not count as one", () => {
    expect(showingWords(STATE, "brb", [widget("fx", "animation-stage", { lane: "effects" })]).text).toContain("It has no Alerts element");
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
  const words = (state: OverlayLayoutsState, id: string, ticks = new Map<string, boolean>()): string[] =>
    sceneRows(state, id, ticks).map((r) => `${r.ticked ? "x" : "-"} ${r.scene.name}: ${r.words}`);

  it("says what each tick does, and counts the scenes the overlay is added to", () => {
    const state = { ...STATE, scenes: [...STATE.scenes, scene("Guests", null, { hasOverlay: false })] };
    const ticks = new Map([
      ["u-BRB", true],
      ["u-Guests", true],
      ["u-Webcam only", false],
    ]);
    expect(words(state, "chatting", ticks)).toEqual([
      "x Just Chatting: Shows this layout",
      "- Webcam only: Goes back to Gameplay, the default",
      "- Gameplay: Shows Gameplay, the default",
      "- Starting Soon: Shows Gameplay, the default",
      "- Ending: Shows Gameplay, the default",
      "x BRB: Moves here from Breaks, which will then have no scenes",
      "x Guests: The overlay isn't in this scene yet. ShowSteward adds it on top.",
    ]);
    const rows = sceneRows(state, "chatting", ticks);
    expect(saveScenesLabel(state, rows, "chatting")).toBe("Save and add to 1 scene");
    expect(saveScenesLabel({ ...state, obsOpen: false }, rows, "chatting")).toBe("Save");
    expect(scenesToSave(state, "chatting", ticks).map((s) => s.name)).toEqual(["Just Chatting", "BRB", "Guests"]);
  });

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
  const ticks = new Map([
    ["u-BRB", true],
    ["u-Chat with guests", true],
  ]);

  it("say a scene with no layout of its own has no overlay, not the default", () => {
    expect(SOURCES.layouts.map((l) => tabWords(SOURCES, l.id))).toEqual(["Default · Gameplay and 2 more scenes", "Just Chatting, Webcam only", "BRB"]);
    expect(tabWords({ ...SOURCES, scenes: [] }, "main")).toBe("Default · no scenes yet");
  });

  it("say what happens to the sources in each scene, and count the scenes that change in OBS", () => {
    expect(words(SOURCES, "chatting", ticks)).toEqual([
      "x Just Chatting: Shows this layout. Its source is in the scene.",
      "x Webcam only: Shows this layout, from the same source",
      "- Gameplay: Shows Gameplay, the default",
      "- Starting Soon: Shows Gameplay, the default",
      "- Ending: Shows Gameplay, the default",
      "x BRB: Shows Breaks now. Breaks' source comes out and this one goes in its place. Breaks will then have no scenes.",
      "x Chat with guests: No overlay yet. This layout's source goes in on top.",
    ]);
    expect(saveScenesLabel(SOURCES, sceneRows(SOURCES, "chatting", ticks), "chatting")).toBe("Save and change 2 scenes in OBS");
    expect(saveScenesLabel(SOURCES, sceneRows(SOURCES, "chatting", new Map()), "chatting")).toBe("Save");
    const shut = { ...SOURCES, obsOpen: false };
    expect(words(shut, "chatting", ticks)).toContain("x BRB: When OBS opens: Breaks' source comes out and this one goes in its place");
    expect(saveScenesLabel(shut, sceneRows(shut, "chatting", ticks), "chatting")).toBe("Save for when OBS opens");
  });

  it("take the overlay out of a scene unticked on the default layout", () => {
    const off = new Map([["u-Ending", false]]);
    expect(words(SOURCES, "main", off)).toEqual([
      "x Gameplay: Shows this layout",
      "x Starting Soon: Shows this layout",
      "- Ending: Just unticked: its overlay comes out, so Ending will show none",
      "- Just Chatting: Shows Just Chatting",
      "- Webcam only: Shows Just Chatting",
      "- BRB: Shows Breaks",
      "- Chat with guests: No overlay",
    ]);
    expect(saveScenesLabel(SOURCES, sceneRows(SOURCES, "main", off), "main")).toBe("Save and change 1 scene in OBS");
    const saved = scenesToSave(SOURCES, "main", off).map((s) => s.name);
    const toast = scenesSavedToast(
      { perLayout: true, defaultName: "Gameplay" },
      { name: "Gameplay", isDefault: true, saved },
      { added: ["Ending"], later: [], problem: null },
    );
    expect(toast).toEqual({ kind: "done", title: "Saved", text: "The overlay came out of Ending." });
  });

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

  it("offer New layout's scenes with no overlay first, and count the scenes it is added to", () => {
    const rows = newLayoutScenes(SOURCES, new Set(["u-Chat with guests"]));
    expect(rows.slice(0, 3).map((r) => `${r.scene.name}: ${r.words}`)).toEqual([
      "Chat with guests: No overlay yet. This layout's source goes in on top.",
      "Gameplay: Shows Gameplay, the default",
      "Starting Soon: Shows Gameplay, the default",
    ]);
    expect(createLabel(SOURCES, rows)).toBe("Create and add to 1 scene");
    expect(createLabel({ ...SOURCES, obsOpen: false }, rows)).toBe("Create layout");
    expect(createLabel(SOURCES, newLayoutScenes(SOURCES, new Set()))).toBe("Create layout");
    expect(newLayoutStart(SOURCES)).toEqual({ name: "Chat with guests", scene: "u-Chat with guests" });
  });

  it("say where the source went, and what waits for OBS", () => {
    const toast = scenesSavedToast(
      { perLayout: true, defaultName: "Gameplay" },
      { name: "Just Chatting", isDefault: false, saved: ["Just Chatting", "Webcam only", "BRB", "Chat with guests"] },
      { added: ["BRB", "Chat with guests"], later: [], problem: null },
    );
    expect(toast).toEqual({ kind: "done", title: "Just Chatting now shows on 4 scenes", text: "Its source went into BRB and Chat with guests." });
    expect(deletedToast("Breaks", ["BRB"], "Gameplay", true)).toBe("Breaks deleted. BRB changes when OBS opens");
    expect(deletedToast("Breaks", ["BRB"], "Gameplay")).toBe("Breaks deleted. BRB now shows Gameplay");
  });
});

it("counts a layout's name only as it nears the 40-character limit (UX-133)", () => {
  expect(nameCountWords("Gameplay")).toBeNull();
  expect(nameCountWords("x".repeat(29))).toBeNull();
  expect(nameCountWords("x".repeat(38))).toBe("38 of 40");
  expect(nameCountWords("x".repeat(42))).toBe("40 of 40");
});
