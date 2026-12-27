import { describe, expect, it } from "vitest";
import type { ActionNode, RunningShow, Show, ShowPart } from "@showsteward/protocol";
import { NO_LABELS } from "../rules/rule-words.js";
import { studioTitle } from "../studio/studio-routes.js";
import {
  clock,
  doneFold,
  foldSummary,
  longLength,
  partChips,
  partClock,
  partLength,
  partLook,
  questionWords,
  readShowsRoute,
  runningView,
  spokenMove,
  shortLength,
  showLine,
  spokenPart,
  tickMs,
} from "./shows-format.js";

const MIN = 60_000;
const act = (action: string, params: Record<string, unknown>): ActionNode => ({ type: "action", action, params });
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

describe("routes", () => {
  it("reads the show and the part, and leaves the check's page alone", () => {
    expect(readShowsRoute("#running-order")).toEqual({ show: null, part: null });
    expect(readShowsRoute("#running-order/sh-000001")).toEqual({ show: "sh-000001", part: null });
    expect(readShowsRoute("#running-order/sh-000001/pt-000002")).toEqual({ show: "sh-000001", part: "pt-000002" });
    expect(readShowsRoute("#running-order/check")).toEqual({ show: null, part: null });
  });
});

describe("the Studio's title", () => {
  const lookups = {
    alertLabel: () => undefined,
    commandName: () => undefined,
    partName: (s: string, p: string) => (s === "sh-000001" && p === "pt-000001" ? "Starting soon" : undefined),
  };
  it("names the part that is open", () => {
    expect(studioTitle("#running-order/sh-000001/pt-000001", lookups)).toBe("Studio · Running order · Starting soon");
    expect(studioTitle("#running-order/sh-000001/pt-000009", lookups)).toBe("Studio · Running order");
    expect(studioTitle("#running-order/sh-000001", lookups)).toBe("Studio · Running order");
    expect(studioTitle("#running-order/check", lookups)).toBe("Studio · Running order · Pre-show check");
  });
});

describe("lengths", () => {
  it("says minutes and hours as the drawings do", () => {
    expect([10, 60, 90, 120, 1440].map(shortLength)).toEqual(["10 min", "1 h", "1 h 30 min", "2 h", "24 h"]);
    expect([1, 10, 60, 90, 120].map(longLength)).toEqual(["1 minute", "10 minutes", "1 hour", "1 hour 30 minutes", "2 hours"]);
  });
  it("adds up a show, and says when only some of it is planned", () => {
    expect(showLine(show(part(1, { minutes: 10 }), part(2, { minutes: 20 }), part(3, { minutes: 120 }), part(4, { minutes: 5 })))).toBe("4 parts · 2 h 35 min");
    expect(showLine(show(part(1, { minutes: 10 }), part(2)))).toBe("2 parts · 10 min planned");
    expect(showLine(show(part(1)))).toBe("1 part");
    expect(showLine(show())).toBe("No parts yet");
  });
  it("says what happens when a part is over", () => {
    expect(partLength(part(1, { minutes: 10, movesOn: true }), false)).toEqual({ text: "10 minutes", then: "moves on by itself" });
    expect(partLength(part(1), false)).toEqual({ text: "No length", then: "waits for Next" });
    expect(partLength(part(1, { minutes: 5, movesOn: true }), true).then).toBe("the last part");
  });
});

describe("the clock of a part", () => {
  const twenty = part(2, { minutes: 20 });
  it("counts down, then up", () => {
    expect(clock(2 * 60 * MIN - 12_000)).toBe("1:59:48");
    expect(partClock(twenty, 0, 7 * MIN + 20_000)).toMatchObject({ text: "12:40", under: "left of 20 min", over: false, percent: 37 });
    expect(partClock(twenty, 0, 20 * MIN)).toMatchObject({ text: "0:00", over: false, percent: 100 });
    expect(partClock(twenty, 0, 20 * MIN + 1_000)).toMatchObject({ text: "+0:01", over: true });
    expect(partClock(twenty, 0, 24 * MIN + 10_000)).toMatchObject({ text: "+4:10", under: "over 20 min", over: true, percent: 100 });
  });
  it("is right after the PC slept, and never over the whole length when its clock went back", () => {
    expect(partClock(twenty, 0, 10 * 60 * MIN)?.text).toBe("+9:40:00");
    expect(partClock(twenty, 5 * MIN, 0)).toMatchObject({ text: "20:00", percent: 0 });
  });
  it("is not there for a part with no length", () => {
    expect(partClock(part(1), 0, MIN)).toBeNull();
    expect(tickMs({ clock: null })).toBeNull();
  });
});

