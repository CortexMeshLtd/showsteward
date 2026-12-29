import { describe, expect, it } from "vitest";
import { QUEUE_LIMITS, type QueueLaneState } from "@showsteward/protocol";
import { gapSpoken, gapText, laneNow, laneNowSpoken, waitChoices, waitingMoreText, waitingThatFit, waitLabel } from "./queues-format.js";
import { addressNow, pageWidthOf, STUDIO_SIDEBAR, studioRouteOf, studioTitle, TAKING_TURNS } from "./studio-routes.js";

const item = (label: string, test = false) => ({
  jobId: label,
  ruleId: "r",
  ruleName: label,
  ruleKind: "alert" as const,
  eventId: "e",
  eventType: "channel.follow",
  label,
  test,
  priority: 0,
});

function lane(over: Partial<QueueLaneState> = {}): QueueLaneState {
  return {
    id: "alerts",
    label: "Alerts",
    mode: "one-at-a-time",
    paused: false,
    held: false,
    heldBy: null,
    heldCounts: { total: 0, byEventType: {}, test: 0 },
    heldSince: null,
    heldCatchUp: null,
    heldApart: 0,
    heldPastLimit: 0,
    lastCatchUp: null,
    running: [],
    queued: [],
    recent: [],
    ...over,
  };
}

const waiting = (label: string, position: number, test = false) => ({
  ...item(label, test),
  position,
  ageMs: 0,
  awaitingApproval: false,
  keptForNextStream: false,
});

describe("S-18 settings words", () => {
  it("says the gap and the longest wait in plain words", () => {
    expect([0, 500, 1000, 2000, 3500].map(gapText)).toEqual(["No gap", "0.5 s", "1 s", "2 s", "3.5 s"]);
    expect([0, 1000, 2500].map(gapSpoken)).toEqual(["no gap", "1 second", "2.5 seconds"]);
    expect([30_000, 60_000, 90_000, 5 * 60_000, 60 * 60_000].map(waitLabel)).toEqual(["30 seconds", "1 minute", "1 minute 30 seconds", "5 minutes", "1 hour"]);
  });

  it("offers waits inside the Core's limits, in order, and keeps a saved one that is not among them", () => {
    const usual = waitChoices(5 * 60_000);
    expect(usual.map((c) => c.ms)).toEqual([...usual.map((c) => c.ms)].sort((a, b) => a - b));
    expect(usual.every((c) => c.ms >= QUEUE_LIMITS.minAlertWaitMs && c.ms <= QUEUE_LIMITS.maxAlertWaitMs)).toBe(true);
    expect(usual.filter((c) => c.ms === 5 * 60_000)).toHaveLength(1);
    expect(waitChoices(7 * 60_000).find((c) => c.ms === 7 * 60_000)?.label).toBe("7 minutes");
  });
});

describe("S-18 Right now", () => {
  it("shows what plays, every waiting one in order, and tests as tests; the sentence names three and counts the rest", () => {
    const now = laneNow(
      lane({
        running: [{ ...item("alexplays gifted 5"), startedAt: 0, runningMs: 0 }],
        queued: [waiting("third", 3), waiting("first", 1, true), waiting("second", 2), waiting("fourth", 4), waiting("fifth", 5)],
      }),
      true,
    );
    expect(now).toEqual({ playing: ["alexplays gifted 5"], waiting: ["first (test)", "second", "third", "fourth", "fifth"], status: null, known: true });
    expect(laneNowSpoken(now)).toBe("Playing: alexplays gifted 5. Next: first (test), second, third, and 2 more.");
  });

  it("says sounds that play together are together, only when the lane runs them together and two or more play", () => {
    const two = laneNow(
      lane({ running: ["Applause", "Airhorn"].map((l) => ({ ...item(l), startedAt: 0, runningMs: 0 })), queued: [waiting("Boop", 1)] }),
      true,
    );
    expect(laneNowSpoken(two, true)).toBe("Playing together: Applause, Airhorn. Next: Boop.");
    expect(laneNowSpoken(two, false)).toBe("Playing: Applause, Airhorn. Next: Boop.");
    const one = laneNow(lane({ running: [{ ...item("Applause"), startedAt: 0, runningMs: 0 }] }), true);
    expect(laneNowSpoken(one, true)).toBe("Playing: Applause.");
  });

  it("says when a lane is held or paused, and when nothing waits", () => {
    expect(laneNow(lane({ held: true, paused: true }), true).status).toBe("Held");
    expect(laneNow(lane({ paused: true }), true).status).toBe("Paused");
    expect(laneNowSpoken(laneNow(lane({ paused: true }), true))).toBe("Paused. Nothing waiting.");
    expect(laneNowSpoken(laneNow(lane({}), true))).toBe("Nothing waiting.");
  });

  it("never says nothing is waiting before the lane is read, or while the background service is gone", () => {
    expect(laneNow(undefined, true)).toEqual({ playing: [], waiting: [], status: null, known: false });
    const gone = laneNow(lane({ running: [{ ...item("alexplays gifted 5"), startedAt: 0, runningMs: 0 }], paused: true }), false);
    expect(gone).toEqual({ playing: [], waiting: [], status: null, known: false });
    expect(laneNowSpoken(gone)).toBe("Not known.");
  });
});

