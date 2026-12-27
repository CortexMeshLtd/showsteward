/** Sounds in the alert queue (D-54, decision record 66): the queue row, "Waiting, in turn", Take out, and the toasts. */
import type { QueueLaneState, QueueState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { alertQueueLook, clearedText } from "./alert-queue-format.js";
import {
  droppedSoundsText,
  playingWords,
  queuedSplit,
  replayedText,
  skippedText,
  soundPlayParts,
  takenOutText,
  waitingList,
  waitingWords,
} from "./sound-queue-format.js";

/** A sound's play as the Core puts it in the queue. */
const sound = (jobId: string, name: string, viewer: string, reward = false, paid?: string) => ({
  jobId,
  ruleId: `sound-abc${name.replace(/-/g, "")}`,
  ruleName: `#${name}`,
  ruleKind: "custom" as const,
  eventId: `ev-${jobId}`,
  eventType: "sounds.play",
  label: `#${name} · ${viewer}${reward ? ", a reward" : ""}`,
  test: false,
  ...(paid ? { paid } : {}),
  priority: 0,
});
const follow = (jobId: string, viewer: string) => ({
  jobId,
  ruleId: "r-follow",
  ruleName: "Follow",
  ruleKind: "alert" as const,
  eventId: `ev-${jobId}`,
  eventType: "twitch.follow",
  label: `Follow · ${viewer}`,
  test: false,
  priority: 0,
});
const waiting = <T extends object>(play: T, position: number) => ({ ...play, position, ageMs: 0, awaitingApproval: false, keptForNextStream: false });
const running = <T extends object>(play: T) => ({ ...play, startedAt: 0, runningMs: 0 });

const lane = (over: Partial<QueueLaneState> = {}): QueueLaneState => ({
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
});
const state = (over: Partial<QueueLaneState> = {}): QueueState => ({ at: 0, stopped: false, live: true, lanes: [lane(over)] });

/** D-54's queue: #airhorn playing; a follow, #bonk and a reward's #drumroll waiting. */
const d54 = (): Partial<QueueLaneState> => ({
  running: [running(sound("j0", "airhorn", "tin_can_tom"))],
  queued: [
    waiting(follow("j1", "new_neighbour"), 1),
    waiting(sound("j2", "bonk", "mossy_owl"), 2),
    waiting(sound("j3", "drumroll", "Rookwood", true, "500 points"), 3),
  ],
});

describe("sounds in the alert queue (D-54)", () => {
  it("reads a sound's play from the Core's label, and leaves every other play alone", () => {
    expect(soundPlayParts(sound("j", "airhorn", "tin_can_tom"))).toEqual({ name: "#airhorn", viewer: "tin_can_tom", reward: false });
    expect(soundPlayParts(sound("j", "drum-roll", "Rookwood", true))).toEqual({ name: "#drum-roll", viewer: "Rookwood", reward: true });
    expect(soundPlayParts(follow("j", "new_neighbour"))).toBeNull();
    // A label not in the Core's shape still names the sound, and nobody.
    expect(soundPlayParts({ ...sound("j", "bonk", "x"), label: "something else" })).toEqual({ name: "#bonk", viewer: null, reward: false });
    expect(playingWords(sound("j", "airhorn", "tin_can_tom"))).toBe("tin_can_tom played #airhorn");
    expect(playingWords(follow("j", "new_neighbour"))).toBe("Follow · new_neighbour");
  });

  it("names a playing sound in the row, with its icon, and counts the sounds among those waiting", () => {
    const look = alertQueueLook(state(d54()), true);
    expect(look).toMatchObject({ playing: "tin_can_tom played #airhorn", playingSound: true, waitingLabel: "3 waiting", canSkip: true, canClear: true });
    // A replay of a sound says so, as an alert's does.
    const replay = alertQueueLook(state({ running: [running({ ...sound("j0", "airhorn", "tin_can_tom"), test: true, replay: true })] }), true);
    expect(replay).toMatchObject({ playing: "Replay: tin_can_tom played #airhorn", playingSound: true });
    expect(alertQueueLook(state({ running: [running(follow("j0", "mossy_owl"))] }), true)).toMatchObject({
      playing: "Follow · mossy_owl",
      playingSound: false,
    });
    // The background service is gone: nothing is listed.
    expect(alertQueueLook(state(d54()), false)).toMatchObject({ waiting: [], moreWaiting: 0, playingSound: false });
  });

  it("lists what waits in turn: the one playing first, each with its place, Take out only on a waiting sound", () => {
    const { rows, more } = waitingList(lane(d54()));
    expect(more).toBe(0);
    expect(rows.map((r) => [r.place, r.icon, r.name, r.bold, r.who, r.note])).toEqual([
      [null, "volume", "#airhorn", true, "· tin_can_tom", "playing"],
      [1, "heart", "Follow", false, "· new_neighbour", null],
      [2, "volume", "#bonk", true, "· mossy_owl", null],
      [3, "volume", "#drumroll", true, "· Rookwood, a reward", null],
    ]);
    expect(rows.map((r) => r.takeOut?.title ?? null)).toEqual([null, null, "Take #bonk out", "Take #drumroll out and refund it"]);
    // In the Core's order, whatever order the list came in; past the limit, counted.
    const many = lane({ queued: Array.from({ length: 13 }, (_, i) => waiting(sound(`q${i}`, `s${i}`, "v"), 13 - i)) });
    const listed = waitingList(many);
    expect(listed.rows.map((r) => r.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(listed.rows[0]?.name).toBe("#s12");
    expect(listed.more).toBe(3);
    // One waiting for the streamer's approval, or kept for the next stream, says so.
    const notes = waitingList(
      lane({
        queued: [
          { ...waiting(follow("a", "x"), 1), awaitingApproval: true },
          { ...waiting(follow("b", "y"), 2), keptForNextStream: true },
        ],
      }),
    );
    expect(notes.rows.map((r) => r.note)).toEqual(["waiting for you", "next stream"]);
  });

  it("says what Take out did from the Core's answer", () => {
    const [, , bonk, drumroll] = waitingList(lane(d54())).rows;
    expect(takenOutText(bonk!.takeOut!, 1)).toEqual({ done: true, title: "#bonk taken out of the queue" });
    expect(takenOutText(drumroll!.takeOut!, 1)).toEqual({ done: true, title: "#drumroll taken out, and Rookwood's 500 points refunded" });
    // It played or went in the meantime: nothing was taken out, and nothing is said to be refunded.
    expect(takenOutText(drumroll!.takeOut!, 0)).toEqual({ done: false, title: "#drumroll had already left the queue" });
  });

  it("names what a paid sound's Take out gives back, as the queue carries it", () => {
    const [coins] = waitingList(lane({ queued: [waiting(sound("j4", "boo", "pebble_pip", false, "50 Coins"), 1)] })).rows;
    expect(coins!.takeOut!.title).toBe("Take #boo out and give back 50 Coins");
    expect(takenOutText(coins!.takeOut!, 1)).toEqual({ done: true, title: "#boo taken out, and pebble_pip's 50 Coins given back" });
    // A reward from before the queue carried the amount: the points, without a number.
    const [old] = waitingList(lane({ queued: [waiting(sound("j5", "drumroll", "Rookwood", true), 1)] })).rows;
    expect(takenOutText(old!.takeOut!, 1)).toEqual({ done: true, title: "#drumroll taken out, and Rookwood's points refunded" });
  });

  it("while paused or held, says what is held, split into alerts and sounds", () => {
    expect(waitingWords(lane({ ...d54(), paused: true }))).toBe("3 held: 1 alert, 2 sounds");
    expect(waitingWords(lane({ paused: true, queued: [waiting(sound("a", "bonk", "x"), 1)] }))).toBe("1 sound held");
    // No sound among them: as before.
    expect(waitingWords(lane({ paused: true, queued: [waiting(follow("a", "x"), 1)] }))).toBe("1 waiting");
    // Held: the Core's counts, sounds under "sounds.play".
    const held = lane({
      held: true,
      heldBy: "you",
      heldCounts: { total: 4, byEventType: { "twitch.follow": 1, "sounds.play": 3 }, test: 0 },
      queued: [waiting(follow("a", "x"), 1), ...[2, 3, 4].map((p) => waiting(sound(`s${p}`, "bonk", "x"), p))],
    });
    expect(waitingWords(held)).toBe("4 held: 1 alert, 3 sounds");
    expect(alertQueueLook({ at: 0, stopped: false, live: true, lanes: [held] }, true).waitingLabel).toBe("4 held: 1 alert, 3 sounds");
    expect(waitingWords(lane())).toBeNull();
  });

  it("D-28 with sounds held: the strip and the menu say Catch up in one drops them, and the toast says how many", () => {
    const held = alertQueueLook(
      state({
        held: true,
        heldBy: "you",
        heldSince: null,
        heldCounts: { total: 4, byEventType: { "twitch.follow": 1, "sounds.play": 3 }, test: 0 },
        heldCatchUp: { kinds: [{ kind: "followers", count: 1 }], names: [], more: 0, events: 1 },
      }),
      true,
    );
    expect(held.heldStrip?.detail).toBe('1 follow. "Catch up in one" drops the 3 held sounds, and points paid for them go back.');
    expect(held.heldStrip?.catchUpDescription).toBe(
      "One alert names the alerts that were held. The 3 held sounds are dropped, and points paid for them go back.",
    );
    // No sound held: as before.
    const plain = alertQueueLook(
      state({
        held: true,
        heldBy: "you",
        heldCounts: { total: 1, byEventType: { "twitch.follow": 1 }, test: 0 },
        heldCatchUp: { kinds: [{ kind: "followers", count: 1 }], names: [], more: 0, events: 1 },
      }),
      true,
    );
    expect(plain.heldStrip?.catchUpDescription).toBe("One alert names everything that was held.");
    expect(plain.heldStrip?.detail).toBe("1 follow.");

    expect(droppedSoundsText({ byEventType: { "sounds.play": 3 }, caughtUp: 1, summary: "a follow" })).toBe("3 held sounds weren't played");
    expect(droppedSoundsText({ byEventType: { "sounds.play": 1 }, caughtUp: 1, summary: "a follow" })).toBe("1 held sound wasn't played");
    // Played one by one: the sounds play, so nothing is said.
    expect(droppedSoundsText({ byEventType: { "sounds.play": 3 }, caughtUp: 0, summary: null })).toBeNull();
  });

  it("words Skip, Clear and Replay for a sound", () => {
    expect(skippedText(1, [sound("j", "airhorn", "tin_can_tom")])).toBe("Skipped #airhorn");
    expect(skippedText(1, [follow("j", "x")])).toBe("Skipped");
    expect(skippedText(0, [sound("j", "airhorn", "tin_can_tom")])).toBe("Nothing was playing");

    const before = queuedSplit(lane(d54()));
    expect(before).toEqual({ alerts: 1, sounds: 2 });
    expect(clearedText(3, before)).toBe("Cleared 3: 1 alert and 2 sounds");
    expect(clearedText(2, { alerts: 0, sounds: 2 })).toBe("Cleared 2 waiting sounds");
    // The Core cleared another number than was shown: its number, not a guess at the split.
    expect(clearedText(4, before)).toBe("Cleared 4 waiting alerts");
    expect(clearedText(1, { alerts: 1, sounds: 0 })).toBe("Cleared 1 waiting alert");
    // What viewers paid real money for stays (decision record 70).
    expect(clearedText(3, before, 2)).toBe("Cleared 3. Kept the 2 paid for with real money");
    expect(clearedText(0, before, 1)).toBe("Nothing cleared. Kept the one paid for with real money");

    const played = <T extends object>(o: T) => ({ ...o, outcome: "played" as const, reason: null, at: 1, waitedMs: 0, ranMs: 10 });
    const after = state({ recent: [played(sound("r1", "airhorn", "tin_can_tom")), played(follow("r2", "mossy_owl"))] });
    expect(replayedText(after, "r1", "#airhorn · tin_can_tom")).toBe("#airhorn queued again");
    expect(replayedText(after, "r2", "Follow · mossy_owl")).toBe("Replaying Follow · mossy_owl");
    expect(replayedText(null, "r1", "x")).toBe("Replaying x");
  });
});
