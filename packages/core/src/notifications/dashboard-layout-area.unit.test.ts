/** The dashboard-layout settings area: version 1 files (columns) migrate to the tree of decision 42, and what cannot be used is tidied. */
import {
  DEFAULT_DASHBOARD_LAYOUTS,
  MAX_EXTRA_WINDOW_NAME,
  MAX_EXTRA_WINDOWS,
  parseDashboardLayouts,
  type DashboardLayout,
  type LayoutNode,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { dashboardLayoutArea } from "./area.js";

const shape = (layout: DashboardLayout | null): string => {
  const of = (node: LayoutNode): string => (node.kind === "panel" ? node.id : `${node.direction}(${node.children.map(of).join(", ")})`);
  return layout?.root ? of(layout.root) : "empty";
};

describe("the dashboard-layout area", () => {
  it("migrates a version 1 file: each column becomes a column in a row, keeping widths, heights and folds", () => {
    const v1 = {
      chosen: "mine",
      picked: true,
      landscape: {
        columns: [
          { width: 1.45, panels: [{ id: "chat", height: 1, collapsed: false }] },
          {
            width: 1,
            panels: [
              { id: "music", height: null, collapsed: false },
              { id: "obs", height: null, collapsed: true },
              { id: "activity", height: 1, collapsed: false },
            ],
          },
        ],
      },
      portrait: {
        columns: [
          {
            width: 1,
            panels: [
              { id: "chat", height: 3 },
              { id: "activity", height: 1 },
            ],
          },
        ],
      },
      mine: {
        columns: [
          { width: 2, panels: [{ id: "chat", height: 1 }] },
          { width: 1, panels: [{ id: "counters", height: null }] },
        ],
      },
    };
    // As the settings store does: each migration on the file's plain JSON, then the area's check.
    expect(dashboardLayoutArea.version).toBe(2);
    const step = dashboardLayoutArea.migrations?.find((m) => m.from === 1);
    const value = dashboardLayoutArea.parse(JSON.parse(JSON.stringify(step!.migrate(v1))));
    expect(value).toMatchObject({ chosen: "mine", picked: true });
    // Landscape as it was drawn: the same as the new default, with OBS still folded.
    expect(value.landscape).toEqual({
      root: {
        kind: "split",
        direction: "row",
        size: 1,
        children: [
          { kind: "panel", id: "chat", size: 1.45, collapsed: false },
          {
            kind: "split",
            direction: "column",
            size: 1,
            children: [
              { kind: "panel", id: "music", size: null, collapsed: false },
              { kind: "panel", id: "obs", size: null, collapsed: true },
              { kind: "panel", id: "activity", size: 1, collapsed: false },
            ],
          },
        ],
      },
    });
    // One column: a column at the root.
    expect(shape(value.portrait)).toBe("column(chat, activity)");
    expect(shape(value.mine)).toBe("row(chat, counters)");
    expect(value.mine!.root).toMatchObject({ children: [{ size: 2 }, { size: 1 }] });
  });

  it("fills in what a partial file leaves out, and tidies what it cannot use", () => {
    expect(parseDashboardLayouts({})).toEqual(DEFAULT_DASHBOARD_LAYOUTS);
    const tidied = parseDashboardLayouts({
      chosen: "mine",
      picked: true,
      mine: {
        root: {
          kind: "split",
          direction: "row",
          children: [
            // A panel from a newer copy, one listed twice, a split left with one panel, and one inside another the same way.
            { kind: "panel", id: "hype-board" },
            {
              kind: "split",
              direction: "column",
              size: 2,
              children: [
                { kind: "panel", id: "chat", size: 1 },
                { kind: "panel", id: "chat" },
              ],
            },
            {
              kind: "split",
              direction: "row",
              children: [
                { kind: "panel", id: "obs", size: -5, collapsed: true },
                { kind: "panel", id: "music" },
              ],
            },
          ],
        },
      },
    });
    expect(shape(tidied.mine)).toBe("row(chat, obs, music)");
    expect(tidied.mine!.root).toMatchObject({ children: [{ id: "chat", size: 2 }, { id: "obs", collapsed: true }, { id: "music" }] });
    // Too many side by side, and splits too deep: brought within the limits.
    const panel = (id: string): object => ({ kind: "panel", id });
    const split = (direction: string, ...children: object[]): object => ({ kind: "split", direction, children });
    const wide = parseDashboardLayouts({ landscape: { root: split("row", ...["chat", "music", "obs", "activity", "counters"].map(panel)) } });
    expect(shape(wide.landscape)).toBe("row(chat, music, obs, activity)");
    const deep = parseDashboardLayouts({
      landscape: {
        root: split(
          "row",
          panel("chat"),
          split("column", panel("music"), split("row", panel("obs"), split("column", panel("activity"), split("row", panel("counters"), panel("polls"))))),
        ),
      },
    });
    expect(shape(deep.landscape)).toBe("row(chat, column(music, row(obs, column(activity, counters, polls))))");
    // My layout chosen but missing: Landscape rather than nothing.
    expect(parseDashboardLayouts({ chosen: "mine" }).chosen).toBe("landscape");
    expect(() => parseDashboardLayouts({ chosen: "compact" })).toThrow();
    expect(() => parseDashboardLayouts({ landscape: { root: { kind: "split", direction: "diagonal", children: [] } } })).toThrow();
    expect(() => parseDashboardLayouts({ landscape: { columns: "chat" } })).toThrow();
  });
});

describe("the extra windows (D-60, D-61)", () => {
  const layout = {
    root: {
      kind: "split",
      direction: "row",
      children: [
        { kind: "panel", id: "chat" },
        { kind: "panel", id: "from-a-later-version" },
      ],
    },
  };

  it("a file from before them has none, and keeps its layouts", () => {
    const { windows: _none, ...before } = DEFAULT_DASHBOARD_LAYOUTS;
    expect(parseDashboardLayouts(before)).toEqual(DEFAULT_DASHBOARD_LAYOUTS);
  });

  it("keeps each with its name and the panels this version has", () => {
    const { windows } = parseDashboardLayouts({ windows: [{ id: "window01", name: "  Chat\nand more ", layout }] });
    expect(windows).toEqual([{ id: "window01", name: "Chat and more", layout: { root: { kind: "panel", id: "chat", size: null, collapsed: false } } }]);
  });

  it("one that can't be used takes neither the others nor the dashboard with it, and there is an end to them", () => {
    const good = { id: "window01", name: "Chat", layout };
    const read = parseDashboardLayouts({
      picked: true,
      windows: [
        { ...good, id: "../studio" },
        { ...good, id: "window02", layout: { root: 5 } },
        null,
        good,
        { ...good, name: "Again" },
        { id: "window03", name: 7, layout: { root: null } },
        { ...good, id: "window04", name: "x".repeat(200) },
      ],
    });
    expect(read.picked).toBe(true);
    expect(read.windows.map((w) => [w.id, w.name])).toEqual([
      ["window01", "Chat"],
      ["window03", "Window"],
      ["window04", "x".repeat(MAX_EXTRA_WINDOW_NAME)],
    ]);
    expect(parseDashboardLayouts({ windows: { window01: good } }).windows).toEqual([]);
    const many = Array.from({ length: MAX_EXTRA_WINDOWS + 5 }, (_, i) => ({ ...good, id: `window${i}` }));
    expect(parseDashboardLayouts({ windows: many }).windows).toHaveLength(MAX_EXTRA_WINDOWS);
  });
});