describe("S-18 Right now: chips on one line (UX-061)", () => {
  // The owner's portrait monitor: the Alerts lane has about 350 px; the raid chip is cut at 220.
  const portrait = { room: 350, gap: 6, fixed: [220, 14], more: 80 };

  it("shows every waiting chip, with no count, when all of them fit", () => {
    expect(waitingThatFit({ room: 1000, gap: 6, fixed: [180, 14], waiting: [100, 120, 90], more: 80 })).toBe(3);
    // Exactly the room: 180 + 14 + 100 + 120 + 90 and four gaps of 6 is 528.
    expect(waitingThatFit({ room: 528, gap: 6, fixed: [180, 14], waiting: [100, 120, 90], more: 80 })).toBe(3);
  });

  it('leaves room for "+N waiting" when some are left out, so the count is never cut', () => {
    // Two would fit alone (432), but not with the count after them (518): one, then the count (392).
    expect(waitingThatFit({ room: 500, gap: 6, fixed: [180, 14], waiting: [100, 120, 90], more: 80 })).toBe(1);
    // Seven alerts on the portrait monitor: none fit beside the raid, so only the count shows.
    expect(waitingThatFit({ ...portrait, waiting: [130, 150, 120, 110, 140, 160, 120] })).toBe(0);
    expect(waitingMoreText(7)).toBe("+7 waiting");
  });

  it("counts from the gaps between chips, and works with nothing playing", () => {
    expect(waitingThatFit({ room: 206, gap: 6, fixed: [], waiting: [100, 100], more: 80 })).toBe(2);
    expect(waitingThatFit({ room: 205, gap: 6, fixed: [], waiting: [100, 100], more: 80 })).toBe(1);
    expect(waitingThatFit({ room: 500, gap: 6, fixed: [], waiting: [], more: 80 })).toBe(0);
  });
});

describe("inside a theme in the Studio (S-O06, S-O84)", () => {
  it("is a page of Themes, whatever is open in it, and says in the title bar what it is", () => {
    const names = { alertLabel: () => undefined, commandName: () => undefined };
    for (const at of ["", "/goal", "/tags", "/alerts", "/files", "/goal/html", "/goal/widget/w1/html", "/alert/cheer/2/versions"]) {
      const route = `#overlay-themes/own-mine${at}`;
      expect([studioRouteOf(route), studioTitle(route, names)], at).toEqual(["overlay-themes", "Studio · Theme"]);
    }
  });
});

describe("S-18 in the Studio", () => {
  it("is the second tab of Alerts, and where it was until decision 99 opens it", () => {
    const names = { alertLabel: () => undefined, commandName: () => undefined };
    expect(addressNow("#queues")).toBe(TAKING_TURNS);
    expect(addressNow("#queues/anything")).toBe(TAKING_TURNS);
    for (const hash of ["#queues", TAKING_TURNS]) {
      expect([studioRouteOf(hash), studioTitle(hash, names), pageWidthOf(hash)], hash).toEqual(["alerts", "Studio · Alerts · Taking turns", "settings"]);
    }
    // An alert's own pages are as they were.
    expect([addressNow("#alerts/alert-cheer"), pageWidthOf("#alerts/alert-cheer"), pageWidthOf("#alerts")]).toEqual([
      "#alerts/alert-cheer",
      "full",
      "settings",
    ]);
    expect(studioTitle("#alerts/alert-cheer/variations", names)).toBe("Studio · Alerts · Sizes");
    expect(STUDIO_SIDEBAR.flatMap((g) => g.entries).map((e) => e.label)).not.toContain("Queues");
  });
});
