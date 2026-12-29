import { DEFAULT_DASHBOARD_LAYOUTS, type DashboardLayouts, type ExtraWindow } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withoutWindow, withWindow, withWindowLayout, withWindowName } from "./extra-windows-model.js";
import { createLayoutKeeper } from "./layout-keeper.js";
import { addPanel, chooseLayout, panelsOn, removePanel, shownLayout, undoRemove, withShown } from "./layout-model.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const tick = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
/** Portrait chosen, with the Music panel off both layouts. */
const STORED: DashboardLayouts = {
  chosen: "portrait",
  picked: true,
  landscape: removePanel(DEFAULT_DASHBOARD_LAYOUTS.landscape, "music"),
  portrait: removePanel(DEFAULT_DASHBOARD_LAYOUTS.portrait, "music"),
  mine: null,
  windows: [],
};

/** A Core that keeps the layouts, and can be away or refuse. */
function setUp(stored: DashboardLayouts = STORED) {
  const core = { stored, up: true, reads: true, saves: true, sent: 0 };
  let shown: DashboardLayouts = DEFAULT_DASHBOARD_LAYOUTS;
  const refused = vi.fn();
  const keeper = createLayoutKeeper({
    read: () => (core.up && core.reads ? Promise.resolve(core.stored) : Promise.reject(new Error("no answer"))),
    save: (next) => {
      core.sent += 1;
      if (!core.up || !core.saves) return Promise.reject(new Error("no answer"));
      core.stored = next;
      return Promise.resolve();
    },
    show: (next) => (shown = next),
    firstChoice: (l) => chooseLayout(l, "landscape"),
    onRefused: refused,
    retryMs: 100,
  });
  const without = (id: "chat" | "obs" | "activity"): void => keeper.change(withShown(keeper.now(), removePanel(shownLayout(keeper.now()), id)));
  return { core, keeper, refused, shown: () => shown, without };
}

describe("the dashboard's layouts and the background service", () => {
  it("keeps a change made while the service is away, says so on Done, and saves it when the service is back", async () => {
    const { core, keeper, shown, without } = setUp();
    keeper.connected(true);
    await tick();
    core.up = false;
    keeper.connected(false);
    without("obs");
    expect(await keeper.settled()).toBe("waiting");
    expect(core.sent).toBe(0);
    core.up = true;
    keeper.connected(true);
    await tick();
    expect(panelsOn(shown().portrait)).toEqual(["chat", "activity"]);
    expect(core.stored).toEqual(shown());
    expect(await keeper.settled()).toBe("saved");
  });

  it("never saves the usual layouts over the stored ones when the first read fails", async () => {
    const { core, keeper, shown, without } = setUp();
    core.reads = false;
    keeper.connected(true);
    await tick();
    // The window still shows the usual Landscape; its OBS panel is taken off.
    without("obs");
    await tick(250);
    expect(core.sent).toBe(0);
    expect(await keeper.settled()).toBe("waiting");
    core.reads = true;
    await tick(100);
    // Only what was changed went over the stored layouts.
    expect(core.stored.chosen).toBe("portrait");
    expect(core.stored.portrait).toEqual(STORED.portrait);
    expect(panelsOn(core.stored.landscape)).not.toContain("obs");
    expect(shown()).toEqual(core.stored);
  });

  it("says when the service is there but did not take the layout, and tries again with the next change", async () => {
    const { core, keeper, refused, without } = setUp();
    keeper.connected(true);
    await tick();
    core.saves = false;
    without("obs");
    await tick();
    expect(refused).toHaveBeenCalledTimes(1);
    expect(await keeper.settled()).toBe("refused");
    core.saves = true;
    without("activity");
    expect(await keeper.settled()).toBe("saved");
    expect(panelsOn(core.stored.portrait)).toEqual(["chat"]);
  });

  it("chooses by the window's shape the first time, and keeps the choice", async () => {
    const { core, keeper } = setUp(DEFAULT_DASHBOARD_LAYOUTS);
    keeper.connected(true);
    await tick();
    expect(core.stored).toMatchObject({ chosen: "landscape", picked: true });
  });
});

