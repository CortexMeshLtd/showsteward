/**
 * Wording for the alert queue controls (mock-ups D-20 and D-28): what is playing in the Alerts lane,
 * what is waiting, held or waiting for your approval, and what played lately. While alerts are held,
 * the held strip says what "Catch up in one" would show and which way to let them play is the main
 * one (decision record 36). Pure. The Core's scheduler owns the queue; it sends its state on
 * `queues.state`.
 */
import { CATCH_UP_MAIN_FROM, catchUpSummary, type HeldRelease, type QueueLaneState, type QueueOutcome, type QueueState } from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";
import { catchUpSoundsNote, heldSounds, isSoundPlay, playingWords, waitingList, waitingWords, type WaitingRow } from "./sound-queue-format.js";

/** How many recent alerts the panel lists for Replay. */
export const RECENT_SHOWN = 5;
/** How many alerts waiting for approval are listed; the rest are counted. */
export const APPROVALS_SHOWN = 3;
/** How many held alerts are listed (D-28 lists each one, marked "Held"); the rest are counted. */
export const HELD_SHOWN = 8;
/** Roughly how long one alert takes with the usual gap, for "about 1 minute". */
const ONE_BY_ONE_MS = 8_000;

/** D-28's held strip: what is held, and the two ways to let it play. */
export interface HeldStrip {
  /** "Alerts are held: 8 are waiting until you let them play". */
  title: string;
  /** "3 follows, 2 subs and 500 bits. Held since 20:51."; null while nothing is held yet. */
  detail: string | null;
  /** Past the hold limit, in plain words; null when under it. */
  limitNote: string | null;
  /** "Catch up in one" can be offered: something held would go into a catch-up. */
  canCatchUp: boolean;
  /** Which button is the main one (S-18 "Letting held alerts play", from 3 held). */
  main: "catch-up" | "one-by-one";
  /** "about 1 minute": how long playing them one by one takes. */
  oneByOneTime: string | null;
  /** The ⋯ menu: "Alerts are held · 8 waiting". */
  menuHeading: string;
  /** The ⋯ menu's line under "Catch up in one": what it does, held sounds included (D-54). */
  catchUpDescription: string;
  /** The ⋯ menu's notes: "1 alert", "about 1 min". */
  catchUpHint: string;
  oneByOneHint: string | null;
}

export interface AlertQueueLook {
  /** The queue is known (the Core has sent its state). */
  known: boolean;
  /** What is playing now, e.g. "alexplays gifted 5", "tin_can_tom played #airhorn"; null when nothing is. */
  playing: string | null;
  /** What is playing is a sound (D-54): its chip has the sound's icon. */
  playingSound: boolean;
  /** "2 waiting", or while paused or held with a sound among them "4 held: 1 alert, 3 sounds"; null when nothing waits. */
  waitingLabel: string | null;
  /** D-54 "Waiting, in turn": what plays now, then each waiting one in order; `moreWaiting` are not listed. */
  waiting: WaitingRow[];
  moreWaiting: number;
  paused: boolean;
  held: boolean;
  /** The panic button is holding them (D-38): they can't be let go from here, only by its Undo. */
  heldByPanic: boolean;
  /** While held: what is being held, in words. */
  heldText: string | null;
  /** While held: D-28's strip. */
  heldStrip: HeldStrip | null;
  /** While held: each held alert, newest first, marked "Held". */
  heldItems: { jobId: string; label: string; test: boolean; at: number }[];
  /** Held but not listed. */
  moreHeld: number;
  canSkip: boolean;
  canClear: boolean;
  approvals: { jobId: string; label: string }[];
  /** Waiting for approval but not listed. */
  moreApprovals: number;
  /** `catchUp`: the catch-up alert itself, with what it held. `chip`: "In the catch-up". */
  recent: { jobId: string; label: string; outcome: string; at: number; test: boolean; catchUp: string | null; chip: string | null }[];
}

/** A replay is run as a test (nothing goes outside again), but it is what the streamer pressed, so it is called that. */
const testWord = (item: { replay?: boolean | undefined }): string => (item.replay ? "Replay" : "Test");

/**
 * Why a play had its turn and nobody saw it: the Core's own words when the layout on stream leaves it
 * out ("Not shown: the Breaks layout has no alerts"), else that the overlay was not open in OBS.
 */
