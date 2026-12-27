import {
  DEFAULT_DASHBOARD_LAYOUTS,
  defaultLayout,
  MAX_LAYOUT_ACROSS,
  type DashboardLayout,
  type DashboardPanelId,
  type LayoutNode,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  addPanel,
  chooseLayout,
  comfortWidth,
  movePanel,
  narrowLayout,
  nudgePanel,
  panelOf,
  panelsOn,
  panelsToAdd,
  removePanel,
  resetShown,
  resizePair,
  setCollapsed,
  shownLayout,
  tryMovePanel,
  withShown,
  withSizes,
} from "./layout-model.js";

/** A tree in one line: row(chat, column(music, obs, activity)). */
function shape(layout: DashboardLayout): string {
  const of = (node: LayoutNode): string => (node.kind === "panel" ? node.id : `${node.direction}(${node.children.map(of).join(", ")})`);
  return layout.root ? of(layout.root) : "empty";
}

const landscape = defaultLayout("landscape");
const portrait = defaultLayout("portrait");

describe("placing a panel beside another (decision 42)", () => {
  it("drops on each side of a panel: beside it in its row or column, or as a new row or column with it", () => {
    // Beside a panel in a column: the two become a row in its place, the way the side says.
    expect(shape(movePanel(landscape, "music", { panel: "obs", side: "left" }))).toBe("row(chat, column(row(music, obs), activity))");
    expect(shape(movePanel(landscape, "music", { panel: "obs", side: "right" }))).toBe("row(chat, column(row(obs, music), activity))");
    // Above and below: it joins the column.
    expect(shape(movePanel(landscape, "activity", { panel: "music", side: "top" }))).toBe("row(chat, column(activity, music, obs))");
    expect(shape(movePanel(landscape, "music", { panel: "obs", side: "bottom" }))).toBe("row(chat, column(obs, music, activity))");
    // Under Chat, which is alone in the row: a new column with Chat.
    expect(shape(movePanel(landscape, "music", { panel: "chat", side: "bottom" }))).toBe("row(column(chat, music), column(obs, activity))");
    // Beside Chat in the row: a new full-height area between.
    expect(shape(movePanel(landscape, "obs", { panel: "chat", side: "right" }))).toBe("row(chat, obs, column(music, activity))");
  });

  it("shares the panel's room between the two, and keeps a panel that follows its content doing so", () => {
    const sideBySide = movePanel(landscape, "music", { panel: "obs", side: "right" });
    const row = (sideBySide.root as Extract<LayoutNode, { kind: "split" }>).children[1];
    // The new row takes OBS's place and follows its content, as OBS did; the two are as wide as each other.
    expect(row).toMatchObject({ kind: "split", direction: "column" });
    const pair = (row as Extract<LayoutNode, { kind: "split" }>).children[0]!;
    expect(pair).toMatchObject({ direction: "row", size: null });
    expect((pair as Extract<LayoutNode, { kind: "split" }>).children.map((c) => c.size)).toEqual([null, null]);
    // Beside Chat (1.45 wide): each gets half.
    const halves = movePanel(landscape, "obs", { panel: "chat", side: "left" });
    expect((halves.root as Extract<LayoutNode, { kind: "split" }>).children.slice(0, 2).map((c) => c.size)).toEqual([0.725, 0.725]);
  });

  it("drops on the board's edges as a full-height or full-width area", () => {
    expect(shape(movePanel(landscape, "activity", { board: "left" }))).toBe("row(activity, chat, column(music, obs))");
    expect(shape(movePanel(landscape, "music", { board: "top" }))).toBe("column(music, row(chat, column(obs, activity)))");
    expect(shape(movePanel(portrait, "chat", { board: "right" }))).toBe("row(column(music, obs, activity), chat)");
  });

  it("leaves the layout alone when the panel lands where it was, and refuses what breaks the limits", () => {
    expect(movePanel(landscape, "music", { panel: "obs", side: "top" })).toBe(landscape);
    expect(tryMovePanel(landscape, "music", { panel: "music", side: "left" })).toBeNull();
    // Four side by side at most.
    let wide = landscape;
    for (const id of ["music", "obs", "activity"] as const) wide = movePanel(wide, id, { board: "right" });
    expect(shape(wide)).toBe("row(chat, music, obs, activity)");
    expect(MAX_LAYOUT_ACROSS).toBe(4);
    const added = addPanel(wide, "counters");
    expect(tryMovePanel(added, "counters", { board: "right" })).toBeNull();
    expect(tryMovePanel(added, "counters", { panel: "chat", side: "right" })).toBeNull();
    expect(tryMovePanel(added, "counters", { panel: "chat", side: "bottom" })).not.toBeNull();
    // Splits four deep at most.
    let deep = movePanel(addPanel(landscape, "counters"), "music", { panel: "obs", side: "right" });
    deep = addPanel(movePanel(deep, "activity", { panel: "music", side: "bottom" }), "polls");
    expect(shape(deep)).toBe("row(chat, column(row(obs, column(music, activity)), counters, polls))");
    expect(tryMovePanel(deep, "polls", { panel: "activity", side: "right" })).toBeNull();
    expect(shape(movePanel(deep, "polls", { panel: "activity", side: "bottom" }))).toBe(
      "row(chat, column(row(obs, column(music, activity, polls)), counters))",
    );
  });

  it("removing a panel folds away a split left with one child, which takes its place and size", () => {
    const pair = movePanel(landscape, "music", { panel: "obs", side: "right" });
    expect(shape(removePanel(pair, "obs"))).toBe("row(chat, column(music, activity))");
    expect(shape(removePanel(landscape, "chat"))).toBe("column(music, obs, activity)");
    const twoColumns = movePanel(landscape, "music", { panel: "chat", side: "bottom" });
    const left = removePanel(twoColumns, "music");
    expect(shape(left)).toBe("row(chat, column(obs, activity))");
    expect((left.root as Extract<LayoutNode, { kind: "split" }>).children[0]!.size).toBe(1.45);
    expect(shape(["chat", "music", "obs", "activity"].reduce((l, id) => removePanel(l, id as "chat"), landscape))).toBe("empty");
  });
});

