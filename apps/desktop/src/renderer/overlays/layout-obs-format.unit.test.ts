import { describe, expect, it } from "vitest";
import type { OverlayLayoutInfo, OverlayLayoutObs, OverlayLayoutsState, OverlayScene, OverlaySwapRow } from "@showsteward/protocol";
import {
  deleteObs,
  fixedWords,
  inObsLine,
  renameObsWords,
  sourceSceneRows,
  sourceScenesHelp,
  swapAsk,
  swapDoneRows,
  swapLine,
  swapRows,
  testTarget,
  whenWords,
} from "./layout-obs-format.js";
import { SAMPLES, sendWords } from "./preview-format.js";

const scene = (name: string, layout: string | null, more: Partial<OverlayScene> = {}): OverlayScene => ({
  name,
  uuid: `u-${name}`,
  layout,
  inObs: true,
  hasOverlay: layout !== null,
  onAir: false,
  holds: layout ? [layout] : [],
  through: null,
  leftOut: false,
  bothKept: false,
  ...more,
});
const placed = (name: string, more: Partial<OverlayLayoutObs["scenes"][number]> = {}) => ({
  name,
  uuid: `u-${name}`,
  how: "placed" as const,
  via: null,
  hidden: false,
  ...more,
});
const obs = (source: string | null, scenes: OverlayLayoutObs["scenes"], more: Partial<OverlayLayoutObs> = {}): OverlayLayoutObs => ({
  source,
  size: source ? { width: 1920, height: 1080 } : null,
  scenes,
  takenOut: [],
  muted: false,
  answering: true,
  ...more,
});
const info = (id: string, name: string, number: number, source: OverlayLayoutObs | null): OverlayLayoutInfo => ({
  id,
  name,
  number,
  address: `http://127.0.0.1:38951/overlay/${number}`,
  obs: source,
  widgets: 3,
  alerts: true,
  effects: true,
});

/** S-O02 as drawn: three layouts, each with its own source, after the swap. */
const STATE: OverlayLayoutsState = {
  layouts: [
    info("main", "Gameplay", 1, obs("ShowSteward Overlay: Gameplay", [placed("Gameplay"), placed("Starting Soon"), placed("Ending")])),
    info("chatting", "Just Chatting", 2, obs("ShowSteward Overlay: Just Chatting", [placed("Just Chatting"), placed("Webcam only", { how: "hand" })])),
    info("brb", "Breaks", 3, obs("ShowSteward Overlay: Breaks", [placed("BRB")])),
  ],
  defaultLayout: "main",
  showing: "main",
  hidden: false,
  scenes: [
    scene("Gameplay", "main", { onAir: true }),
    scene("Starting Soon", "main"),
    scene("Ending", "main"),
    scene("Just Chatting", "chatting"),
    scene("Webcam only", "chatting"),
    scene("BRB", "brb"),
    scene("Chat with guests", null),
  ],
  obsOpen: true,
  address: "http://127.0.0.1:38951/overlay/",
  perLayout: true,
  swap: null,
};
const withObs = (id: string, source: OverlayLayoutObs | null): OverlayLayoutsState => ({
  ...STATE,
  layouts: STATE.layouts.map((l) => (l.id === id ? { ...l, obs: source } : l)),
});

