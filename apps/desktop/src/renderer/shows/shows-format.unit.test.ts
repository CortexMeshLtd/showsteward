import { describe, expect, it } from "vitest";
import type { ActionNode, RunningShow, Show, ShowPart } from "@showsteward/protocol";
import { NO_LABELS } from "../rules/rule-words.js";
import { doneFold, foldSummary, longLength, partChips, partClock, partLength, questionWords, runningView, shortLength } from "./shows-format.js";

const MIN = 60_000;
const part = (n: number, patch: Partial<ShowPart> = {}): ShowPart => ({
  id: `pt-00000${n}`,
  name: `Part ${n}`,
  things: [],
  minutes: null,
  movesOn: false,
  ...patch,
});
const show = (...parts: ShowPart[]): Show => ({ id: "sh-000001", name: "Normal stream", parts, goLive: false, endStream: false });
const running = (patch: Partial<RunningShow> = {}): RunningShow => ({
  show: "sh-000001",
  part: "pt-000001",
  startedAt: 0,
  partStartedAt: 0,
  been: [],
  busy: false,
  staying: false,
  movesAt: null,
  waitsForPanic: false,
  problems: [],
  ...patch,
});
const entries = (s: Show) => [{ show: s, rev: 1, missingScenes: [] }];

describe("lengths", () => {
  it("says whole hours and what is over them", () => {
    expect([60, 90].map(shortLength)).toEqual(["1 h", "1 h 30 min"]);
    expect([60, 90].map(longLength)).toEqual(["1 hour", "1 hour 30 minutes"]);
  });

  it("says what happens when a part is over", () => {
    expect(partLength(part(1, { minutes: 10, movesOn: true }), false)).toEqual({ text: "10 minutes", then: "moves on by itself" });
    expect(partLength(part(1), false)).toEqual({ text: "No length", then: "waits for Next" });
    expect(partLength(part(1, { minutes: 5, movesOn: true }), true).then).toBe("the last part");
  });
});

describe("the clock of a part", () => {
  const twenty = part(2, { minutes: 20 });
  it("is right after the PC slept, and never over the whole length when its clock went back", () => {
    expect(partClock(twenty, 0, 10 * 60 * MIN)?.text).toBe("+9:40:00");
    expect(partClock(twenty, 5 * MIN, 0)).toMatchObject({ text: "20:00", percent: 0 });
  });
});

describe("the show under way", () => {
  const s = show(
    part(1, { name: "Starting soon", minutes: 10, movesOn: true }),
    part(2, { name: "Chat", minutes: 20 }),
    part(3, { name: "Ending", minutes: 1, movesOn: true }),
  );
  it("offers Stay here for the last minute before the Core moves on, also when the part's time was up already", () => {
    const moves = (movesAt: number | null, now: number) => runningView(entries(s), running({ movesAt }), now)?.movesOnTo ?? null;
    expect(moves(10 * MIN, 8 * MIN)).toBeNull();
    expect(moves(10 * MIN, 9 * MIN)).toBe("Moves on to Chat by itself");
    expect(moves(10 * MIN, 10 * MIN - 500)).toBe("Moves on to Chat by itself");
    // Panic was undone at 25 minutes.
    expect(moves(26 * MIN, 25 * MIN)).toBe("Moves on to Chat by itself");
    // Told to stay, or the Core waits for an answer or for panic.
    expect(moves(null, 9.5 * MIN)).toBeNull();
  });
  it("draws nothing once the part it is in has been taken out", () => {
    expect(runningView(entries(s), running({ part: "pt-000009" }), 0)).toBeNull();
  });
  it("folds only the parts done before this one (UX-047)", () => {
    const seven = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => part(n, { name: ["Starting soon", "Chat", "Build", "Tour", "Ideas", "Break", "Nether", "End"][n - 1]! }));
    // Nothing done yet, or only after this one (after Back): nothing folds.
    expect(doneFold(seven, running({ part: "pt-000001" }))).toBeNull();
    expect(doneFold(seven, running({ part: "pt-000001", been: ["pt-000002"] }))).toBeNull();
    // A part skipped with Go to keeps its row: only the done ones fold.
    expect(doneFold(seven, running({ part: "pt-000004", been: ["pt-000001", "pt-000003"] }))).toEqual({
      ids: ["pt-000001", "pt-000003"],
      text: "2 parts done · Starting soon to Build",
    });
  });
});