describe("the show under way", () => {
  const s = show(
    part(1, { name: "Starting soon", minutes: 10, movesOn: true }),
    part(2, { name: "Chat", minutes: 20 }),
    part(3, { name: "Ending", minutes: 1, movesOn: true }),
  );
  it("names the parts around the one it is in", () => {
    const view = runningView(entries(s), running({ part: "pt-000002" }), MIN);
    expect(view).toMatchObject({ where: "Part 2 of 3", next: { name: "Ending" }, previous: { name: "Starting soon" } });
    expect(spokenPart(view!)).toBe("Now in Chat, part 2 of 3. Planned for 20 minutes.");
  });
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
  it("says it is about to move on, with the button only where there is one", () => {
    expect(spokenMove("Moves on to Chat by itself", true)).toBe('Moves on to Chat by itself within a minute. "Stay here" is on the panel.');
    expect(spokenMove("Moves on to Chat by itself", false)).toBe("Moves on to Chat by itself within a minute.");
  });
  it("draws nothing when the show or the part it names isn't there", () => {
    expect(runningView([], running(), 0)).toBeNull();
    expect(runningView(entries(s), running({ part: "pt-000009" }), 0)).toBeNull();
  });
  it("ticks the parts that were done, also ones after this one when you went back", () => {
    const now = running({ part: "pt-000001", been: ["pt-000002"] });
    expect(s.parts.map((p) => partLook(p, now))).toEqual(["now", "was", "later"]);
  });
  it("folds the parts done before this one into one row, named first to last (UX-047)", () => {
    const seven = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => part(n, { name: ["Starting soon", "Chat", "Build", "Tour", "Ideas", "Break", "Nether", "End"][n - 1]! }));
    const at7 = running({ part: "pt-000007", been: ["pt-000001", "pt-000002", "pt-000003", "pt-000004", "pt-000005", "pt-000006"] });
    expect(doneFold(seven, at7)).toEqual({
      ids: ["pt-000001", "pt-000002", "pt-000003", "pt-000004", "pt-000005", "pt-000006"],
      text: "6 parts done · Starting soon to Break",
    });
    expect(doneFold(seven, running({ part: "pt-000002", been: ["pt-000001"] }))?.text).toBe("1 part done · Starting soon");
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
  const labels = { ...NO_LABELS, playlistName: () => "Wind down", ruleName: () => "!hype" };
  const chips = (actions: ActionNode[], missing: string[] = []) =>
    partChips(part(1, { things: actions.map((action, i) => ({ id: `th-00000${i}`, action })) }), labels, missing).map((c) => [c.text, c.warn === true]);
  it("uses the drawing's words", () => {
    expect(
      chips([
        act("obs.switch-scene", { scene: "Just Chatting" }),
        act("music.play", { playlist: "pl1", when: "now" }),
        act("music.control", { do: "lower", percent: 20, seconds: 1 }),
        act("chat.send", { text: "Hi" }),
        act("twitch.set-category", { category: "Minecraft" }),
        act("rule.run", { rule: "r1" }),
      ]).map(([text]) => text),
    ).toEqual(["Just Chatting", "Playlist: Wind down", "Music lower", "Message", "Category: Minecraft", "Run !hype"]);
  });
  it("shows the title and the category of one thing side by side", () => {
    const both: ActionNode = {
      type: "sequence",
      stopOnError: false,
      steps: [act("twitch.set-title", { title: "Nether" }), act("twitch.set-category", { category: "Minecraft" })],
    };
    expect(chips([both]).map(([text]) => text)).toEqual(["Title: Nether", "Category: Minecraft"]);
  });
  it("warns about a scene that has gone and something not finished", () => {
    expect(chips([act("obs.switch-scene", { scene: "Gameplay" }), act("chat.send", { text: " " })], ["Gameplay"])).toEqual([
      ['No scene "Gameplay" in OBS now', true],
      ["Not finished: Send a message in chat", true],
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
  it("counts viewers and parts", () => {
    expect(questionWords({ ...q, kind: "end-stream", viewers: 1 }).body).toMatch(/^You are live with 1 viewer\./);
    expect(questionWords({ ...q, kind: "end-stream", viewers: null }).body).toMatch(/^You are live\. /);
    expect(questionWords({ ...q, kind: "end-early", part: "Chat", partsLeft: 2 }).body).toMatch(/^You are in Chat, with 2 parts to go\./);
    expect(questionWords({ ...q, kind: "end-early", part: "Chat", partsLeft: 1 }).body).toMatch(/with 1 part to go/);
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

  it("says nothing when the row's name and line already say it all", () => {
    expect(foldSummary(act("counter.add", { counter: "deaths", amount: 1 }))).toBeNull();
    expect(foldSummary({ type: "set", name: "x", template: "y" })).toBeNull();
  });
});
