import type { PlayerLayout, PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  anchorWords,
  canvasChip,
  countersToAdd,
  createHistory,
  dropPlaces,
  FIND_AFTER,
  findsName,
  findWords,
  layerWords,
  listedWidgets,
  listParts,
  moveInList,
  namePlace,
  nudge,
  snapMove,
  stepPlace,
  widgetLabel,
  withCounterNames,
} from "./layout-format.js";
import { widgetNames } from "./overlays-format.js";
import { counterTarget, missingFor, SAMPLES, sendWords, sentToast } from "./layout-test-format.js";

const CANVAS = { width: 1920, height: 1080 };
const w = (
  id: string,
  type: string,
  x: number,
  y: number,
  width: number,
  height: number,
  layer: number,
  props: Record<string, unknown> = {},
): PlayerWidget => ({
  id,
  type,
  x,
  y,
  width,
  height,
  layer,
  visible: true,
  props,
});
// The first layout (core overlay/area.ts) and two widgets added since.
const LAYOUT: PlayerLayout = {
  canvas: CANVAS,
  widgets: [
    w("alert-animations", "animation-stage", 0, 0, 1920, 1080, 10, { lane: "alerts" }),
    w("effect-animations", "animation-stage", 0, 0, 1920, 1080, 11, { lane: "effects" }),
    w("chat", "chat", 48, 572, 576, 454, 5),
    w("goal", "goal", 1420, 54, 452, 110, 6, { label: "Nether fund", target: 100 }),
    w("latest", "latest-follower", 48, 54, 384, 100, 4),
  ],
};

describe("the layout editor's list and order (S-O02)", () => {
  it("lists front first without the effects stage, moves an element and says what is in front of it", () => {
    expect(listedWidgets(LAYOUT.widgets).map(widgetLabel)).toEqual(["Alerts", "Goal: Nether fund", "Chat", "Latest follower"]);
    expect(layerWords(LAYOUT.widgets, "chat")).toBe("Layer 3 of 4. Goal: Nether fund is in front of it.");
    expect(layerWords(LAYOUT.widgets, "goal")).toBe("Layer 2 of 4. Alerts are in front of it.");

    // Chat forward one place: it swaps with the goal; the effects stage stays in front of everything.
    const moved = moveInList(LAYOUT.widgets, "chat", 1);
    const after = LAYOUT.widgets.map((x) => ({ ...x, layer: moved.find((m) => m.id === x.id)?.layer ?? x.layer }));
    expect(listedWidgets(after).map((x) => x.id)).toEqual(["alert-animations", "chat", "goal", "latest"]);
    expect(Math.max(...after.map((x) => x.layer))).toBe(after.find((x) => x.id === "effect-animations")!.layer);
    expect(moveInList(LAYOUT.widgets, "chat", 2)).toEqual([]);
  });
});

