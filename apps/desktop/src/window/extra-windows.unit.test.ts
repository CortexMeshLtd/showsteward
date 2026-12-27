import { DEFAULT_DASHBOARD_LAYOUTS } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createExtraWindows, extraWindowKey, extraWindowOf, extraWindowRoute } from "./extra-windows.js";

const layouts = (...ids: string[]) => ({ ...DEFAULT_DASHBOARD_LAYOUTS, windows: ids.map((id) => ({ id, name: id, layout: { root: null } })) });

function setup({ stored = ["window01", "window02"], before = [] as string[], dashboard = true } = {}) {
  const pc = { stored: layouts(...stored) as unknown, remembered: before, dashboard, leaving: false, reads: true };
  const there: string[] = [];
  const opened: [string, { editing: boolean; asked: boolean }][] = [];
  const said: string[][] = [];
  const logged: string[] = [];
  const extras = createExtraWindows({
    read: () => (pc.reads ? Promise.resolve(pc.stored) : Promise.reject(new Error("no answer"))),
    openBefore: () => pc.remembered,
    rememberOpen: (ids) => (pc.remembered = [...ids]),
    open: (id, how) => {
      opened.push([id, how]);
      if (!there.includes(id)) there.push(id);
    },
    close: (id) => gone(id),
    openNow: () => [...there],
    dashboardOpen: () => pc.dashboard,
    leaving: () => pc.leaving,
    changed: (open) => said.push([...open]),
    log: (message) => logged.push(message),
  });
  /** As Electron's "closed": the window has already gone. */
  const gone = (id: string): void => {
    const at = there.indexOf(id);
    if (at === -1) return;
    there.splice(at, 1);
    extras.closed(id);
  };
  return { pc, there, opened, said, logged, extras, gone };
}

describe("the streamer's extra windows", () => {
  it("opens the ones that were open with the dashboard, without taking the streamer to them", async () => {
    const { extras, there, opened, said } = setup({ before: ["window02", "window99"] });
    extras.dashboardOpened();
    expect(there).toEqual([]); // the list isn't known yet
    await extras.load();
    expect(opened).toEqual([["window02", { editing: false, asked: false }]]);
    expect(said.at(-1)).toEqual(["window02"]);
    await extras.load();
    expect(opened).toHaveLength(1);
  });

  it("opens only a window that is on the list, whoever asks", async () => {
    const { extras, pc, there, opened } = setup();
    expect(await extras.ask("window01", false)).toBe(true);
    expect(await extras.ask("window99", false)).toBe(false);
    expect(await extras.ask("../studio", false)).toBe(false);
    expect(there).toEqual(["window01"]);
    expect(pc.remembered).toEqual(["window01"]);
    // Just made: the Core has it, and this process hasn't heard yet.
    pc.stored = layouts("window01", "window03");
    expect(await extras.ask("window03", true)).toBe(true);
    expect(opened.at(-1)).toEqual(["window03", { editing: true, asked: true }]);
  });

  it("one the streamer closes stays closed next time; those that close with the dashboard, or with ShowSteward, come back", async () => {
    const { extras, pc, there, gone, said } = setup();
    await extras.load();
    await extras.ask("window01", false);
    await extras.ask("window02", false);
    gone("window01");
    expect(pc.remembered).toEqual(["window02"]);
    expect(said.at(-1)).toEqual(["window02"]);
    pc.dashboard = false;
    extras.dashboardClosed();
    expect([there, pc.remembered]).toEqual([[], ["window02"]]);
    pc.dashboard = true;
    extras.dashboardOpened();
    expect(there).toEqual(["window02"]);
    // Quitting closes the windows in any order.
    pc.leaving = true;
    gone("window02");
    expect(pc.remembered).toEqual(["window02"]);
  });

  it("a deleted window closes, and comes back open when Undo puts it back", async () => {
    const { extras, there } = setup();
    await extras.load();
    await extras.ask("window01", false);
    extras.heard(layouts("window02"));
    expect(there).toEqual([]);
    extras.heard(layouts("window01", "window02"));
    expect(there).toEqual(["window01"]);
  });

  it("a list that can't be read closes nothing, and is asked for again", async () => {
    const { extras, pc, there, logged } = setup({ before: ["window01"] });
    pc.reads = false;
    await extras.load();
    expect([there, logged.length]).toEqual([[], 1]);
    pc.reads = true;
    await extras.load();
    extras.heard("nonsense");
    expect([there, logged.length]).toEqual([["window01"], 2]);
  });

  it("has a key of its own among the windows, and its page is given only its id", () => {
    expect(extraWindowOf(extraWindowKey("window01"))).toBe("window01");
    expect([extraWindowOf("dashboard"), extraWindowOf("mod-view:someone")]).toEqual([null, null]);
    expect([extraWindowRoute("window01", false), extraWindowRoute("window01", true)]).toEqual(["#window01", "#window01/edit"]);
  });
});