describe("the In OBS line (S-O02)", () => {
  it("says where each layout's source is, as drawn", () => {
    expect(STATE.layouts.map((l) => [inObsLine(STATE, l.id).source, inObsLine(STATE, l.id).status?.text])).toEqual([
      ["ShowSteward Overlay: Gameplay", "In all 3 scenes"],
      ["ShowSteward Overlay: Just Chatting", "In both scenes, one shared source"],
      ["ShowSteward Overlay: Breaks", "In BRB"],
    ]);
  });

  it("never names a place it can't see: before the swap, with OBS closed, or before OBS was read", () => {
    expect(inObsLine({ ...STATE, perLayout: false }, "main")).toMatchObject({ source: null, note: 'Through the one "ShowSteward Overlay" source, for now' });
    expect(inObsLine({ ...STATE, obsOpen: false }, "main")).toMatchObject({ source: null, status: null });
    expect(inObsLine(withObs("main", null), "main").note).toBe("Checking OBS…");
    // A scene given the layout that has lost its source does not count as "all".
    const lost = withObs("main", obs("ShowSteward Overlay: Gameplay", [placed("Gameplay"), placed("Starting Soon")]));
    expect(inObsLine(lost, "main").status?.text).toBe("In 2 of 3 scenes");
  });

  it("offers the worst problem's fix: not answering, taken out, hidden, muted", () => {
    const hidden = obs("ShowSteward Overlay: Breaks", [placed("BRB", { hidden: true })], { muted: true });
    expect(inObsLine(withObs("brb", hidden), "brb")).toMatchObject({
      status: { tone: "warn", text: "Hidden in BRB" },
      press: { fix: "show", scene: { name: "BRB", uuid: "u-BRB" }, label: "Show it" },
    });
    const out = { ...hidden, takenOut: [{ name: "Coffee corner", uuid: "u-Coffee corner", since: null }] };
    expect(inObsLine(withObs("brb", out), "brb").press).toMatchObject({ fix: "put-back", label: "Put it back" });
    expect(inObsLine(withObs("brb", { ...out, answering: false }), "brb").press).toEqual({ fix: "reload", scene: null, label: "Reload it" });
    expect(inObsLine(withObs("brb", obs(null, [])), "brb").status).toEqual({ tone: null, text: "Not on any scene yet" });
  });
});

describe("a layout's address and source (S-O27)", () => {
  // Monday 21 December 2026, at noon in the computer's own time.
  const NOW = new Date(2026, 11, 21, 12).getTime();

  it("says when a source was taken out in plain days", () => {
    expect(whenWords(new Date(2026, 11, 21, 1).getTime(), NOW)).toBe(" today");
    expect(whenWords(new Date(2026, 11, 20, 23).getTime(), NOW)).toBe(" yesterday");
    expect(whenWords(new Date(2026, 11, 19, 20).getTime(), NOW)).toBe(" on Saturday");
    expect(whenWords(new Date(2026, 11, 9, 20).getTime(), NOW)).toBe(" on 9 December");
    expect(whenWords(null, NOW)).toBe("");
  });

  it("gives each scene its state and the presses that put it right", () => {
    const fix = obs("ShowSteward Overlay: Breaks", [placed("BRB", { hidden: true })], {
      takenOut: [{ name: "Coffee corner", uuid: "u-cc", since: new Date(2026, 11, 19, 20).getTime() }],
    });
    const rows = sourceSceneRows(withObs("brb", fix), "brb", NOW);
    expect(rows.map((r) => [r.name, r.words, r.chip?.text ?? null, r.presses.map((p) => p.label)])).toEqual([
      ["BRB", "Its eye is off in OBS, so nothing it draws can be seen", "Hidden", ["Show it"]],
      [
        "Coffee corner",
        "Taken out of the scene in OBS on Saturday. While it is on air there is no overlay, and alerts are skipped.",
        null,
        ["Put it back", "Leave it out"],
      ],
    ]);
    expect(sourceSceneRows(STATE, "chatting", NOW).map((r) => r.chip?.text)).toEqual(["In place", "Added by you"]);
    expect(rows[1]!.presses.map((p) => fixedWords(p))).toEqual(["Put back in Coffee corner", "Coffee corner now has no overlay"]);
  });

  it("explains one shared source, and the default, under the scenes", () => {
    expect(sourceScenesHelp(STATE, "main")).toBe(
      "The same source sits in all three scenes, so switching between them doesn't reload it. Gameplay is the default layout: a scene that loses its own layout gets this source.",
    );
    expect(sourceScenesHelp(STATE, "chatting")).toBe(
      "The same source sits in both scenes, so switching between them doesn't reload it. Choose scenes on the layout's line to change where it shows.",
    );
    expect(sourceScenesHelp(STATE, "brb")).toBeNull();
  });
});

