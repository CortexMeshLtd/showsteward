/** The Activity panel's working-out (D-19 to D-22, D-25, D-28): the list as entries arrive, the tabs, the queue's marks and Replay, and Run now's list. */
import { ACTIVITY_LIMITS, CATCH_UP_EVENT, type ActivityEntry, type QueueState, type RuleView } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  emptyText,
  entryClass,
  entryLook,
  eventPlays,
  feedRows,
  filterActivity,
  mergeActivity,
  offerLabel,
  runNowEmpty,
  runNowItems,
  runNowLines,
} from "./activity-format.js";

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

  it("filters by tab (commands and redemptions show under All only), and says D-25's line before anything happened", () => {
    const list = [entry("f", 3), entry("cmd", 2, { group: "other" }), entry("ban", 1, { group: "mod" }), entry("live", 0, { group: "system" })];
    expect(filterActivity(list, "all").map((e) => e.id)).toEqual(["f", "cmd", "ban", "live"]);
    expect(filterActivity(list, "alerts").map((e) => e.id)).toEqual(["f"]);
    expect(filterActivity(list, "mod").map((e) => e.id)).toEqual(["ban"]);
    expect(filterActivity(list, "system").map((e) => e.id)).toEqual(["live"]);
    expect(emptyText("all", false)).toBe("Follows, subs, donations and commands will appear here.");
    expect(emptyText("mod", false)).toBe("Follows, subs, donations and commands will appear here.");
    expect(emptyText("mod", true)).toMatch(/^Nothing from your moderators yet\./);
  });
});

describe("the queue's marks on each line (D-20, D-28)", () => {
  it("marks held alerts Held with no Replay, caught-up ones In the catch-up with Replay, and says when one was skipped", () => {
    const queued = (jobId: string, eventId: string) => ({ ...item(jobId, eventId), position: 1, ageMs: 0, awaitingApproval: false, keptForNextStream: false });
    const held = eventPlays(queue({ held: true, queued: [queued("j1", "f1")] }));
    expect(entryLook(entry("f1", 1), held)).toEqual({ chip: { text: "Held", tone: "warn" }, note: null, replay: null });

    const after = eventPlays(
      queue({
        running: [{ ...item("j9", "now"), startedAt: 0, runningMs: 0 }],
        recent: [outcome("j3", "f1", "caught-up"), outcome("j2", "f2", "skipped"), outcome("j1", "f1", "played")],
      }),
    );
    // The newest play counts: f1 was caught up after it first played.
    expect(entryLook(entry("f1", 1), after)).toEqual({ chip: { text: "In the catch-up", tone: null }, note: null, replay: { jobId: "j3", label: "f1 alert" } });
    expect(entryLook(entry("f2", 1), after)).toEqual({ chip: null, note: "Skipped", replay: { jobId: "j2", label: "f2 alert" } });
    const missed = eventPlays(queue({ recent: [outcome("j1", "f1", "not-shown")] }));
    expect(entryLook(entry("f1", 1), missed)).toEqual({ chip: null, note: "Not shown: no overlay in OBS", replay: { jobId: "j1", label: "f1 alert" } });
    const left = eventPlays(queue({ recent: [outcome("j1", "f1", "not-shown", { reason: "Not shown: the Breaks layout has no alerts" })] }));
    expect(entryLook(entry("f1", 1), left).note).toBe("Not shown: the Breaks layout has no alerts");
    expect(entryLook(entry("now", 1), after)).toEqual({ chip: { text: "Playing", tone: "accent" }, note: null, replay: null });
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
    expect([offerLabel("start-recording"), offerLabel("obs-settings"), offerLabel("shield-mode"), offerLabel(null)]).toEqual([
      "Start recording",
      "Open OBS settings",
      "Turn on shield mode",
      null,
    ]);
  });
});