export const notShownWords = (reason: string | null): string => (reason?.startsWith("Not shown: ") ? reason : "Not shown: no overlay in OBS");

const OUTCOME_WORDS: Readonly<Record<Exclude<QueueOutcome["outcome"], "not-shown">, string>> = {
  played: "Played",
  dropped: "Did not play",
  skipped: "Skipped",
  "timed-out": "Waited too long",
  bundled: "Joined with other follows",
  "caught-up": "In the catch-up",
};
const outcomeWords = (o: Pick<QueueOutcome, "outcome" | "reason">): string => (o.outcome === "not-shown" ? notShownWords(o.reason) : OUTCOME_WORDS[o.outcome]);

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function alertsLane(state: QueueState | null): QueueLaneState | null {
  return state?.lanes.find((lane) => lane.id === "alerts") ?? null;
}

/** "about 1 minute" / "about 3 minutes" for `n` alerts played one by one. */
export function oneByOneTime(n: number, short = false): string {
  const minutes = Math.max(1, Math.round((n * ONE_BY_ONE_MS) / 60_000));
  return `about ${minutes} ${short ? "min" : minutes === 1 ? "minute" : "minutes"}`;
}

function heldStrip(lane: QueueLaneState, release: HeldRelease): HeldStrip {
  // Test plays are counted apart from real ones; both wait.
  const n = lane.heldCounts.total + lane.heldCounts.test;
  const all = n + lane.heldPastLimit;
  const since = lane.heldSince === null ? "" : ` Held since ${timeOfDay(lane.heldSince)}.`;
  const apart = lane.heldCatchUp && lane.heldApart > 0 ? ` ${count(lane.heldApart, "more plays", "more play")} on its own after it.` : "";
  const what = lane.heldCatchUp ? `${capital(catchUpSummary(lane.heldCatchUp.kinds, "window"))}.` : "";
  // D-54: "Catch up in one" gathers the alerts and drops the held sounds.
  const soundsNote = lane.heldCatchUp ? catchUpSoundsNote(heldSounds(lane)) : null;
  const wait = lane.heldBy === "after-panic" ? ` ${all === 1 ? "It waits" : "They wait"} until you let ${all === 1 ? "it" : "them"} play.` : since;
  const detail = all === 0 ? null : `${what}${apart}${wait}${soundsNote ? ` ${soundsNote}` : ""}`.trim() || null;
  const canCatchUp = lane.heldCatchUp !== null;
  const afterPanic = lane.heldBy === "after-panic";
  return {
    title: afterPanic
      ? `${count(all, "alert", "alerts")} arrived while panic was on`
      : all === 0
        ? "Alerts are held. New ones wait until you let them play."
        : `Alerts are held: ${count(all, "is", "are")} waiting until you let them play`,
    detail,
    limitNote:
      lane.heldPastLimit > 0
        ? `ShowSteward holds up to 500 alerts on their own. The ${lane.heldPastLimit === 1 ? "one after that counts" : `${lane.heldPastLimit} others after that count`} in "Catch up in one" but cannot play one by one.`
        : null,
    canCatchUp,
    main: canCatchUp && release === "catch-up" && all >= CATCH_UP_MAIN_FROM ? "catch-up" : "one-by-one",
    oneByOneTime: n > 0 ? oneByOneTime(n) : null,
    menuHeading: all === 0 ? "Alerts are held" : `Alerts are held · ${all} waiting`,
    catchUpDescription: soundsNote
      ? `One alert names the alerts that were held. ${catchUpSoundsNote(heldSounds(lane), true) ?? ""}`
      : lane.heldApart > 0
        ? "One alert names the alerts that were held. The others play after it, one by one."
        : "One alert names everything that was held.",
    catchUpHint: lane.heldApart > 0 ? `${1 + lane.heldApart} alerts` : "1 alert",
    oneByOneHint: n > 0 ? oneByOneTime(n, true) : null,
  };
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * `connected`: while the background service is gone the last queue is old news, so nothing is known.
 * `release` is S-18's "Letting held alerts play"; "catch-up" until the settings are known.
 */
export function alertQueueLook(state: QueueState | null, connected: boolean, release: HeldRelease = "catch-up"): AlertQueueLook {
  const lane = connected ? alertsLane(state) : null;
  if (!lane) {
    return {
      known: false,
      playing: null,
      playingSound: false,
      waitingLabel: null,
      waiting: [],
      moreWaiting: 0,
      paused: false,
      held: false,
      heldByPanic: false,
      heldText: null,
      heldStrip: null,
      heldItems: [],
      moreHeld: 0,
      canSkip: false,
      canClear: false,
      approvals: [],
      moreApprovals: 0,
      recent: [],
    };
  }
  const running = lane.running[0];
  const waiting = lane.queued.length;
  const approvals = lane.queued.filter((q) => q.awaitingApproval);
  const strip = lane.held && lane.heldBy !== "panic" ? heldStrip(lane, release) : null;
  // While held, what waits is what is held: the newest first, as Activity lists it.
  const held = lane.held ? [...lane.queued].reverse() : [];
  const recent = lane.recent.slice(0, RECENT_SHOWN);
  const last = lane.lastCatchUp;

  const list = waitingList(lane);
  return {
    known: true,
    playing: running ? `${running.test ? `${testWord(running)}: ` : ""}${playingWords(running)}` : null,
    playingSound: running ? isSoundPlay(running) : false,
    waitingLabel: waitingWords(lane),
    waiting: list.rows,
    moreWaiting: list.more,
    paused: lane.paused,
    held: lane.held,
    heldByPanic: lane.heldBy === "panic",
    heldText: strip?.title ?? null,
    heldStrip: strip,
    heldItems: held.slice(0, HELD_SHOWN).map((q) => ({ jobId: q.jobId, label: q.label, test: q.test, at: Math.max(0, (state?.at ?? 0) - q.ageMs) })),
    moreHeld: Math.max(0, held.length - HELD_SHOWN + (lane.held ? lane.heldPastLimit : 0)),
    canSkip: lane.running.length > 0,
    // Rules waiting their turn are in no lane yet, and Clear takes them too (decision record 70).
    canClear: waiting > 0 || (state?.startsWaiting ?? 0) > 0,
    approvals: approvals.slice(0, APPROVALS_SHOWN).map((q) => ({ jobId: q.jobId, label: q.label })),
    moreApprovals: Math.max(0, approvals.length - APPROVALS_SHOWN),
    recent: recent.map((o) => {
      const catchUp = last && o.eventId === last.eventId ? last.summary : null;
      const caught = o.outcome === "caught-up";
      return {
        jobId: o.jobId,
        label: catchUp ? "Catch-up" : o.label,
        outcome: caught ? "" : o.test ? `${testWord(o)} · ${outcomeWords(o)}` : catchUp && o.outcome === "played" ? "" : outcomeWords(o),
        at: o.at,
        test: o.test,
        catchUp,
        chip: caught ? OUTCOME_WORDS["caught-up"] : null,
      };
    }),
  };
}

/**
 * The toast after Clear. `before`: the alerts and sounds that waited when it was pressed; when the Core cleared
 * that many and sounds were among them, it says so: "Cleared 3: 1 alert and 2 sounds" (D-54). `kept`: left waiting,
 * as a viewer paid real money for each (decision record 70).
 */
export function clearedText(cleared: number, before?: { alerts: number; sounds: number }, kept = 0): string {
  if (kept > 0) return `${cleared === 0 ? "Nothing cleared" : `Cleared ${cleared}`}. Kept ${kept === 1 ? "the one" : `the ${kept}`} paid for with real money`;
  if (cleared === 0) return "Nothing was waiting";
  if (before && before.sounds > 0 && before.alerts + before.sounds === cleared)
    return before.alerts === 0
      ? `Cleared ${count(cleared, "waiting sound", "waiting sounds")}`
      : `Cleared ${cleared}: ${count(before.alerts, "alert", "alerts")} and ${count(before.sounds, "sound", "sounds")}`;
  return `Cleared ${count(cleared, "waiting alert", "waiting alerts")}`;
}

/** The toast after letting held alerts play: caught up in one, or one by one. */
export function releasedText(result: { total: number; test: number; caughtUp?: number; summary?: string | null }): string {
  const n = result.total + result.test;
  if (result.summary && (result.caughtUp ?? 0) > 0) return `Catching up: ${count(result.caughtUp ?? 0, "alert", "alerts")} in one`;
  return n === 0 ? "Alerts play again as they come in" : `${count(n, "held alert plays", "held alerts play")} now`;
}