describe("what a part does, as chips", () => {
  it("names the scene, the playlist, the category and the rule", () => {
    const act = (action: string, params: Record<string, unknown>): ActionNode => ({ type: "action", action, params });
    const labels = { ...NO_LABELS, playlistName: () => "Wind down", ruleName: () => "!hype" };
    const things = [
      act("obs.switch-scene", { scene: "Just Chatting" }),
      act("music.play", { playlist: "pl1", when: "now" }),
      act("music.control", { do: "lower", percent: 20, seconds: 1 }),
      {
        type: "sequence" as const,
        stopOnError: false,
        steps: [act("twitch.set-title", { title: "Nether" }), act("twitch.set-category", { category: "Minecraft" })],
      },
      act("rule.run", { rule: "r1" }),
    ].map((action, i) => ({ id: `th-00000${i}`, action }));
    expect(partChips(part(1, { things }), labels, []).map((c) => c.text)).toEqual([
      "Just Chatting",
      "Playlist: Wind down",
      "Music lower",
      "Title: Nether",
      "Category: Minecraft",
      "Run !hype",
    ]);
  });
});

describe("the questions", () => {
  const q = { id: "q1", show: "sh-000001" };
  it("says only what is known when going live", () => {
    const live = (scene: string | null, title: string | null, category: string | null) => questionWords({ ...q, kind: "go-live", scene, title, category }).body;
    expect(live("Starting Soon", "Building the nether hub", "Minecraft")).toBe(
      'ShowSteward switches OBS to "Starting Soon", then presses Start Streaming. You will be live as "Building the nether hub", in Minecraft.',
    );
    expect(live(null, null, "Minecraft")).toBe("ShowSteward presses Start Streaming in OBS. You will be live in Minecraft.");
    expect(live(null, null, null)).toBe("ShowSteward presses Start Streaming in OBS.");
  });
});

describe("the questions at the end", () => {
  const q = { id: "q1", show: "sh-000001" };
  it("count the viewers, known or not, and the parts to go", () => {
    expect(questionWords({ ...q, kind: "end-stream", viewers: 1 }).body).toMatch(/^You are live with 1 viewer\. /);
    expect(questionWords({ ...q, kind: "end-stream", viewers: null }).body).toMatch(/^You are live\. /);
    expect(questionWords({ ...q, kind: "end-early", part: "Chat", partsLeft: 2 }).body).toMatch(/^You are in Chat, with 2 parts to go\. /);
  });
});

describe("a closed Settings fold (UX-019)", () => {
  const act = (action: string, params: Record<string, unknown>): ActionNode => ({ type: "action", action, params });

  it("says how long something shown or hidden stays", () => {
    expect(foldSummary(act("obs.set-source-visible", { scene: "Starting Soon", source: "Countdown", visible: true }))).toBe("Stays on until a part hides it");
    expect(foldSummary(act("obs.set-source-visible", { source: "Cam", visible: false }))).toBe("Stays hidden until a part shows it");
    expect(foldSummary(act("overlay.widget.show", { widget: "w1", to: "on", forMs: 30_000 }))).toBe("Shown for 30 seconds, then back");
    expect(foldSummary(act("counter.show", { counter: "deaths", to: "off" }))).toBe("Stays hidden until a part shows it");
    expect(foldSummary(act("overlay.emote-wall", { to: "toggle" }))).toBe("The other way round from now, until a part changes it");
    expect(foldSummary(act("obs.set-muted", { input: "Mic/Aux", muted: true }))).toBe("Stays muted until a part unmutes it");
  });

  it("says whether the next thing waits for an animation or a sound", () => {
    expect(foldSummary(act("overlay.animation", { animation: "a" }))).toBe("The next thing waits for it to finish");
    expect(foldSummary(act("sound.play", { wait: false }))).toBe("Carries on without waiting for it");
  });

  it("counts the steps in a group, groups in groups by what they hold", () => {
    const wait: ActionNode = { type: "wait", ms: 1_000 };
    expect(foldSummary({ type: "parallel", branches: [] })).toBe("Nothing in it yet");
    expect(foldSummary({ type: "parallel", branches: [wait, { type: "sequence", steps: [wait, wait], stopOnError: false }] })).toBe("3 steps in it");
    expect(foldSummary({ type: "random", choices: [{ weight: 1, action: wait }] })).toBe("1 step in it");
  });
});
