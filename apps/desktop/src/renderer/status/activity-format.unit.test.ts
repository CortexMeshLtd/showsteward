/** The Activity panel's working-out (D-19 to D-22, D-25, D-28): the list as entries arrive, the tabs, the queue's marks and Replay, and Run now's list. */
import { ACTIVITY_LIMITS, CATCH_UP_EVENT, type ActivityEntry, type QueueState, type RuleView } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { entryLook, eventPlays, feedRows, filterActivity, mergeActivity, offerLabel, runNowItems, runNowLines } from "./activity-format.js";

const entry = (id: string, at: number, over: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id,
  at,
  group: "alerts",
  icon: "heart",
  tone: "alert",
  words: [{ text: id, bold: true }],
  test: false,
  eventId: id,
  offer: null,
  ...over,
});

const item = (jobId: string, eventId: string, over: Record<string, unknown> = {}) => ({
  jobId,
  ruleId: "r",
  ruleName: "Follow alert",
  ruleKind: "alert" as const,
  eventId,
  eventType: "twitch.follow",
  label: `${eventId} alert`,
  test: false,
  priority: 0,
  ...over,
});
const outcome = (jobId: string, eventId: string, kind: "played" | "skipped" | "caught-up" | "not-shown", over: Record<string, unknown> = {}) => ({
  ...item(jobId, eventId, over),
  outcome: kind,
  reason: null,
  at: 0,
  waitedMs: 0,
  ranMs: 10,
  ...over,
});

const queue = (over: Record<string, unknown>): QueueState => ({
  at: 0,
  stopped: false,
  live: true,
  lanes: [
    {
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
    },
  ],
});

describe("the Activity list (D-19)", () => {
  it("replaces on the first message, then puts new entries on top in time order, each once", () => {
    let list = mergeActivity([], { replace: true, entries: [entry("a", 1), entry("c", 3)] });
    expect(list.map((e) => e.id)).toEqual(["c", "a"]);
    list = mergeActivity(list, { replace: false, entries: [entry("d", 4), entry("b", 2)] });
    list = mergeActivity(list, { replace: false, entries: [entry("d", 4)] });
    expect(list.map((e) => e.id)).toEqual(["d", "c", "b", "a"]);
    expect(mergeActivity(list, { replace: true, entries: [] })).toEqual([]);
    // A raid of spam pushes nothing else out.
    for (let i = 0; i < 600; i++) list = mergeActivity(list, { replace: false, entries: [entry(`caught:${i}`, 10 + i, { group: "mod" })] });
    expect(list).toHaveLength(ACTIVITY_LIMITS.maxCaught + 4);
    expect(list.slice(-4).map((e) => e.id)).toEqual(["d", "c", "b", "a"]);
  });
});

describe("the Activity list's tabs and buttons", () => {
  it("has commands and redemptions under All only, and names what a line's button does", () => {
    const list = [entry("f", 3), entry("cmd", 2, { group: "other" }), entry("ban", 1, { group: "mod" })];
    expect(filterActivity(list, "all").map((e) => e.id)).toEqual(["f", "cmd", "ban"]);
    expect(filterActivity(list, "alerts").map((e) => e.id)).toEqual(["f"]);
    expect(offerLabel("shield-mode")).toBe("Turn on shield mode");
  });
});

describe("the queue's marks on each line (D-20, D-28)", () => {
  it("goes by the newest play, offers no Replay where there is none, and keeps the alert's when its wheel spun after it", () => {
    const after = eventPlays(
      queue({
        running: [{ ...item("j9", "now"), startedAt: 0, runningMs: 0 }],
        recent: [outcome("j3", "f1", "caught-up"), outcome("j1", "f1", "played")],
      }),
    );
    // The newest play counts: f1 was caught up after it first played.
    expect(entryLook(entry("f1", 1), after)).toEqual({ chip: { text: "In the catch-up", tone: null }, note: null, replay: { jobId: "j3", label: "f1 alert" } });
    // Gone from the queue's recent list, or never played: nothing to replay. A test says so.
    expect(entryLook(entry("old", 1, { test: true }), after)).toEqual({ chip: { text: "Test", tone: null }, note: null, replay: null });
    expect(entryLook(entry("x", 1, { eventId: null }), eventPlays(null))).toEqual({ chip: null, note: null, replay: null });
    // A redemption whose alert played first and whose wheel spun after: Replay stays the alert's, as a spin can't be replayed (WHEEL4-3).
    const spun = eventPlays(
      queue({
        recent: [
          outcome("j2", "rd1", "played", { label: "Forfeits · viewer1", ruleId: "wheel:wh-abc123", noReplay: "A wheel's spin can't be replayed." }),
          outcome("j1", "rd1", "played", { label: "Reward alert" }),
          outcome("j0", "cmd1", "played", { label: "Forfeits · viewer2", noReplay: "A wheel's spin can't be replayed." }),
        ],
      }),
    );
    expect(entryLook(entry("rd1", 1), spun).replay).toEqual({ jobId: "j1", label: "Reward alert" });
    // A !spin's line has nothing to replay.
    expect(entryLook(entry("cmd1", 1), spun).replay).toBeNull();
  });
});

