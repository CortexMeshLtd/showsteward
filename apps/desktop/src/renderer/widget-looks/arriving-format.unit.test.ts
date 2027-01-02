import { LOOK_LIMITS, type AlertsTried, type ArrivedLookInfo, type LeavingLook } from "@showsteward/protocol";
import { setSpelling } from "@showsteward/ui";
import { afterEach, describe, expect, it } from "vitest";
import { drawnState, insideRows, pageTooBig, standing, standingLine } from "./arriving-format.js";

const look = (more: Partial<ArrivedLookInfo> = {}): ArrivedLookInfo =>
  ({ state: "ready", type: "goal", name: "Goal bar", hash: "a", errors: 0, ...more }) as ArrivedLookInfo;

afterEach(() => setSpelling("en-GB"));

describe("HTML on its way in (S-O38, S-O52 to S-O54)", () => {
  it("can be kept only once it has been drawn, and says so when it is slow", () => {
    expect(drawnState(null)).toMatchObject({ seen: false, cant: null });
    expect(drawnState({ state: "shown" })).toMatchObject({ seen: false, cant: null });
    expect(drawnState({ state: "shown", ms: 1 })).toMatchObject({ seen: true, cant: null, row: { title: "Quick to draw" } });
    expect(drawnState({ state: "shown", ms: LOOK_LIMITS.draw.mostMs + 1 })).toMatchObject({
      seen: true,
      cant: null,
      row: { tone: "warn", title: "Slow to draw" },
    });
    expect(drawnState({ state: "shown", ms: 1, moves: { fps: 12, still: 60 } })).toMatchObject({
      seen: true,
      row: { tone: "warn", title: "This drops frames while it moves" },
    });
    expect(drawnState({ state: "undrawn", why: "error" })).toMatchObject({ seen: false, cant: "undrawn" });
    expect(drawnState({ state: "stuck" })).toMatchObject({ seen: false, cant: "stuck", row: { tone: "bad", title: "It never finishes drawing" } });
    expect([standing(look(), "stuck"), standingLine(look(), "stuck")]).toEqual(["bad", "For goal bars · it never finishes drawing"]);
  });

  it("can be kept for alerts only once it has been drawn as every kind, and names those nobody would see (decision 72)", () => {
    const drawn = (more: Partial<AlertsTried>) => drawnState({ state: "shown", ms: 1, alerts: { done: true, stuck: null, blank: [], ...more } }, "alert");
    expect(drawnState({ state: "shown", ms: 1 }, "alert")).toMatchObject({ seen: false, cant: null, row: { title: "Drawing it as every kind of alert" } });
    expect(drawn({ done: false })).toMatchObject({ seen: false, cant: null });
    expect(drawn({})).toMatchObject({ seen: true, cant: null, unseen: null });
    expect(drawn({ stuck: "donation" })).toMatchObject({ seen: false, cant: "stuck", row: { title: "It never finishes drawing a donation" } });
    const hidden = drawn({ blank: ["donation"] });
    expect(hidden).toMatchObject({ seen: true, cant: null, unseen: { tone: "warn", title: "Its words can't be seen in one kind of alert" } });
    const rows = insideRows("alert", { bytes: 1, files: [], source: { html: "", css: "" } }, hidden.row, hidden.unseen);
    expect(rows.slice(-2).map((r) => r.title)).toEqual(["Quick to draw", "Its words can't be seen in one kind of alert"]);
  });
});

describe("HTML on its way out (S-O51)", () => {
  const leaving = (id: string, pageBytes: number, says: LeavingLook["says"] = []): LeavingLook =>
    ({ id, name: id, type: "goal", pageBytes, says, why: null }) as unknown as LeavingLook;

  it("counts only the ticked ones against the room in a page", () => {
    const check = { looks: [leaving("a", 60), leaving("b", 60)], lookRoomBytes: 100 };
    expect(pageTooBig(check, new Set(["a"]))).toBeNull();
    expect(pageTooBig(check, new Set(["a", "b"]))).toContain("too big for a page");
  });
});