describe("the element list and the names on the canvas in a full layout (S-O02, UX-071 and UX-072)", () => {
  // Main as the usability audit filled it: four elements over the whole canvas, two images, small labels over big boxes.
  const FULL: PlayerWidget[] = [
    w("alerts", "animation-stage", 0, 0, 1920, 1080, 10, { lane: "alerts" }),
    w("fx", "animation-stage", 0, 0, 1920, 1080, 11, { lane: "effects" }),
    w("logo", "image", 1738, 888, 176, 176, 1),
    w("heist", "heist-card", 1250, 8, 668, 760, 7),
    w("board", "leaderboard", 1346, 8, 572, 760, 7),
    w("tops", "stream-tops", 1304, 8, 612, 456, 2),
    w("wall", "emote-wall", 0, 0, 1920, 1080, 9),
    w("credits", "end-credits", 0, 0, 1920, 1080, 0),
    w("wheel", "wheel", 0, 0, 1920, 1080, 0),
    w("sponsor", "image", 1180, 1000, 110, 70, 12),
    w("day", "text-label", 900, 8, 120, 40, 12, { text: "Day 47" }),
    w("chat", "chat", 24, 694, 536, 370, 5),
  ];

  it("lists the whole-canvas elements apart, names two images as the widget picker does, and finds by name", () => {
    const { placed, whole } = listParts(FULL, CANVAS);
    expect(whole.map((x) => x.id)).toEqual(["alerts", "wall", "wheel", "credits"]);
    expect(placed.map((x) => x.id)).toEqual(["day", "sponsor", "board", "heist", "chat", "tops", "logo"]);
    // One name in both places (UX-072): the layout's own order numbers them, as S-O03's picker does.
    const names = widgetNames(FULL);
    expect([names.get("logo"), names.get("sponsor")]).toEqual(["Image", "Image (2)"]);
    expect(widgetNames([w("g", "goal", 0, 0, 10, 10, 1, { label: "Goal", target: 100 })]).get("g")).toBe("Goal bar");
    expect(findsName("Image (2)", "  image ")).toBe(true);
    expect(findsName("Text: Day 47", "day  47")).toBe(true);
    expect(findsName("Chat", "wheel")).toBe(false);
    expect(findsName("Chat", "")).toBe(true);
    expect(FIND_AFTER).toBe(12);
    expect(findWords(29)).toBe("Find among 29 elements");
  });

  it("moves a row past the next one shown, in the whole order, and never past either end", () => {
    const listed = listedWidgets(FULL).map((x) => x.id);
    // With "Image" typed in the Find box only the two images show: Alt+Down on the sponsor takes it behind the logo.
    expect(stepPlace(FULL, ["sponsor", "logo"], "sponsor", 1)).toBe(listed.indexOf("logo"));
    expect(stepPlace(FULL, ["sponsor", "logo"], "sponsor", -1)).toBeNull();
    expect(stepPlace(FULL, ["sponsor", "logo"], "logo", 1)).toBeNull();
    expect(stepPlace(FULL, ["sponsor", "logo"], "chat", 1)).toBeNull();
  });

  it("puts a name over its box, or under it at the top, in it when it fills the canvas, and at its end near the right edge", () => {
    const room = { width: 400, height: 45 };
    const at = (x: number, y: number, width: number, height: number) => namePlace({ x, y, width, height }, CANVAS, room);
    expect(at(24, 694, 536, 370)).toEqual({ at: "above", end: false });
    expect(at(900, 8, 120, 40)).toEqual({ at: "below", end: false });
    expect(at(1738, 888, 176, 176)).toEqual({ at: "above", end: true });
    expect(at(0, 0, 1920, 1080)).toEqual({ at: "inside", end: false });
  });
});

describe("placing on the canvas (S-O02)", () => {
  it("snaps to the safe area and other elements, nudges with the arrow keys and names the anchor", () => {
    const others = [{ rect: { x: 1500, y: 572, width: 300, height: 100 }, label: "Now playing" }];
    const snapped = snapMove({ x: 100, y: 578, width: 576, height: 454 }, CANVAS, others, true);
    expect(snapped.rect).toMatchObject({ x: 96, y: 572 });
    expect(snapped.note).toBe("Snapped to the left safe edge, level with Now playing");
    // Without the safe area it snaps to the canvas's own lines only.
    expect(snapMove({ x: 5, y: 300, width: 100, height: 100 }, CANVAS, [], false).rect.x).toBe(0);
    expect(snapMove({ x: 400, y: 300, width: 100, height: 100 }, CANVAS, [], false).note).toBeNull();

    expect(nudge({ x: 10, y: 10, width: 5, height: 5 }, "ArrowLeft", false)).toMatchObject({ x: 9, y: 10 });
    expect(nudge({ x: 10, y: 10, width: 5, height: 5 }, "ArrowDown", true)).toMatchObject({ x: 10, y: 20 });
    expect(nudge({ x: 10, y: 10, width: 5, height: 5 }, "Enter", false)).toBeNull();

    const chat = LAYOUT.widgets.find((x) => x.id === "chat")!;
    expect(anchorWords(chat, CANVAS)).toBe("Bottom left. If the canvas size changes, Chat keeps its distance from this corner.");
    expect(anchorWords({ ...chat, anchor: "top" }, CANVAS)).toBe("Top. If the canvas size changes, Chat keeps its distance from this edge.");
  });

  it("reads the canvas from OBS and offers a fit only when its shape differs", () => {
    expect(canvasChip(CANVAS, null).text).toBe("1920 × 1080");
    expect(canvasChip(CANVAS, { width: 2560, height: 1440 })).toMatchObject({ text: "2560 × 1440 · detected from OBS", fit: null });
    expect(canvasChip(CANVAS, { width: 1080, height: 1920 })).toMatchObject({ tone: "warn", fit: { width: 1080, height: 1920 } });
  });
});

