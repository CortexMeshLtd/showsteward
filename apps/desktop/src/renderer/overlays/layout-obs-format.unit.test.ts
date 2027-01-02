import { describe, expect, it } from "vitest";
import type { OverlayLayoutInfo, OverlayLayoutObs, OverlayLayoutsState, OverlayScene } from "@showsteward/protocol";
import { deleteObs, inObsLine, renameObsWords, whenWords } from "./layout-obs-format.js";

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

it("doesn't say where a source is while OBS is closed, and counts the scenes that have lost it", () => {
  expect(inObsLine({ ...STATE, obsOpen: false }, "main").note).toMatch(/^OBS isn't open/);
  const lost = withObs("main", obs("ShowSteward Overlay: Gameplay", [placed("Gameplay"), placed("Starting Soon")]));
  expect(inObsLine(lost, "main").status?.text).toBe("In 2 of 3 scenes");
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
});

describe("rename and delete (S-O28)", () => {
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
