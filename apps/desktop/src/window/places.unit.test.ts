import type { WindowPlace, WindowsSettings } from "@showsteward/core";
import { describe, expect, it } from "vitest";
import { createWindowPlaces } from "./places.js";

const MONITOR = { id: 1, label: "DELL", x: 0, y: 0, width: 1920, height: 1080, scale: 1 };
const place = (x: number): WindowPlace => ({
  monitor: MONITOR,
  x,
  y: 80,
  width: 1280,
  height: 800,
  maximized: false,
  fullScreen: false,
  offEdge: false,
});

function setup(saved: WindowsSettings | null, more: { read?: () => Promise<WindowsSettings>; save?: () => Promise<unknown> } = {}) {
  const sent: WindowsSettings[] = [];
  const failed: unknown[] = [];
  const places = createWindowPlaces({
    saved,
    read: more.read ?? (() => Promise.reject(new Error("not asked"))),
    save: (value) => {
      sent.push(value);
      return more.save?.() ?? Promise.resolve();
    },
    notSaved: (err) => failed.push(err),
  });
  return { places, sent, failed };
}

describe("where the windows were", () => {
  it("the compact strip and the extra windows are kept beside each other", async () => {
    const { places, sent } = setup({ places: {}, compactMode: false, openExtras: ["window01"] });
    places.setCompact(true);
    await places.settled();
    expect(sent.at(-1)).toEqual({ places: {}, compactMode: true, openExtras: ["window01"] });
    places.setOpenExtras(["window02"]);
    await places.settled();
    expect(sent.at(-1)).toEqual({ places: {}, compactMode: true, openExtras: ["window02"] });
  });

  it("places that could not be read are asked for again before anything is saved over them", async () => {
    let answers = false;
    const before: WindowsSettings = { places: { dashboard: place(1), studio: place(2) }, compactMode: true, openExtras: ["window01"] };
    const { places, sent, failed } = setup(null, { read: () => (answers ? Promise.resolve(before) : Promise.reject(new Error("no answer"))) });
    places.keep("dashboard", place(3));
    await places.settled();
    expect(failed).toHaveLength(1);
    expect(sent).toEqual([]);
    answers = true;
    places.keep("panels-1", place(4));
    await places.settled();
    expect(sent).toEqual([{ places: { dashboard: place(3), studio: place(2), "panels-1": place(4) }, compactMode: true, openExtras: ["window01"] }]);
  });

  it("closing waits for the saves still on their way, and a failed one is told", async () => {
    let fail = (_err: Error): void => undefined;
    const { places, failed } = setup({ places: {}, compactMode: false, openExtras: [] }, { save: () => new Promise((_, reject) => (fail = reject)) });
    places.keep("dashboard", place(1));
    let done = false;
    const settled = places.settled().then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    fail(new Error("gone"));
    await settled;
    expect(failed).toHaveLength(1);
  });
});