describe("Undo and Redo (S-O02)", () => {
  it("undoes and redoes in order, and nudges close together undo as one", async () => {
    const calls: string[] = [];
    const history = createHistory();
    const step = (label: string, key?: string, at?: number) => ({
      label,
      undo: () => Promise.resolve(calls.push(`undo ${label}`)),
      redo: () => Promise.resolve(calls.push(`redo ${label}`)),
      key,
      at,
    });
    history.push(step("moved Chat", "nudge:chat", 1000));
    history.push(step("moved Chat again", "nudge:chat", 1500));
    history.push(step("hid Goal"));
    expect(await history.undo()).toBe("hid Goal");
    expect(await history.undo()).toBe("moved Chat");
    expect(history.canUndo()).toBe(false);
    expect(await history.redo()).toBe("moved Chat");
    expect(calls).toEqual(["undo hid Goal", "undo moved Chat", "redo moved Chat again"]);
    // A new change clears what could be redone.
    history.push(step("showed Goal"));
    expect(history.canRedo()).toBe(false);
  });

  it("undoes the change still being made when Undo is pressed before its answer, and takes quick presses in order", async () => {
    // Bug: Ctrl+Z straight after Delete undid the move before it, and the widget stayed gone.
    const calls: string[] = [];
    const step = (label: string) => ({
      label,
      undo: () => Promise.resolve(calls.push(`undo ${label}`)),
      redo: () => Promise.resolve(calls.push(`redo ${label}`)),
    });
    const history = createHistory();
    history.push(step("moved Goal"));
    let answer = (_: string): void => undefined;
    const removed = history.make(new Promise<string>((resolve) => (answer = resolve)), (name) => step(`removed ${name}`));
    const pressed = [history.undo(), history.undo(), history.redo()];
    answer("Goal");
    expect(await removed).toBe("Goal");
    expect(await Promise.all(pressed)).toEqual(["removed Goal", "moved Goal", "moved Goal"]);
    expect(calls).toEqual(["undo removed Goal", "undo moved Goal", "redo moved Goal"]);
    // One that is refused is not remembered, and Undo goes on to the one before.
    const refused = history.make(Promise.reject<string>(new Error("no")), step);
    const undo = history.undo();
    await expect(refused).rejects.toThrow("no");
    expect(await undo).toBe("moved Goal");
  });

  it("drops a finished Undo or Redo from Redo when a change was made meanwhile", async () => {
    let finish = (): void => undefined;
    const slow = () => new Promise<void>((resolve) => (finish = resolve));
    const at = async (): Promise<void> => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    const calls: string[] = [];
    const step = (label: string) => ({ label, undo: () => Promise.resolve(calls.push(label)), redo: () => Promise.resolve() });
    const history = createHistory();
    history.push({ label: "moved Chat", undo: slow, redo: slow });
    const undo = history.undo();
    await at();
    history.push(step("hid Goal"));
    finish();
    expect(await undo).toBe("moved Chat");
    // Redo would have moved Chat over the change made since.
    expect([history.canUndo(), history.canRedo()]).toEqual([true, false]);

    const again = createHistory();
    again.push({ label: "moved Chat", undo: () => Promise.resolve(), redo: slow });
    await again.undo();
    const redo = again.redo();
    await at();
    again.push(step("hid Goal"));
    finish();
    await redo;
    expect(await again.undo()).toBe("hid Goal");
    expect(await again.undo()).toBe("moved Chat");
  });

  it("undoes only the step a toast names, and nothing when it is undone already", async () => {
    // Bug: with a Ctrl+Z waiting behind a removal, the toast's own Undo undid the change before it.
    const step = (label: string) => ({ label, undo: () => Promise.resolve(), redo: () => Promise.resolve() });
    const history = createHistory();
    const removed = step("removed Goal");
    history.push(step("moved Chat"));
    history.push(removed);
    expect(await history.undo()).toBe("removed Goal");
    expect(await history.undo(removed)).toBeNull();
    history.push(removed);
    history.push(step("hid Poll"));
    expect(await history.undo(removed)).toBe("removed Goal");
    expect(await history.undo()).toBe("hid Poll");
    expect(await history.undo()).toBe("moved Chat");
  });

  it("goes back from a drop to where the widget is saved now, not where the drag began", () => {
    const chat = LAYOUT.widgets.find((w) => w.id === "chat")!;
    const undone = { ...chat, x: 40, y: 50 };
    const rect = { x: 300, y: 200, width: chat.width, height: chat.height };
    expect(dropPlaces(undone, rect)).toEqual({
      after: [{ id: "chat", ...rect }],
      before: [{ id: "chat", x: 40, y: 50, width: chat.width, height: chat.height }],
    });
  });

  it("keeps a step whose undo or redo fails, so it can be tried again", async () => {
    let away = true;
    const go = () => (away ? Promise.reject(new Error("no answer")) : Promise.resolve());
    const history = createHistory();
    history.push({ label: "removed Chat", undo: go, redo: go });
    await expect(history.undo()).rejects.toThrow("no answer");
    expect([history.canUndo(), history.canRedo()]).toEqual([true, false]);
    away = false;
    expect(await history.undo()).toBe("removed Chat");
    away = true;
    await expect(history.redo()).rejects.toThrow("no answer");
    expect([history.canUndo(), history.canRedo()]).toEqual([false, true]);
  });
});