describe("editing a layout (D-24)", () => {
  it("adds a panel at the foot of the last panel, offers only those not shown, and folds a panel", () => {
    expect(panelsToAdd(landscape)).toEqual(["counters", "polls", "rewards", "running-order", "chatters", "ads", "stream-info", "giveaway", "mixer"]);
    const added = addPanel(landscape, "counters");
    expect(shape(added)).toBe("row(chat, column(music, obs, activity, counters))");
    // UX-008: a share of its own, the same as Activity's, never only its content's height.
    expect(panelOf(added, "counters")).toMatchObject({ size: 1, collapsed: false });
    expect(addPanel(added, "counters")).toBe(added);
    // The last panel alone in a row: a column is made under it.
    expect(shape(addPanel(movePanel(landscape, "chat", { board: "right" }), "polls"))).toBe("row(column(music, obs, activity), column(chat, polls))");
    expect(shape(addPanel({ root: null }, "chat"))).toBe("chat");
    const folded = setCollapsed(landscape, "obs", true);
    expect(panelOf(folded, "obs")!.collapsed).toBe(true);
    expect(panelOf(setCollapsed(folded, "obs", false), "obs")!.collapsed).toBe(false);
    expect(panelOf(landscape, "obs")!.collapsed).toBe(false);
  });

  it("moves a panel with the arrow keys: along its column, across into the next, out to the board's edge, and stops at the ends", () => {
    expect(shape(nudgePanel(landscape, "obs", "down"))).toBe("row(chat, column(music, activity, obs))");
    // Across: under Chat (at the same place, so below it), and back into the column.
    const left = nudgePanel(landscape, "obs", "left");
    expect(shape(left)).toBe("row(column(chat, obs), column(music, activity))");
    expect(shape(nudgePanel(left, "obs", "right"))).toBe("row(chat, column(music, obs, activity))");
    // Out of the right column at the board's edge: a full-height area.
    expect(shape(nudgePanel(landscape, "obs", "right"))).toBe("row(chat, column(music, activity), obs)");
    // At the top of its column, up to a full-width area; then down into the row, first in it.
    const top = nudgePanel(landscape, "music", "up");
    expect(shape(top)).toBe("column(music, row(chat, column(obs, activity)))");
    expect(shape(nudgePanel(top, "music", "down"))).toBe("row(music, chat, column(obs, activity))");
    // Side by side: left and right swap them; at the end of the row, out beside it.
    const pair = movePanel(landscape, "music", { panel: "obs", side: "right" });
    expect(shape(nudgePanel(pair, "music", "left"))).toBe("row(chat, column(row(music, obs), activity))");
    expect(shape(nudgePanel(pair, "obs", "left"))).toBe("row(chat, obs, column(music, activity))");
    // Chat, first in the row at the board's left edge: nowhere further.
    expect(nudgePanel(landscape, "chat", "left")).toBe(landscape);
    expect(nudgePanel(portrait, "chat", "up")).toBe(portrait);
  });

  it("shares out the room when an edge is dragged, never below the smallest size, and keeps folded panels' sizes", () => {
    expect(resizePair([300, 200, 100], 0, 50, 80)).toEqual([350, 150, 100]);
    expect(resizePair([300, 200], 0, 500, 80)).toEqual([420, 80]);
    expect(resizePair([300, 200], 0, -500, [250, 80])).toEqual([250, 250]);
    const sized = withSizes(setCollapsed(landscape, "obs", true), [1], [120, 40, 400]);
    const column = (sized.root as Extract<LayoutNode, { kind: "split" }>).children[1] as Extract<LayoutNode, { kind: "split" }>;
    expect(column.children.map((c) => c.size)).toEqual([120, null, 400]);
    // Side by side: widths.
    const row = withSizes(landscape, [], [700, 300]);
    expect((row.root as Extract<LayoutNode, { kind: "split" }>).children.map((c) => c.size)).toEqual([700, 300]);
  });

  it("gives a panel from Add panel room of its own (UX-008): a new column on a wide board, beside a wide last panel, else under it 1 : 1", () => {
    const sizes = (layout: DashboardLayout, path: number[]): (number | null)[] => {
      let node = layout.root!;
      for (const i of path) node = (node as Extract<LayoutNode, { kind: "split" }>).children[i]!;
      return (node as Extract<LayoutNode, { kind: "split" }>).children.map((c) => c.size);
    };
    // 1920 × 1080: the board is 1844 wide. Counters is a fifth of it at the right (364.8 of 1824 after the two edges);
    // Chat and the side column keep their 1.45 : 1.
    const wide = addPanel(landscape, "counters", { board: 1844, last: 596 });
    expect(shape(wide)).toBe("row(chat, column(music, obs, activity), counters)");
    expect(sizes(wide, [])).toEqual([1.45, 1, expect.closeTo(0.6125, 6)]);
    expect(sizes(wide, [1])).toEqual([null, null, 1]);
    // Exactly 1600 wide: still a column, at the 320 it keeps; narrower, not.
    expect(shape(addPanel(landscape, "counters", { board: 1600, last: 510 }))).toBe("row(chat, column(music, obs, activity), counters)");
    expect(shape(addPanel(landscape, "counters", { board: 1599, last: 510 }))).toBe("row(chat, column(music, obs, activity, counters))");
    // 1366 × 768: no room for a column, and Activity (about 520 wide) has none beside it: under it, 1 : 1.
    const laptop = addPanel(landscape, "counters", { board: 1290, last: 522 });
    expect(shape(laptop)).toBe("row(chat, column(music, obs, activity, counters))");
    expect(sizes(laptop, [1])).toEqual([null, null, 1, 1]);
    // A column that would go under 320 for each panel side by side in it: no new column (the middle one needs 640, Polls would have 255).
    const full: DashboardLayout = {
      root: {
        kind: "split",
        direction: "row",
        size: 1,
        children: [
          { kind: "panel", id: "chat", size: 1.3, collapsed: false },
          {
            kind: "split",
            direction: "column",
            size: 1.6,
            children: [
              {
                kind: "split",
                direction: "row",
                size: null,
                children: [
                  { kind: "panel", id: "music", size: 1, collapsed: false },
                  { kind: "panel", id: "obs", size: 1, collapsed: false },
                ],
              },
              { kind: "panel", id: "activity", size: 1, collapsed: false },
            ],
          },
          { kind: "panel", id: "polls", size: 0.62, collapsed: false },
        ],
      },
    };
    expect(shape(addPanel(full, "counters", { board: 1844, last: 360 }))).toBe("row(chat, column(row(music, obs), activity), column(polls, counters))");
    // Portrait at 1080 × 1920: Activity is the board's width, so Counters goes beside it, the two sharing Activity's room.
    const tall = addPanel(portrait, "counters", { board: 1004, last: 1004 });
    expect(shape(tall)).toBe("column(chat, music, obs, row(activity, counters))");
    expect(sizes(tall, [])).toEqual([3, null, null, 1]);
    expect(sizes(tall, [3])).toEqual([1, 1]);
    // A share the streamer gave the last panel is kept, and the newcomer gets the same.
    const resized = withSizes(landscape, [1], [null, null, 2.5]);
    expect(sizes(addPanel(resized, "polls", { board: 1290, last: 522 }), [1])).toEqual([null, null, 2.5, 2.5]);
    expect(sizes(addPanel(resized, "polls", { board: 1290, last: 522 }), [])).toEqual([1.45, 1]);
  });

  it("keeps each layout's changes to itself; My layout starts as a copy; Reset puts the one on show back", () => {
    const edited = withShown(DEFAULT_DASHBOARD_LAYOUTS, addPanel(landscape, "polls"));
    expect(panelsOn(edited.landscape)).toContain("polls");
    expect(panelsOn(edited.portrait)).not.toContain("polls");
    const mine = chooseLayout(edited, "mine");
    expect(mine).toMatchObject({ chosen: "mine", picked: true });
    expect(shownLayout(mine)).toEqual(edited.landscape);
    const reset = resetShown(mine, { width: 1080, height: 1920 });
    expect(shownLayout(reset)).toEqual(defaultLayout("portrait"));
    expect(panelsOn(reset.landscape)).toContain("polls");
  });
});