describe("a catch-up's alerts in the list (D-28)", () => {
  const names = (rows: ReturnType<typeof feedRows>): string[] => rows.map((r) => r.entry?.id ?? r.fold!.text);
  const many = (prefix: string, n: number, newest: number): ActivityEntry[] => Array.from({ length: n }, (_, i) => entry(`${prefix}${i + 1}`, newest - i));
  const caught = (list: readonly ActivityEntry[]) => list.map((e) => outcome(`j-${e.id}`, e.id, "caught-up"));
  const catchUp = (id: string) => outcome(`j-${id}`, id, "played", { eventType: CATCH_UP_EVENT });

  it("folds each catch-up's own, never one alone, and nothing that is only held", () => {
    const [late, early] = [many("b", 6, 300), many("a", 5, 90)];
    const plays = eventPlays(queue({ recent: [catchUp("cu2"), ...caught(late), catchUp("cu1"), ...caught(early)] }));
    expect(names(feedRows([entry("cu2", 310), ...late, entry("cu1", 100), ...early], plays, new Set(["cu1"])))).toEqual([
      ...["cu2", "b1", "b2", "b3", "b4", "and 2 more in the catch-up"],
      ...["cu1", "a1", "a2", "a3", "a4", "a5"],
    ]);
    const held = eventPlays(queue({ held: true, queued: late.map((e) => item(`j-${e.id}`, e.id)) }));
    expect(feedRows(late, held, new Set())).toHaveLength(6);
  });
});

describe("Run now (D-22)", () => {
  const view = (id: string, kind: string, name: string, enabled = true, command?: string): RuleView =>
    ({
      rule: { id, kind, name, enabled, triggers: command ? [{ event: "chat.command", command: { name: command, aliases: [] } }] : [{ event: "manual.fired" }] },
      stats: { runs: 0, lastRunAt: null, lastBy: null, lastResult: null },
      problems: [],
    }) as unknown as RuleView;

  it("lists the wheels that are switched on, as Spin and the name", () => {
    expect(runNowItems([view("c1", "command", "GG", true, "gg")], "", [{ id: "wh-forfeits1", name: "Forfeits" }]).items.map((i) => i.label)).toEqual([
      "!gg",
      "Spin Forfeits",
    ]);
  });

  it("offers the raffle only while it is switched on, and even with nothing else to run (decision 68)", () => {
    expect(runNowItems([], "raff", [], true).items).toEqual([{ id: "raffle", label: "Start a Coins raffle", kind: "raffle", hint: "raffle" }]);
    expect(runNowItems([], "", [], false).items.map((i) => i.kind)).not.toContain("raffle");
    // With nothing else switched on, the raffle alone is something to run, not "nothing is switched on".
    expect(runNowLines([], "zzz", [], true)).toEqual([{ item: null, label: 'Nothing matches "zzz".' }]);
  });

  it("says Looking… until the list comes, and how many more there are to type for (UX-009)", () => {
    expect(runNowLines(null, "")).toEqual([{ item: null, label: "Looking…" }]);
    const many = Array.from({ length: 33 }, (_, i) => view(`m${i}`, "custom", `Rule ${String(i).padStart(2, "0")}`));
    const lines = runNowLines(many, "");
    expect(lines).toHaveLength(31);
    expect(lines.at(-1)).toEqual({ item: null, label: "and 3 more: type to find them" });
  });
});