describe("Test: a sample sent to OBS (S-O02, decision 93)", () => {
  const sample = (id: string) => SAMPLES.find((s) => s.id === id)!;

  it("says when the layout on air has nothing to play it on, and when no overlay heard it", () => {
    const bare: PlayerLayout = { ...LAYOUT, widgets: LAYOUT.widgets.map((x) => ({ ...x, visible: x.id === "goal" })) };
    expect([sample("gift"), sample("burst"), sample("name-tag")].map((s) => missingFor(s, bare))).toEqual([
      "no Alerts element",
      "no chat",
      "its effects hidden",
    ]);
    expect(SAMPLES.map((s) => missingFor(s, LAYOUT))).toEqual(SAMPLES.map(() => null));
    expect(sendWords(sample("gift"), null, { name: "Breaks", layout: bare })).toContain("Breaks, the layout showing there now, has no Alerts element");
    expect(sendWords(sample("gift"))).toContain("Nothing is sent to Twitch.");
    expect(sentToast(0).kind).toBe("warning");
    expect(sentToast(1).title).toBe("Test sent. Look at the preview in OBS.");
  });
});

describe("counters on the overlay (S-O02 with S-27)", () => {
  it("names a counter widget after its counter, offers the others to add, and Test counts the first one there", () => {
    const counters = [
      { id: "deaths", name: "Deaths", label: "Deaths", value: 7 },
      { id: "wins", name: "Wins", label: "Wins today", value: 3 },
    ];
    const layout: PlayerLayout = { ...LAYOUT, widgets: [...LAYOUT.widgets, w("counter-deaths", "counter", 1500, 194, 260, 170, 6, { counter: "deaths" })] };

    const named = withCounterNames(layout, counters);
    expect(widgetLabel(named.widgets.find((x) => x.id === "counter-deaths")!)).toBe("Counter: Deaths");
    expect(countersToAdd(layout, counters).map((c) => c.id)).toEqual(["wins"]);

    expect(counterTarget(layout, counters)?.id).toBe("deaths");
    expect(counterTarget(LAYOUT, counters)).toBeNull();
    const plus = SAMPLES.find((s) => s.id === "counter")!;
    expect(sendWords(plus, counters[0], { name: "Breaks", layout: LAYOUT })).toMatch(
      /really adds one to "Deaths" \(now 7\).*Breaks, the layout showing in OBS now, doesn't show it/,
    );
  });
});