describe("narrowLayout (UX-010): the layout as drawn in a narrow window", () => {
  const panel = (id: DashboardPanelId, size: number | null = null): LayoutNode => ({ kind: "panel", id, size, collapsed: false });
  // The audit's full board: Chat | Music beside OBS over Activity | Counters.
  const full: DashboardLayout = {
    root: {
      kind: "split",
      direction: "row",
      size: 1,
      children: [
        panel("chat", 1.45),
        {
          kind: "split",
          direction: "column",
          size: 1.6,
          children: [{ kind: "split", direction: "row", size: null, children: [panel("music"), panel("obs")] }, panel("activity", 1)],
        },
        panel("counters", 0.6),
      ],
    },
  };
  const shape = (node: LayoutNode | null): string =>
    !node ? "empty" : node.kind === "panel" ? node.id : `${node.direction}(${node.children.map(shape).join(", ")})`;

  it("leaves a layout alone where it is comfortable (R1366's board)", () => {
    const drawn = narrowLayout(full, 1294);
    expect(drawn.form).toBeNull();
    expect(drawn.layout).toBe(full);
  });

  it("draws two columns, Chat on the left and the rest stacked, at half a 1920 screen (H960)", () => {
    const drawn = narrowLayout(full, 888);
    expect(drawn.form).toBe("two");
    expect(shape(drawn.layout.root)).toBe("row(chat, column(music, obs, activity, counters))");
    const right = drawn.layout.root!.kind === "split" ? drawn.layout.root!.children[1]! : null;
    expect(right?.size).toBeCloseTo(1.6);
  });

  it("draws one column, Chat first, below 760 px (N720), and Activity keeps a share", () => {
    const moved: DashboardLayout = { root: { kind: "split", direction: "row", size: 1, children: [panel("activity", 1), panel("chat", 1)] } };
    const drawn = narrowLayout(moved, 648);
    expect(drawn.form).toBe("one");
    expect(shape(drawn.layout.root)).toBe("column(chat, activity)");
    expect(drawn.layout.root!.kind === "split" && drawn.layout.root!.children.map((c) => c.size)).toEqual([3, 1]);
  });

  it("keeps a folded panel folded", () => {
    const folded: DashboardLayout = {
      root: { kind: "split", direction: "row", size: 1, children: [panel("chat", 1), { ...panel("music", 1), collapsed: true } as LayoutNode] },
    };
    const drawn = narrowLayout(folded, 600);
    expect(drawn.layout.root!.kind === "split" && drawn.layout.root!.children[1]).toMatchObject({ id: "music", collapsed: true });
  });

  it("stacks a row inside Portrait's column only when it is too narrow, and never changes the saved layout", () => {
    const portrait = defaultLayout("portrait");
    const withRow: DashboardLayout = {
      root: {
        kind: "split",
        direction: "column",
        size: 1,
        children: [panel("chat", 3), { kind: "split", direction: "row", size: null, children: [panel("music"), panel("obs")] }, panel("activity", 1)],
      },
    };
    const saved = JSON.stringify(withRow);
    expect(narrowLayout(withRow, 900).form).toBeNull();
    expect(shape(narrowLayout(withRow, 500).layout.root)).toBe("column(chat, music, obs, activity)");
    expect(JSON.stringify(withRow)).toBe(saved);
    expect(narrowLayout(portrait, 500).form).toBeNull();
  });

  it("leaves the default Landscape layout alone at the plan's 1100 px window", () => {
    expect(narrowLayout(defaultLayout("landscape"), 1028).form).toBeNull();
    expect(comfortWidth(defaultLayout("landscape").root!)).toBe(570);
  });
});