describe("rename and delete (S-O28)", () => {
  it("says the source is renamed too, but leaves a name the streamer gave it in OBS alone", () => {
    expect(renameObsWords(STATE, "brb", "Coffee break")?.text).toBe(
      '"ShowSteward Overlay: Breaks" becomes "ShowSteward Overlay: Coffee break". Its address stays the same, so a source you added by hand keeps working.',
    );
    expect(renameObsWords(STATE, "brb", "Breaks")?.text).toBe(
      '"ShowSteward Overlay: Breaks" takes the layout\'s new name. Its address stays the same, so a source you added by hand keeps working.',
    );
    expect(renameObsWords(withObs("brb", obs("My breaks", [placed("BRB")])), "brb", "Coffee break")).toMatchObject({ renames: false });
    expect(renameObsWords({ ...STATE, obsOpen: false }, "brb", "Coffee break")).toBeNull();
    expect(renameObsWords({ ...STATE, perLayout: false }, "brb", "Coffee break")).toBeNull();
  });

  it("says what happens in OBS now, or when it next connects", () => {
    expect(deleteObs(STATE, "brb")).toEqual({
      kind: "now",
      rows: [
        {
          key: "u-BRB",
          title: "BRB",
          words: `Breaks' source comes out, and the default layout's, "ShowSteward Overlay: Gameplay", goes in its place`,
          icon: "tv",
        },
        { key: "source", title: "ShowSteward Overlay: Breaks", words: "Deleted from OBS. Its address stops working.", icon: "trash" },
      ],
    });
    expect(deleteObs({ ...STATE, obsOpen: false }, "brb")).toEqual({
      kind: "later",
      text: "BRB gets the default layout's source, and Breaks' source is deleted, when OBS next connects. Until then Breaks' address shows the default layout, Gameplay, so BRB is never left showing a layout that has gone.",
    });
    expect(deleteObs({ ...STATE, perLayout: false }, "brb")).toEqual({ kind: "shared", scenes: ["BRB"] });
  });

  it("knows a group's source names, and leaves a source alone that another group's layout uses too (decision 77)", () => {
    const minecraft = (more: Partial<OverlayLayoutObs>) => ({
      ...withObs("brb", obs("ShowSteward Overlay: Minecraft: Breaks", [placed("BRB")], more)),
      groupName: "Minecraft",
    });
    expect(renameObsWords(minecraft({ named: true }), "brb", "Coffee break")?.text).toContain('becomes "ShowSteward Overlay: Minecraft: Coffee break"');
    expect(renameObsWords(minecraft({ named: false }), "brb", "Coffee break")?.title).toBe("Its source in OBS keeps your name");
    expect(renameObsWords(minecraft({ shared: true }), "brb", "Coffee break")).toMatchObject({ title: "Its source in OBS keeps its name", renames: false });
    // Default's own name is the shared source's, so it is renamed with it.
    expect(renameObsWords(withObs("brb", obs("ShowSteward Overlay: Breaks", [placed("BRB")], { shared: true })), "brb", "Coffee break")?.renames).toBe(true);
    const kept = deleteObs(minecraft({ shared: true }), "brb");
    expect(kept.kind === "now" && kept.rows.map((r) => r.words)).toEqual([
      `Breaks' source stays for another of your layouts, and the default layout's, "ShowSteward Overlay: Gameplay", goes in too`,
      "Stays in OBS, as another of your layouts uses it too",
    ]);
  });
});