describe("a catch-up's alerts in the list (D-28)", () => {
  const names = (rows: ReturnType<typeof feedRows>): string[] => rows.map((r) => r.entry?.id ?? r.fold!.text);
  const many = (prefix: string, n: number, newest: number): ActivityEntry[] => Array.from({ length: n }, (_, i) => entry(`${prefix}${i + 1}`, newest - i));
  const caught = (list: readonly ActivityEntry[]) => list.map((e) => outcome(`j-${e.id}`, e.id, "caught-up"));
  const catchUp = (id: string) => outcome(`j-${id}`, id, "played", { eventType: CATCH_UP_EVENT });

  it("lists the newest four, folds the rest into one line where they are, and shows them when it is opened", () => {
    const alerts = many("a", 8, 90);
    const list = [entry("new", 200), entry("cu", 100), ...alerts.slice(0, 5), entry("!hype", 85.5, { group: "other", eventId: "cmd" }), ...alerts.slice(5)];
    const plays = eventPlays(queue({ recent: [catchUp("cu"), ...caught(alerts)] }));
    expect(names(feedRows(list, plays, new Set()))).toEqual(["new", "cu", "a1", "a2", "a3", "a4", "and 4 more in the catch-up", "!hype"]);
    expect(names(feedRows(list, plays, new Set(["cu"])))).toEqual([
      ...["new", "cu", "a1", "a2", "a3", "a4", "and 4 more in the catch-up"],
      ...["a5", "!hype", "a6", "a7", "a8"],
    ]);
  });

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
  const rules = [
    view("t1", "timer", "Ko-fi link"),
    view("c1", "command", "Hype", true, "hype"),
    view("x1", "custom", "Confetti burst"),
    view("c2", "command", "GG", true, "gg"),
    view("off", "command", "Off", false, "off"),
    view("a1", "alert", "Follow alert"),
  ];

  it("lists commands, then rules, then timers that are switched on, and narrows them as you type", () => {
    expect(runNowItems(rules, "").items.map((i) => [i.label, i.hint])).toEqual([
      ["!gg", "command"],
      ["!hype", "command"],
      ["Confetti burst", "rule"],
      ["Ko-fi link", "timer"],
    ]);
    expect(runNowItems(rules, "!hy").items.map((i) => i.id)).toEqual(["c1"]);
    expect(runNowItems(rules, "KO-FI").items.map((i) => i.id)).toEqual(["t1"]);
    expect(runNowEmpty("zzz", true)).toBe('Nothing matches "zzz".');
    expect(runNowEmpty("", false)).toBe("No commands, rules or timers are switched on yet. Make one in Studio.");
  });

  it("lists the wheels switched on last, as Spin and the name (S-44)", () => {
    const wheels = [{ id: "wh-forfeits1", name: "Forfeits" }];
    expect(runNowItems(rules, "", wheels).items.at(-1)).toEqual({ id: "wh-forfeits1", label: "Spin Forfeits", kind: "wheel", hint: "wheel" });
    expect(runNowItems(rules, "forf", wheels).items.map((i) => i.label)).toEqual(["Spin Forfeits"]);
    expect(runNowItems([], "", wheels).items).toHaveLength(1);
  });

  it("offers Start a Coins raffle after the wheels, only while the raffle is switched on (decision 68)", () => {
    const wheels = [{ id: "wh-forfeits1", name: "Forfeits" }];
    expect(
      runNowItems(rules, "", wheels, true)
        .items.slice(-2)
        .map((i) => i.label),
    ).toEqual(["Spin Forfeits", "Start a Coins raffle"]);
    expect(runNowItems(rules, "", wheels, false).items.map((i) => i.kind)).not.toContain("raffle");
    expect(runNowItems(rules, "raff", wheels, true).items).toEqual([{ id: "raffle", label: "Start a Coins raffle", kind: "raffle", hint: "raffle" }]);
    // With nothing else switched on, the raffle alone is something to run, not "nothing is switched on".
    expect(runNowLines([], "zzz", [], true)).toEqual([{ item: null, label: 'Nothing matches "zzz".' }]);
  });

  it("as a menu's lines (UX-009): Looking… until the list comes, what can be run, the rest to type for, and why there is nothing", () => {
    expect(runNowLines(null, "")).toEqual([{ item: null, label: "Looking…" }]);
    expect(runNowLines(rules, "!hy")).toEqual([{ item: { id: "c1", label: "!hype", kind: "command", hint: "command" }, label: "!hype" }]);
    expect(runNowLines(rules, "zzz")).toEqual([{ item: null, label: 'Nothing matches "zzz".' }]);
    expect(runNowLines([], "")).toEqual([{ item: null, label: "No commands, rules or timers are switched on yet. Make one in Studio." }]);
    const many = Array.from({ length: 33 }, (_, i) => view(`m${i}`, "custom", `Rule ${String(i).padStart(2, "0")}`));
    const lines = runNowLines(many, "");
    expect(lines).toHaveLength(31);
    expect(lines.at(-1)).toEqual({ item: null, label: "and 3 more: type to find them" });
  });
});

describe("giveaway lines (decision 68, D-57)", () => {
  it("marks giveaway and raffle lines for the accent gift, and keeps a tone's own colour", () => {
    expect(entryClass({ id: "giveaway:abc", tone: null })).toBe("ev ev-giveaway");
    expect(entryClass({ id: "giveaway:abc", tone: "warn" })).toBe("ev warn");
    expect(entryClass({ id: "follow:1", tone: null })).toBe("ev");
  });
});