describe("the dashboard and its extra windows, each with a keeper of its own (D-61)", () => {
  const WINDOW: ExtraWindow = { id: "window01", name: "Window 1", layout: { root: null } };

  /** One Core and a keeper for each page. A save is kept when it arrives, told to every page, and answered after that. */
  async function pages(count: number, stored: DashboardLayouts) {
    const core = { stored, sent: 0 };
    /** What waits for the Core: a save to arrive, or its answer. */
    const waiting: (() => void)[] = [];
    const moment = () => new Promise<void>((resolve) => void waiting.push(resolve));
    const keepers = Array.from({ length: count }, () =>
      createLayoutKeeper({
        read: () => Promise.resolve(core.stored),
        save: async (next) => {
          core.sent += 1;
          await moment();
          core.stored = next;
          for (const keeper of keepers) keeper.heard(next);
          await moment();
        },
        show: () => undefined,
        firstChoice: (l) => l,
        onRefused: () => undefined,
        retryMs: 100,
      }),
    );
    for (const keeper of keepers) keeper.connected(true);
    await tick();
    /** Everything sent has arrived and been answered, and what was sent because of it, until nothing waits. */
    const answered = async () => {
      do {
        for (const go of waiting.splice(0)) go();
        await tick(100);
      } while (waiting.length > 0);
    };
    return { core, keepers, answered };
  }

  it("changes made in two windows at the same moment are both kept, and every page shows them", async () => {
    const { core, keepers, answered } = await pages(3, { ...STORED, windows: [WINDOW] });
    const [dashboard, one, two] = keepers as [(typeof keepers)[0], (typeof keepers)[0], (typeof keepers)[0]];
    dashboard.change(withShown(dashboard.now(), removePanel(shownLayout(dashboard.now()), "obs")));
    one.change(withWindowName(one.now(), "window01", "Chat"));
    two.change(withWindowLayout(two.now(), "window01", (now) => addPanel(now, "chat")));
    await answered();
    expect(panelsOn(shownLayout(core.stored))).not.toContain("obs");
    expect(core.stored.windows[0]!.name).toBe("Chat");
    expect(panelsOn(core.stored.windows[0]!.layout)).toEqual(["chat"]);
    for (const keeper of keepers) expect(keeper.now()).toEqual(core.stored);
    // It comes to an end.
    const sent = core.sent;
    await tick(5_000);
    await answered();
    expect(core.sent).toBe(sent);
    expect(sent).toBeLessThan(10);
  });

  it("a window deleted in one page stays deleted while another is changed, and one put back is where it was", async () => {
    const other: ExtraWindow = { ...WINDOW, id: "window02", name: "Window 2" };
    const { core, keepers, answered } = await pages(2, { ...STORED, windows: [WINDOW, other] });
    const [dashboard, extra] = keepers as [(typeof keepers)[0], (typeof keepers)[0]];
    extra.change(withoutWindow(extra.now(), "window01"));
    dashboard.change(withWindowName(dashboard.now(), "window02", "Mixer"));
    await answered();
    expect(core.stored.windows.map((w) => w.name)).toEqual(["Mixer"]);
    dashboard.change(withWindow(dashboard.now(), WINDOW, 0));
    await answered();
    expect(core.stored.windows.map((w) => w.name)).toEqual(["Window 1", "Mixer"]);
  });
});

describe("Undo of Remove", () => {
  it("puts the panel back where it was and keeps what was changed since in the other layouts", () => {
    const before = DEFAULT_DASHBOARD_LAYOUTS.landscape;
    const removed = withShown(DEFAULT_DASHBOARD_LAYOUTS, removePanel(before, "obs"));
    const later = { ...chooseLayout(removed, "portrait"), portrait: removePanel(removed.portrait, "chat") };
    const undone = undoRemove(later, "landscape", "obs", before);
    expect(undone).toEqual({ ...later, landscape: before });
    // The same layout was changed too: that change stays, and the panel comes back.
    const same = { ...removed, landscape: removePanel(removed.landscape, "music") };
    expect(panelsOn(undoRemove(same, "landscape", "obs", before).landscape).sort()).toEqual(["activity", "chat", "obs"]);
  });
});