describe("the one-time swap (S-O22)", () => {
  const row = (name: string, has: OverlaySwapRow["has"], layout: string | null, more: Partial<OverlaySwapRow> = {}): OverlaySwapRow => ({
    name,
    uuid: `u-${name}`,
    has,
    names: [],
    layout,
    byDefault: false,
    joined: false,
    first: false,
    ...more,
  });
  const ROWS = [
    row("Gameplay", "shared", "main", { first: true }),
    row("Starting Soon", "shared", "main", { byDefault: true }),
    row("Ending", "shared", "main", { byDefault: true }),
    row("Just Chatting", "shared", "chatting", { first: true }),
    row("Webcam only", "shared", "chatting"),
    row("BRB", "shared", "brb", { first: true }),
    row("Interview", "own", "main", { names: ["Alerts box"], byDefault: true }),
    row("Desktop", "none", null),
  ];
  const SWAP = { rows: ROWS, views: false, viewSources: 0, seen: false, waiting: false, lineHidden: false, failed: [] };
  const BEFORE: OverlayLayoutsState = { ...STATE, perLayout: false, layouts: STATE.layouts.map((l) => ({ ...l, obs: null })), swap: SWAP };

  it("draws the table scene by scene, as in the drawing", () => {
    expect(swapRows(BEFORE, ROWS).map((r) => [r.scene, r.has, r.layout, r.isDefault, r.note, r.change])).toEqual([
      ["Gameplay", "ShowSteward Overlay", "Gameplay", true, null, 'Swapped for "ShowSteward Overlay: Gameplay"'],
      [
        "Starting Soon",
        "ShowSteward Overlay",
        "Gameplay",
        false,
        "It had no layout of its own, so it takes the default",
        "Swapped for the same Gameplay source",
      ],
      ["Ending", "ShowSteward Overlay", "Gameplay", false, "The default, as above", "Swapped for the same Gameplay source"],
      ["Just Chatting", "ShowSteward Overlay", "Just Chatting", false, null, 'Swapped for "ShowSteward Overlay: Just Chatting"'],
      ["Webcam only", "ShowSteward Overlay", "Just Chatting", false, null, "Swapped for the same Just Chatting source"],
      ["BRB", "ShowSteward Overlay", "Breaks", false, null, 'Swapped for "ShowSteward Overlay: Breaks"'],
      [
        "Interview",
        '"Alerts box", your own browser source with the old address',
        "Gameplay",
        false,
        "The default",
        "Its address changes to Gameplay's. Its name, size and place stay as you made them.",
      ],
      ["Desktop", "No overlay", null, false, null, "Nothing"],
    ]);
  });

  it("words views from before layouts, and what goes", () => {
    const views = [
      row("Gameplay", "shared", "main", { first: true }),
      row("BRB", "views", "brb", { names: ["Alerts only", "Music corner"], joined: true, first: true }),
    ];
    const brb = swapRows(BEFORE, views)[1]!;
    expect([brb.has, brb.note, brb.change]).toEqual([
      "The view sources for Alerts only and Music corner",
      "They shared a scene, so they became one layout",
      'Both swapped for one source, "ShowSteward Overlay: Breaks"',
    ]);
    expect(swapAsk({ views: true, viewSources: 3, rows: views })).toBe(
      "Each new source goes where the old one was, and the old ShowSteward Overlay and the 3 view sources are then deleted. Nothing else in your scenes is touched.",
    );
    expect(swapAsk(SWAP)).toMatch(
      /^In each scene, the new source goes exactly where the old one was: .* Then the old "ShowSteward Overlay" source is deleted\./,
    );
  });

  it("asks once, then keeps a line until it is done or hidden", () => {
    expect(swapLine(BEFORE)).toBeNull();
    expect(swapLine({ ...BEFORE, swap: { ...SWAP, seen: true } })?.kind).toBe("later");
    expect(swapLine({ ...BEFORE, swap: { ...SWAP, seen: true, lineHidden: true } })).toBeNull();
    expect(swapLine({ ...BEFORE, swap: { ...SWAP, seen: true, waiting: true } })?.kind).toBe("waiting");
    const failed = {
      ...BEFORE,
      perLayout: true,
      swap: { ...SWAP, seen: true, lineHidden: true, failed: [{ name: "Old", problem: "It is in another scene collection." }] },
    };
    expect(swapLine(failed)).toEqual({ kind: "failed", text: "Old didn't get its layout's own source: It is in another scene collection." });
  });

  it("says where each source went when it is done", () => {
    const done = swapDoneRows({
      layouts: [
        {
          layout: "main",
          source: "ShowSteward Overlay: Gameplay",
          scenes: ["Gameplay", "Starting Soon", "Ending"],
          own: [{ name: "Alerts box", scene: "Interview" }],
        },
        { layout: "chatting", source: "ShowSteward Overlay: Just Chatting", scenes: ["Just Chatting", "Webcam only"], own: [] },
      ],
      removedShared: true,
      removedViews: 0,
    });
    expect(done.map((r) => r.words)).toEqual([
      'Gameplay, Starting Soon, Ending, and your own "Alerts box" in Interview',
      "Just Chatting, Webcam only",
      "The old shared source, deleted from OBS",
    ]);
  });
});

it("says a test sent to OBS plays in the scene on air, through its layout's source (S-O04)", () => {
  const gift = SAMPLES.find((s) => s.id === "gift")!;
  expect(sendWords(gift, null, null, testTarget(STATE)).body).toBe(
    'The sample plays in the scene on air, Gameplay, through its layout\'s source, "ShowSteward Overlay: Gameplay", with its sound, so you can check it in OBS. If you are live, viewers will see and hear it. Nothing is sent to Twitch.',
  );
  expect(testTarget({ ...STATE, perLayout: false })).toEqual({ scene: "Gameplay", source: "ShowSteward Overlay", shared: true });
  expect(testTarget({ ...STATE, obsOpen: false })).toBeNull();
});
