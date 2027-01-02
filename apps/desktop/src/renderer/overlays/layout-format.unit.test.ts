import type { PlayerLayout, PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createHistory, dropPlaces, listedWidgets, namePlace, stepPlace } from "./layout-format.js";
import { sendAlert, sentToast, type AlertTestResult } from "./layout-test-format.js";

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

describe("Undo and Redo (S-O02)", () => {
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

  it("redoes nudges close together to the last of them, and has nothing to redo after a new change", async () => {
    const calls: string[] = [];
    const history = createHistory();
    const step = (label: string, at: number) => ({
      ...{ label, key: "nudge:chat", at },
      undo: () => Promise.resolve(calls.push(`undo ${label}`)),
      redo: () => Promise.resolve(calls.push(`redo ${label}`)),
    });
    history.push(step("first", 1000));
    history.push(step("second", 1500));
    await history.undo();
    await history.redo();
    expect(calls).toEqual(["undo first", "redo second"]);
    await history.undo();
    history.push(step("third", 90_000));
    expect(history.canRedo()).toBe(false);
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
  it("says no overlay page is open when an alert is sent with OBS closed, as for the chat lines, and leaves nothing to play later", async () => {
    const queued: string[] = [];
    // As the Core answers it (alerts-ipc.ts): sent all the same, unless it was only for an open page.
    const core =
      (open: boolean) =>
      ({ id, onlyIfOpen }: { id: string; onlyIfOpen?: true }): Promise<AlertTestResult> => {
        if (onlyIfOpen && !open) return Promise.resolve({ played: [], skipped: [], message: "No test was played.", noPage: true });
        queued.push(id);
        return Promise.resolve({ played: [{ ruleId: id, name: "Gift alert" }], skipped: [], message: "Test gift sent to your overlay." });
      };
    expect(await sendAlert(core(false), "alert-gift")).toEqual(sentToast(0));
    expect(queued).toEqual([]);
    expect(await sendAlert(core(true), "alert-gift")).toEqual({ kind: "done", title: "Test sent. Look at the preview in OBS." });
    expect(queued).toEqual(["alert-gift"]);
  });

  it("gives the Core's reason when an alert didn't play for another cause", async () => {
    const refused = (result: Partial<AlertTestResult>) => () => Promise.resolve({ played: [], skipped: [], message: "The alert has no steps.", ...result });
    expect(await sendAlert(refused({}), "alert-gift")).toEqual({ kind: "warning", title: "The test did not play", text: "The alert has no steps." });
    const skipped = [{ ruleId: "alert-gift", name: "Gift alert", reason: "Alerts are paused." }];
    expect(await sendAlert(refused({ skipped }), "alert-gift")).toMatchObject({ text: "Alerts are paused." });
  });
});
