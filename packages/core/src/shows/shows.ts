/**
 * The running order (D-41 to D-43, S-37, S-38; decision record 55): keeps the shows, runs the one
 * that is on, and asks what has to be asked.
 *
 * - What a part does runs through the rule engine's own actions, one thing after another, as "the
 *   running order" (OWNER). Every rule it sets off has that in its chain, and the rule actions that
 *   move a show refuse a chain with it in, so a part can't move the show for ever.
 * - Moving on while the part before is still being done drops what is left of it: things not begun
 *   never begin, the one under way is told to stop, and the new part waits up to SETTLE_MS for it, so
 *   nothing of the old part lands on top of the new one.
 * - What can't be taken back is done once a show (kinds.ts). It is written down before it is done, so
 *   neither Back nor a restart does it twice; what certainly didn't happen is crossed out again.
 * - While panic is on nothing moves and nothing new begins. The time goes on counting.
 * - A part that comes to be due with less than a minute's notice (after panic, a question, a restart, a
 *   change to the show, the PC's sleep) waits a minute, so "Stay here" can still be pressed.
 * - A show that was last running long ago is over: a rehearsal in the evening doesn't carry on next day.
 * - Rules hear it (decision record 55): "The show starts", "A part of the show starts" (the first part too, and a
 *   part gone back to) and "The show ends". Each event carries OWNER in its chain, so a rule it starts can't move
 *   the show; one sent in a rehearsal carries the pretend mark. A show picked up after a restart sends nothing,
 *   and a show stopped because its rehearsal ended sends no "ends".
 * - Nothing starts or stops the stream without its question answered (D-43).
 */
import { randomUUID } from "node:crypto";
import {
  needsLook,
  panicIsOn,
  preshowVerdict,
  SHOW_LIMITS,
  SHOW_OFF_MS,
  SHOW_EVENTS,
  SHOW_STAY_MS,
  type KeptProblem,
  type KeptShow,
  type PanicState,
  type PreshowCheck,
  type RemoteState,
  type Show,
  type ShowFrom,
  type ShowPart,
  type ShowQuestion,
  type ShowsSettings,
  type ShowsState,
  type ShowTemplateId,
  type ShowThing,
  type ShowTryResult,
} from "@showsteward/protocol";
import type { ActionFailure, ActionRegistry, Engine, EventBus, Rule, RunHandle, RunReport, RunRuleRef } from "../engine/index.js";
import type { Obs } from "../obs/index.js";
import { silentLogger, systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { showNowArea, showsArea } from "./areas.js";
import { copyOfShow, followScenes, missingScenes, showFromTemplate, showProblem, type SceneRef } from "./edit.js";
import { firstPart, fixedWords } from "./first-part.js";
import { doneOnce, joinTitleAndCategory, leavesOf, mayHaveGone, onlyListed, replaceLeaves } from "./kinds.js";
import { TITLE_ONLY } from "../stream-info/index.js";
import { createStreamWatch, type StreamWatch } from "./live.js";
import { failedTitle, forAPart, thingWords, type Names } from "./words.js";

/** What a part's things run as. Its id is in the chain of every rule they set off. */
export const OWNER: RunRuleRef = { id: "running-order", name: "Running order", kind: "custom" };
/** How long the next part waits for what was under way in the one before. */
export const SETTLE_MS = 5_000;
/** How long the check may take before Start show goes on without it, and asks. */
export const CHECK_MS = 30_000;
/** How long an answer waits for OBS before the rest arrives on the topic. */
const ANSWER_MS = 3_000;
/** "Try this part" answers within this; what is still going on then carries on. */
export const TRY_MS = 8_000;
/** Two presses of a key or a deck button this close are one. */
const BOUNCE_MS = 1_000;
/** Rules may move the show this often: more is rules setting each other off. */
const RULE_MOVES = { most: 10, inMs: 60_000 } as const;
/** How often "still running", and "still on", are written down, so a restart knows how old they are. */
const SEEN_MS = 2 * 60_000;
/** A show last known to be running longer ago than this is over, unless a stream is on. */
export const SHOW_OLD_MS = 2 * 60 * 60_000;
/** How long such a show waits for OBS and Twitch to say whether a stream is on. */
export const STREAM_WORD_MS = 60_000;
/** A timer this late means the PC was asleep. */
const ASLEEP_MS = 10_000;
/** The streamer's own pick of a show stands for this long against the schedule's. */
const OWN_PICK_MS = 6 * 60 * 60_000;

const NOT_RUNNING = "No show is running.";
const PANIC = "The panic button is on, so the show waits. Undo it first.";
const STOPPED = "The panic button stopped it.";
const ANSWER_FIRST = "ShowSteward is asking you something. Answer that first, in its window.";

/** What a press did, in words, or why it did nothing. */
export type Pressed = { ok: true; done: string } | { ok: false; reason: string };
export type Changed = { ok: true; id: string | null } | { ok: false; reason: string; changedElsewhere?: boolean };

export interface ShowsDeps {
  settings: Pick<Settings, "get" | "set" | "subscribe" | "status" | "onReplaced">;
  engine: Pick<Engine, "runTree">;
  registry: Pick<ActionRegistry, "get">;
  rule: (id: string) => Pick<Rule, "name" | "actions"> | undefined;
  playlist: (id: string) => string | undefined;
  obs: Pick<Obs, "state" | "subscribe" | "switchScene"> | null;
  /** Starts or stops the stream in OBS, and resolves once it has. Throws with the streamer's words. */
  setStreaming: (on: boolean) => Promise<void>;
  panic: { state(): Pick<PanicState, "phase">; subscribe(listener: () => void): () => void };
  /** The pre-show check (D-41). */
  check: (show: Show) => Promise<PreshowCheck>;
  /** "Start anyway" was pressed. */
  startedAnyway?: (showId: string) => void;
  /** D-21 test mode: nothing is sent outside, so the stream is neither started nor ended. */
  testMode: () => boolean;
  viewers: () => number | null;
  /** With every window closed, a question opens one. */
  windowOpen: () => boolean;
  openWindow: () => void;
  /** A line in Activity. */
  note: (text: string) => void;
  clock: Clock;
  logger?: Logger;
  schedule?: Schedule;
  /** A UUID. */
  newId?: () => string;
  /** Where "The show starts", "A part of the show starts" and "The show ends" go, for rules (decision record 55). */
  bus?: Pick<EventBus, "publish">;
  /** A rehearsal runs (D-47): a show started now is pretend, and so is all it tells rules. */
  rehearsing?: () => boolean;
}

export interface Shows {
  /** Picks up the show that was running. Call once the settings, the rules and the panic button are there. */
  start(): void;
  /** Before the engine and OBS stop. What was under way is said when ShowSteward opens again. */
  stop(): void;
  state(): ShowsState;
  subscribe(listener: (state: ShowsState) => void): () => void;
  /** What OBS and Twitch say about the stream goes in here. */
  readonly stream: StreamWatch;

  create(from: { template: ShowTemplateId } | { copyOf: string }): Changed;
  save(rev: number, show: Show): Changed;
  remove(id: string): Changed;
  restore(show: Show, at: number): Changed;
  pick(id: string): Changed;
  /**
   * The Twitch schedule's pick for a stream that is due (decision record 56). Leaves a show that runs,
   * and one the streamer picked in the last few hours, alone.
   */
  pickDue(showId: string): void;

  startShow(from: ShowFrom): Pressed;
  /** `inPart`: the part it was pressed in. When the show is in another, it has been done already. */
  next(from: ShowFrom, inPart?: string): Pressed;
  back(from: ShowFrom, inPart?: string): Pressed;
  goTo(from: ShowFrom, inPart: string, to: string): Pressed;
  stay(on: boolean): Pressed;
  retry(thing: string): Pressed;
  endShow(from: ShowFrom): Pressed;
  /** A rehearsal ended (D-47): the show stops at once, without asking, and a start under way is dropped. */
  endForRehearsal(): void;
  /** Another profile is used (S-02), the streamer having said yes to "The running order … stops": as endForRehearsal. */
  endForProfile(): void;
  answer(id: string, answer: "yes" | "show-only" | "no"): Promise<Pressed>;
  /** S-38 "Try this part". */
  tryPart(show: string, part: string, whileLive: boolean): Promise<ShowTryResult>;

  /** The parts of the show that runs and which one it is in; the one picked, at -1, while none runs. Null: none. */
  now(): { parts: Show["parts"]; at: number } | null;
  /** For decks and the Remote API's state feed. */
  remote(): RemoteState["show"];
}

const BY: Readonly<Record<ShowFrom, string>> = {
  dashboard: "",
  studio: "",
  hotkey: " with a hotkey",
  deck: " from a deck",
  rule: " by a rule",
  itself: " by itself",
};

export function createShows(deps: ShowsDeps): Shows {
  const { settings, registry } = deps;
  const log = (deps.logger ?? silentLogger).child("shows");
  const schedule = deps.schedule ?? systemSchedule;
  const newId = deps.newId ?? randomUUID;
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<(state: ShowsState) => void>();
  const cleanups: (() => void)[] = [];
  let told = "";
  let open = false;

  // ---- The one that is running
  let run: KeptShow | null = null;
  /** What was kept of a running show has been read. Not while its file can't be. */
  let pickedUp = false;
  /** Kept from long ago: waiting to hear whether a stream is on. */
  let old: KeptShow | null = null;
  let cancelOld: (() => void) | null = null;
  let busy = false;
  let handle: RunHandle | null = null;
  /** What parts already left still have under way. */
  let settling: Promise<unknown> | undefined;
  /** Goes up with every move, start and end: what began before it is out of date. */
  let turn = 0;
  /** Variables this part's things have set ({clip_url}), for the things after them. */
  let set: Readonly<Record<string, string>> = {};
  let lastMoveAt = -Infinity;
  /** The last start or end of a show. */
  let lastTurnedAt = -Infinity;
  let ruleMoves: number[] = [];
  /** When the part is to move on by its length alone, as it was last planned. */
  let dueAt: number | null = null;
  /** A part that came to be due with less than a minute's notice waits until here. */
  let graceUntil = 0;
  let cancelWake: (() => void) | null = null;
  let wakeAt: number | null = null;
  /** In this run of ShowSteward the stream was last known to be off, and it has been known to be on. */
  let offNow = false;
  let sawOn = false;
  /** Waiting for the panic button's Undo. */
  const held = new Set<() => void>();

  // ---- What is asked
  let starting = false;
  let startTurn = 0;
  /** The start whose "Go live" is being carried out. */
  let goLiveTurn = -1;
  let asking: ShowQuestion | null = null;
  /** The stream is being ended, and the show with it. */
  let ending = false;
  /** Who pressed what the question is about. */
  let askedBy: ShowFrom = "dashboard";
  let trying = false;

  // ---- Changing shows
  const revs = new Map<string, { json: string; rev: number }>();
  /** From the clock, so a revision a window kept from before a restart never fits again by chance. */
  let lastRev = now();
  let ownPickAt = -Infinity;
  /** The show that was picked when it was deleted, for Undo. */
  let unpicked: string | null = null;
  let scenesSeen = "";

  const shows = (): Show[] => settings.get(showsArea).shows;
  const showOf = (id: string): Show | undefined => shows().find((s) => s.id === id);
  /** For Activity: its name in quotes. */
  const nameOf = (id: string): string => {
    const show = showOf(id);
    return show ? `"${show.name}"` : "that was running";
  };
  const rule = (id: string) => deps.rule(id);
  const panicOn = (): boolean => panicIsOn(deps.panic.state());
  const names: Names = { label: (action) => registry.get(action)?.label, rule: (id) => deps.rule(id)?.name, playlist: deps.playlist };
  const obsScenes = (): SceneRef[] | null => {
    const state = deps.obs?.state();
    return state?.status === "connected" ? state.scenes : null;
  };
  const current = (): { show: Show; part: ShowPart; at: number } | null => {
    const at = run;
    const show = at ? showOf(at.show) : undefined;
    const index = show?.parts.findIndex((p) => p.id === at?.part) ?? -1;
    const part = show?.parts[index];
    return show && part ? { show, part, at: index } : null;
  };

  // ---------------------------------------------------------------- what windows see

  function state(): ShowsState {
    const { shows: list, picked } = settings.get(showsArea);
    const scenes = obsScenes();
    const at = run;
    const parts = at ? (showOf(at.show)?.parts ?? []) : [];
    return {
      shows: list.map((show) => ({ show, rev: revs.get(show.id)?.rev ?? 0, missingScenes: scenes ? missingScenes(show, scenes) : [] })),
      picked: picked !== null && list.some((s) => s.id === picked) ? picked : (list[0]?.id ?? null),
      starting,
      goingLive: starting && goLiveTurn === startTurn,
      running: at
        ? {
            show: at.show,
            part: at.part,
            startedAt: at.startedAt,
            partStartedAt: at.partStartedAt,
            been: at.visited.filter((id) => id !== at.part && parts.some((p) => p.id === id)),
            busy,
            staying: at.staying,
            movesAt: movesAt(),
            waitsForPanic: panicOn(),
            problems: at.problems.slice(0, SHOW_LIMITS.things).map(({ thing, title, why, fix, feature }) => ({ thing, title, why, fix, feature })),
          }
        : null,
      asking,
    };
  }

  function changed(): void {
    plan();
    const next = state();
    const json = JSON.stringify(next);
    if (json === told) return;
    told = json;
    for (const listener of [...listeners]) listener(next);
  }

  /** Writes down where the show is. Resolves once it is on disk; a failure is tried again by itself. */
  function keep(): Promise<void> {
    if (run) run = { ...run, seenAt: now(), stream: stream.on() === true ? { ...run.stream, onAt: now() } : run.stream };
    return settings
      .set(showNowArea, { ...settings.get(showNowArea), running: run ?? old })
      .catch((err: unknown) => log.warn("could not save the running show", { error: String(err) }));
  }

  // ---------------------------------------------------------------- time

  /** The last part has nothing to move on to: only the streamer ends a show. */
  const isLast = (here: { show: Show; at: number }): boolean => here.at === here.show.parts.length - 1;

  /** When the part's length says to move on; null when it doesn't move on by itself, or waits. */
  function planned(): number | null {
    const here = current();
    if (!run || !here || isLast(here)) return null;
    const { part } = here;
    if (!part.movesOn || part.minutes === null || run.staying || panicOn() || asking || starting || ending) return null;
    return run.partStartedAt + part.minutes * 60_000;
  }
  /** When the part moves on by itself. */
  function movesAt(): number | null {
    const at = planned();
    return at === null ? null : Math.max(at, graceUntil);
  }
  /** When a stream that is off ends the show. Known to be off, not only unheard of. */
  const endsAt = (): number | null => (run?.stream.seen && offNow && run.stream.offSince !== null ? run.stream.offSince + SHOW_OFF_MS : null);

  const wasAsleep = (): boolean => wakeAt !== null && now() - wakeAt > ASLEEP_MS;

  function plan(): void {
    cancelWake?.();
    cancelWake = null;
    if (!open || !run) {
      dueAt = wakeAt = null;
      return;
    }
    const due = planned();
    if (due !== dueAt) {
      dueAt = due;
      if (due !== null && due < now() + SHOW_STAY_MS) graceUntil = now() + SHOW_STAY_MS;
    }
    // Something else happened first after the PC's sleep: the sleep is dealt with before anything moves.
    if (!wasAsleep()) wakeAt = Math.max(now(), Math.min(...[movesAt(), endsAt(), run.seenAt + SEEN_MS].filter((t) => t !== null)));
    cancelWake = schedule(wake, Math.max(0, (wakeAt ?? 0) - now()));
  }

  function wake(): void {
    if (wasAsleep()) {
      const slept = now() - (wakeAt ?? 0);
      wakeAt = dueAt = null;
      // The PC was asleep as well, so a stream nobody has told us of isn't on.
      return slept > SHOW_OLD_MS && stream.on() !== true ? finish(longAgo) : changed();
    }
    const off = endsAt();
    const move = movesAt();
    if (off !== null && now() >= off) return finish((name) => `The show ${name} ended, as the stream has been off for 10 minutes.`);
    if (move !== null && now() >= move) return void onward("itself");
    void keep();
    plan();
  }

  /** Waits for something, but no longer than this. Rejects when it does. */
  async function within(what: Promise<unknown>, ms: number): Promise<void> {
    let stop = (): void => undefined;
    const limit = new Promise<void>((resolve) => (stop = schedule(resolve, ms)));
    try {
      await Promise.race([what, limit]);
    } finally {
      stop();
    }
  }

  const stream = createStreamWatch(() => {
    const on = stream.on();
    if (on !== null) offNow = !on;
    if (on === true) sawOn = true;
    if (old && on !== null) weighOld();
    const s = run?.stream;
    if (run && s) {
      if (on === true) run = { ...run, stream: { seen: true, onAt: now(), offSince: null } };
      // Found off after a restart: it went off at some time since it was last seen on.
      else if (on === false && s.seen && s.offSince === null) run = { ...run, stream: { ...s, offSince: sawOn ? now() : (s.onAt ?? now()) } };
      if (run.stream !== s) void keep();
    }
    // The show was to end, and the stream was all that was left to ask about.
    if (asking?.kind === "end-stream" && on === false) return finish(withStream);
    // It went live by other means, so there is nothing left to ask.
    if (asking?.kind === "go-live" && on === true) {
      const show = showOf(asking.show);
      asking = null;
      if (show) return begin(show);
    }
    changed();
  });

  // ---------------------------------------------------------------- doing what a part does

  function release(): void {
    const all = [...held];
    held.clear();
    for (const go of all) go();
  }
  async function untilPanicIsOver(t: number): Promise<void> {
    while (panicOn() && t === turn) await new Promise<void>((resolve) => held.add(resolve));
  }

  const keyOf = (thing: string, path: string, action: string): string => `${thing}:${path}:${action}`.slice(0, 300);
  const treeOf = (thing: ShowThing) => joinTitleAndCategory(thing.action);
  const onceIn = (thing: ShowThing): string[] =>
    leavesOf(treeOf(thing))
      .filter(({ node }) => doneOnce(node, rule))
      .map(({ path, node }) => keyOf(thing.id, path, node.action));
  const pressEvent = () => ({
    id: newId(),
    type: "manual.fired" as const,
    timestamp: now(),
    source: "manual" as const,
    payload: { ruleId: OWNER.id, from: "dashboard" },
  });

  /** Takes back "this has been done", in the show it was said of. */
  function crossOut(keys: readonly string[], startedAt: number): void {
    if (run?.startedAt !== startedAt || keys.length === 0) return;
    run = { ...run, sent: run.sent.filter((k) => !keys.includes(k)) };
    void keep();
  }

  /** "The scene didn't change.", for the action at `path`, or the thing's first. */
  function titleOf(thing: ShowThing, path?: string): { title: string; wrong: boolean } {
    const leaves = leavesOf(treeOf(thing));
    const leaf = (leaves.find((l) => l.path === path) ?? leaves[0])?.node;
    if (!leaf) return { title: failedTitle("", undefined, false), wrong: false };
    const together = leaf.action === "twitch.set-title" && leaf.params.category !== undefined;
    return { title: failedTitle(leaf.action, registry.get(leaf.action)?.label, together), wrong: wrongSettings(leaf.action, leaf.params) };
  }

  /** Trying again can't help: an empty field, or a rule that has been deleted. */
  function wrongSettings(action: string, params: Record<string, unknown>): boolean {
    const definition = registry.get(action);
    if (!definition || needsLook(params)) return true;
    try {
      return (definition.problem?.(definition.parse(params)) ?? null) !== null;
    } catch {
      return true;
    }
  }

  function problemOf(thing: ShowThing, report: RunReport, again: string[]): KeptProblem | null {
    const failure = report.failures[0];
    if (!failure)
      return report.status === "cancelled" ? { thing: thing.id, title: titleOf(thing).title, why: STOPPED, fix: "try-again", feature: null, again } : null;
    // A rule that ran: what failed in it.
    const inside = failure.run?.failures[0];
    const at = inside ?? failure;
    const { title, wrong } = inside ? { title: failedTitle(at.action, registry.get(at.action)?.label, false), wrong: false } : titleOf(thing, at.path);
    const more = report.failures.length - 1 + (failure.run ? failure.run.failures.length - 1 : 0);
    const half = at.reason.startsWith(TITLE_ONLY);
    const reason = half ? at.reason.slice(TITLE_ONLY.length) : at.reason;
    // "ShowSteward could not switch the scene." is what the title says already.
    const short = (inside ? reason : forAPart({ ...at, reason })).replace(/^ShowSteward could not [^.]{1,60}\. (?=\S)/, "");
    const why = failure.run ? `In "${failure.run.rule.name}": ${short}` : short;
    return {
      thing: thing.id,
      title: half ? failedTitle("twitch.set-category", undefined, false) : title,
      why: `${why}${more > 0 ? ` And ${more} more in it didn't work.` : ""}`.slice(0, 300),
      fix: at.feature ? "allow" : wrong ? "open-part" : "try-again",
      feature: at.feature ?? null,
      again,
    };
  }

  function addProblem(problem: KeptProblem | null): void {
    if (run && problem) run = { ...run, problems: [...run.problems.filter((p) => p.thing !== problem.thing), problem].slice(-SHOW_LIMITS.things) };
  }

  /** Does one thing. `again`: what "Try again" may do although it is written down as done. */
  async function doThing(t: number, thing: ShowThing, again: readonly string[]): Promise<void> {
    if (!run) return;
    const { startedAt, sent } = run;
    const once = onceIn(thing);
    const skip = new Set(once.filter((k) => sent.includes(k) && !again.includes(k)));
    const marked = deps.testMode() ? [] : once.filter((k) => !skip.has(k));
    run = { ...run, begun: true, sent: [...new Set([...sent, ...marked])].slice(-5_000) };
    const kept = keep();
    if (marked.length > 0) await within(kept, 2_000);
    await untilPanicIsOver(t);
    if (t !== turn) return crossOut(marked, startedAt);

    const tree = replaceLeaves(treeOf(thing), (leaf, path) => (skip.has(keyOf(thing.id, path, leaf.action)) ? null : leaf));
    const mine = deps.engine.runTree(tree, { owner: OWNER, event: pressEvent(), variables: set, followRules: true });
    handle = mine;
    const report = await mine.done;
    if (handle === mine) handle = null;

    const stepKeys = (pick: (s: RunReport["steps"][number]) => boolean): string[] =>
      report.steps.filter((s) => s.action !== null && pick(s)).map((s) => keyOf(thing.id, s.path, s.action ?? ""));
    const began = stepKeys(() => true);
    const failed = (failures: readonly ActionFailure[]): string[] => failures.map((f) => keyOf(thing.id, f.path, f.action));
    const certain = (failures: readonly ActionFailure[]): string[] => failed(failures.filter((f) => !mayHaveGone(f)));
    const certainly = certain(report.failures);
    crossOut(
      marked.filter((k) => !began.includes(k) || certainly.includes(k)),
      startedAt,
    );
    if (t !== turn || !run) return;
    set = { ...set, ...mine.set };
    const notDone = stepKeys((s) => s.status !== "done");
    const againOf = (keys: readonly string[]): string[] => marked.filter((k) => keys.includes(k));
    addProblem(problemOf(thing, report, againOf(notDone)));
    // Rules it carried on without waiting for.
    void mine.late.then((late) => {
      if (late.length === 0) return;
      crossOut(againOf(certain(late)), startedAt);
      if (t !== turn || !run) return;
      addProblem(problemOf(thing, { ...report, failures: [...report.failures, ...late] }, againOf([...notDone, ...failed(late)])));
      void keep();
      changed();
    });
  }

  /** Does the part's things from the top, unless something moves on meanwhile. */
  async function doPart(t: number, things: readonly ShowThing[]): Promise<void> {
    try {
      if (settling) {
        await within(settling, SETTLE_MS);
        if (t !== turn) return;
        settling = undefined;
      }
      for (const thing of things) {
        await untilPanicIsOver(t);
        if (t !== turn) return;
        await doThing(t, thing, []);
        if (t !== turn || !run) return;
        run = { ...run, begun: false, todo: run.todo.filter((id) => id !== thing.id) };
        void keep();
        changed();
      }
    } catch (err) {
      log.error("a part was not finished", { error: err instanceof Error ? err.message : String(err) });
    }
    if (t !== turn || !run) return;
    settled();
  }

  /** The part's things have all had their go. */
  function settled(): void {
    if (!run) return;
    busy = false;
    run = { ...run, todo: [], begun: false };
    void keep();
    changed();
  }

  /** Drops what a part still has under way or waiting. What was told to stop may take a moment to. */
  function letGo(): void {
    turn++;
    if (handle) settling = Promise.all([settling, handle.settled]);
    handle?.cancel();
    handle = null;
    release();
  }

  /** Into a part: what is left of the one before is dropped. */
  function enter(show: Show, part: ShowPart): void {
    if (!run) return;
    letGo();
    busy = true;
    set = {};
    graceUntil = 0;
    wakeAt = null;
    lastMoveAt = now();
    const visited = run.visited.filter((id) => show.parts.some((p) => p.id === id));
    run = {
      ...run,
      part: part.id,
      partStartedAt: now(),
      staying: false,
      problems: [],
      visited: visited.includes(part.id) ? visited : [...visited, part.id],
      todo: part.things.map((thing) => thing.id),
      begun: false,
    };
    void keep();
    void doPart(turn, part.things);
    changed();
    tell(SHOW_EVENTS.partStarted, { show: showRef(show), part: partRef(show, part), parts: show.parts.length });
  }

  // ---------------------------------------------------------------- what rules hear (decision record 55)

  function showRef(show: Show): { id: string; name: string } {
    return { id: show.id, name: show.name };
  }
  function partRef(show: Show, part: ShowPart): { id: string; name: string; number: number } {
    return { id: part.id, name: part.name, number: Math.max(1, show.parts.findIndex((p) => p.id === part.id) + 1) };
  }

  /**
   * One of the running order's events, for rules. It carries OWNER in its chain, so the rule actions that move a show
   * refuse what it starts, and the pretend mark when the show is a rehearsal's. Never throws: a show goes on without it.
   */
  function tell(type: string, payload: Record<string, unknown>, pretend = run?.rehearsal === true): void {
    if (!deps.bus) return;
    try {
      const sent = deps.bus.publish({ type, source: "shows", payload }, { chain: [OWNER.id], ...(pretend ? { rehearsal: true } : {}) });
      if (!sent.ok) log.warn("an event for rules was refused", { type, reason: sent.error });
    } catch (err) {
      log.warn("an event for rules was not sent", { type, error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** The show is over. `words`: for Activity, from its name in quotes. `quiet`: rules don't hear it (a rehearsal ended). */
  function finish(words: (name: string) => string, quiet = false): void {
    if (!run) return;
    const name = nameOf(run.show);
    const was = run;
    const here = current();
    letGo();
    lastTurnedAt = now();
    run = null;
    busy = false;
    asking = null;
    ending = false;
    void keep();
    deps.note(words(name));
    // Before the state goes round: a rehearsal that ends with its show then stops these runs with its others.
    if (!quiet) {
      const show = here?.show ?? showOf(was.show);
      const ref = show ? showRef(show) : { id: was.show, name: "" };
      tell(SHOW_EVENTS.ended, { show: ref, part: here ? partRef(here.show, here.part) : null, startedAt: was.startedAt }, was.rehearsal === true);
    }
    changed();
  }
  const withStream = (name: string): string => `The show ${name} ended, and the stream with it.`;
  const longAgo = (name: string): string => `The show ${name} ended, as it was last running more than 2 hours ago.`;
  const ended = (): void => finish((name) => `The show ${name} ended.`);

  // ---------------------------------------------------------------- the show that was running when ShowSteward closed

  /** Back in the part it was in. What was cut short is offered, and not done by itself. */
  function carryOn(kept: KeptShow): void {
    run = kept;
    const here = current();
    if (!here) {
      run = null;
      return void keep();
    }
    const { todo, begun, problems } = kept;
    const left = todo.flatMap((id, i): KeptProblem[] => {
      const thing = here.part.things.find((th) => th.id === id);
      if (!thing) return [];
      const under = begun && i === 0;
      const why = under ? "ShowSteward closed while this was being done, so it may have been done." : "ShowSteward closed before this was done.";
      return [{ thing: id, title: titleOf(thing).title, why, fix: "try-again", feature: null, again: under ? onceIn(thing) : [] }];
    });
    run = { ...kept, todo: [], begun: false, problems: [...problems.filter((p) => !todo.includes(p.thing)), ...left].slice(0, SHOW_LIMITS.things) };
    void keep();
  }

  function dropOld(words: (name: string) => string): void {
    if (!old) return;
    const name = nameOf(old.show);
    cancelOld?.();
    old = cancelOld = null;
    void keep();
    deps.note(words(name));
  }

  /** A show from long ago goes on only while a stream is on. */
  function weighOld(): void {
    if (!old) return;
    const on = stream.on();
    if (on === false) return dropOld(longAgo);
    if (on === null) return;
    const kept = old;
    cancelOld?.();
    old = cancelOld = null;
    carryOn(kept);
  }

  function pickUp(): void {
    // On a backup until the file can be read, and then this is asked again.
    if ([showsArea, showNowArea].some((area) => settings.status(area).state === "unreadable")) return;
    pickedUp = true;
    const kept = settings.get(showNowArea).running;
    if (!kept) return;
    if (settings.status(showNowArea).state !== "restored" && now() - kept.seenAt <= SHOW_OLD_MS) return carryOn(kept);
    old = kept;
    // The backup is from some time before: that show may have ended since.
    if (settings.status(showNowArea).state === "restored")
      return dropOld((name) => `The show ${name} was not started again, as the file that says where it was is damaged.`);
    cancelOld = schedule(() => dropOld(longAgo), STREAM_WORD_MS);
    weighOld();
  }

  /** Settings came from a backup, a file or a fresh start, or could be read at last. */
  function onReplaced(areas: readonly string[]): void {
    if (pickedUp || !idle()) {
      pickedUp = true;
      // Where the show is now counts, not where it was then.
      if (areas.includes(showNowArea.name)) void keep();
      return;
    }
    pickUp();
    changed();
  }

  // ---------------------------------------------------------------- starting (D-43)

  const questionId = (): string => `q-${newId()}`;

  function ask(question: ShowQuestion): void {
    asking = question;
    starting = false;
    changed();
    try {
      if (!deps.windowOpen()) deps.openWindow();
    } catch (err) {
      log.warn("could not open the dashboard for a question", { error: String(err) });
    }
  }

  async function checkThenStart(show: Show, t: number): Promise<void> {
    let ready = false;
    try {
      await within(
        deps.check(show).then((check) => void (ready = check.phase === "done" && preshowVerdict(check) === "ready")),
        CHECK_MS,
      );
    } catch (err) {
      log.warn("the pre-show check failed", { error: String(err) });
    }
    if (t !== startTurn) return;
    if (ready || !showOf(show.id)) goOn(show.id);
    else ask({ id: questionId(), kind: "not-ready", show: show.id });
  }

  /** All is well, or "Start anyway": live first, when the show is set to. `problem`: going live was tried, and why it didn't work. */
  function goOn(id: string, problem?: string): void {
    const show = showOf(id);
    const first = firstPart(show, deps.rule);
    starting = false;
    if (!show || !first) return changed();
    if (!show.goLive || deps.testMode() || stream.on() === true) return begin(show);
    const { scene, titles, categories } = first;
    ask({
      id: questionId(),
      kind: "go-live",
      show: id,
      scene: scene?.slice(0, 256) ?? null,
      title: fixedWords(titles)?.slice(0, 140) ?? null,
      category: fixedWords(categories)?.slice(0, 200) ?? null,
      ...(problem === undefined ? {} : { problem: problem.slice(0, 300) }),
    });
  }

  /** "Go live": the first part's scene, then the stream, then the show. What fails is asked again, with why. Resolves with why, or null. */
  async function goLive(id: string, scene: string | null): Promise<string | null> {
    const t = (goLiveTurn = ++startTurn);
    const closed = (): boolean => deps.obs?.state().status !== "connected";
    const AWAY = "OBS isn't connected. Open OBS, then try again.";
    starting = true;
    changed();
    try {
      if (scene !== null) {
        if (!deps.obs || closed()) throw new Error(AWAY);
        if (deps.obs.state().currentScene?.name !== scene) await deps.obs.switchScene({ sceneName: scene });
      }
      if (t !== startTurn) return null;
      await deps.setStreaming(true);
    } catch (err) {
      // It closed while it was asked: that says what to do, and "the connection closed" doesn't.
      const why = deps.obs && closed() ? AWAY : err instanceof Error ? err.message : String(err);
      log.warn("the stream was not started", { reason: String(err) });
      if (t === startTurn) goOn(id, why);
      return why;
    }
    if (t !== startTurn) return null;
    const show = showOf(id);
    if (show) begin(show);
    else {
      starting = false;
      changed();
    }
    return null;
  }

  function begin(show: Show): void {
    const part = show.parts[0];
    starting = false;
    if (!part || run) return changed();
    const on = stream.on() === true;
    lastTurnedAt = now();
    run = {
      show: show.id,
      part: part.id,
      startedAt: now(),
      partStartedAt: now(),
      seenAt: now(),
      visited: [],
      staying: false,
      problems: [],
      sent: [],
      todo: [],
      begun: false,
      stream: { seen: on, onAt: on ? now() : null, offSince: null },
      ...(deps.rehearsing?.() === true ? { rehearsal: true } : {}),
    };
    deps.note(`The show "${show.name}" started${BY[askedBy]}.`);
    tell(SHOW_EVENTS.started, { show: showRef(show), parts: show.parts.length });
    enter(show, part);
  }

  // ---------------------------------------------------------------- moving and ending

  const no = (reason: string): Pressed => ({ ok: false, reason });

  /** A key or a deck button pressed twice, or one that bounces. A rule can do the same. */
  const isBounce = (from: ShowFrom, last: number): boolean => {
    const since = now() - last;
    return (from === "hotkey" || from === "deck" || from === "rule") && since >= 0 && since < BOUNCE_MS;
  };
  const JUST_TURNED = "A show has only just started or ended, so this press did nothing.";

  /** Why a press can't move the show now, or null. */
  function cantMove(from: ShowFrom): Pressed | null {
    if (asking) return no(ANSWER_FIRST);
    if (ending) return no("The show is ending.");
    if (panicOn()) return no(PANIC);
    if (isBounce(from, lastMoveAt)) return no("The show has only just moved, so this press did nothing.");
    if (from === "rule") {
      ruleMoves = ruleMoves.filter((at) => at <= now() && at > now() - RULE_MOVES.inMs);
      if (ruleMoves.length >= RULE_MOVES.most)
        return no(`Rules have moved the show ${RULE_MOVES.most} times in a minute, so this one did nothing. Check that they don't set each other off.`);
      ruleMoves.push(now());
    }
    return null;
  }

  function onward(from: ShowFrom): Pressed {
    const here = current();
    if (!here) return no(NOT_RUNNING);
    const next = here.show.parts[here.at + 1];
    if (!next) return endNow(from);
    deps.note(`The show moved on to ${next.name}${BY[from]}.`);
    enter(here.show, next);
    return { ok: true, done: `On to ${next.name}` };
  }

  /** Ends it, or asks first: when it ends the stream too, or parts are left. */
  function endNow(from: ShowFrom, problem?: string): Pressed {
    const here = current();
    if (!here) return no(NOT_RUNNING);
    const { show, part } = here;
    const partsLeft = show.parts.length - here.at - 1;
    askedBy = from;
    if (show.endStream && stream.on() === true && !stream.elsewhere() && !deps.testMode()) {
      const why = problem === undefined ? {} : { problem: problem.slice(0, 300) };
      ask({ id: questionId(), kind: "end-stream", show: show.id, viewers: deps.viewers(), ...why });
    } else if (partsLeft > 0) ask({ id: questionId(), kind: "end-early", show: show.id, part: part.name, partsLeft });
    else {
      ended();
      return { ok: true, done: "The show has ended" };
    }
    return { ok: true, done: "ShowSteward asks you first, in its window" };
  }

  async function endWithStream(): Promise<string | null> {
    const startedAt = run?.startedAt;
    ending = true;
    changed();
    let why: string | null = null;
    try {
      await deps.setStreaming(false);
    } catch (err) {
      why = err instanceof Error ? err.message : String(err);
      log.warn("the stream was not ended", { reason: why });
    }
    ending = false;
    if (run && run.startedAt === startedAt) {
      if (why === null || stream.on() === false) finish(withStream);
      else endNow(askedBy, why);
    }
    return why;
  }

  // ---------------------------------------------------------------- changing shows

  /** Why the change was not taken, or null. One that is taken but not on disk yet is tried again by itself. */
  function write(next: ShowsSettings): Changed | null {
    const before = settings.get(showsArea);
    settings.set(showsArea, next).catch((err: unknown) => log.warn("could not save the shows", { error: String(err) }));
    if (settings.get(showsArea) !== before) return null;
    const { state } = settings.status(showsArea);
    if (state === "too-new")
      return { ok: false, reason: "Your running orders were saved by a newer ShowSteward, so they can't be changed here. Update ShowSteward to change them." };
    if (state === "unreadable")
      return { ok: false, reason: "ShowSteward couldn't read your running orders yet, so nothing was changed. It keeps trying: try again in a moment." };
    return { ok: false, reason: "This couldn't be saved, so nothing was changed." };
  }

  /** The shows changed: here, in a restore or an import, or because a scene was renamed. */
  function onShows(): void {
    const list = shows();
    for (const show of list) {
      const json = JSON.stringify(show);
      if (revs.get(show.id)?.json !== json) revs.set(show.id, { json, rev: ++lastRev });
    }
    for (const id of [...revs.keys()]) if (!list.some((s) => s.id === id)) revs.delete(id);
    if (asking && !showOf(asking.show)) asking = null;
    const here = current();
    if (run && !here) return finish((name) => `The show ${name} ended, as the part it was in is no longer there.`);
    follow(true);
    changed();
  }

  /** Scenes renamed in OBS are followed, by the id a rename keeps. */
  function follow(always: boolean): void {
    const scenes = obsScenes();
    if (!scenes) return;
    const seen = JSON.stringify(scenes.map((s) => [s.uuid, s.name]));
    if (!always && seen === scenesSeen) return;
    scenesSeen = seen;
    const kept = settings.get(showNowArea);
    const next = followScenes(shows(), kept.scenes, scenes);
    if (JSON.stringify(next.known) !== JSON.stringify(kept.scenes))
      settings.set(showNowArea, { ...kept, scenes: next.known }).catch((err: unknown) => log.warn("could not save the scenes", { error: String(err) }));
    if (next.shows) write({ ...settings.get(showsArea), shows: next.shows });
  }

  const GONE: Changed = { ok: false, reason: "This running order has been deleted.", changedElsewhere: true };
  const FULL: Changed = { ok: false, reason: `There can be up to ${SHOW_LIMITS.shows} running orders. Delete one first.` };
  const idle = (): boolean => !run && !starting && !asking;

  return {
    stream,
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    start() {
      if (open) return;
      open = true;
      pickUp();
      onShows();
      cleanups.push(settings.subscribe(showsArea, onShows), settings.onReplaced(onReplaced));
      const { obs } = deps;
      if (obs) {
        const onObs = (): void => {
          follow(false);
          changed();
        };
        cleanups.push(obs.subscribe(onObs));
      }
      let wasOn = panicOn();
      cleanups.push(
        deps.panic.subscribe(() => {
          if (panicOn() === wasOn) return;
          wasOn = !wasOn;
          if (!wasOn) release();
          changed();
        }),
      );
    },

    stop() {
      if (!open) return;
      open = false;
      startTurn++;
      letGo();
      cancelOld?.();
      plan();
      for (const off of cleanups.splice(0)) off();
    },

    // ---- S-37

    create(from) {
      const { shows: list, picked } = settings.get(showsArea);
      if (list.length >= SHOW_LIMITS.shows) return FULL;
      let show: Show;
      if ("copyOf" in from) {
        const source = showOf(from.copyOf);
        if (!source) return GONE;
        show = copyOfShow(source, list, newId);
      } else {
        const scenes = (deps.obs?.state().scenes ?? []).map((s) => s.name);
        show = showFromTemplate(from.template, list, scenes, newId);
      }
      return write({ shows: [...list, show], picked: picked ?? show.id }) ?? { ok: true, id: show.id };
    },

    save(rev, show) {
      const { shows: list, picked } = settings.get(showsArea);
      if (!list.some((s) => s.id === show.id)) return GONE;
      // As `state` says it: a window that was open while the Core was away sends what it kept before `start` has numbered them.
      if ((revs.get(show.id)?.rev ?? 0) !== rev)
        return { ok: false, reason: "This running order was changed somewhere else, so here it is as it is now.", changedElsewhere: true };
      const problem = showProblem(show);
      if (problem) return { ok: false, reason: problem };
      const here = current();
      if (here?.show.id === show.id && !show.parts.some((p) => p.id === here.part.id))
        return { ok: false, reason: `The show is in "${here.part.name}" now, so that part can't be deleted.` };
      return write({ shows: list.map((s) => (s.id === show.id ? show : s)), picked }) ?? { ok: true, id: show.id };
    },

    remove(id) {
      const { shows: list, picked } = settings.get(showsArea);
      const at = list.findIndex((s) => s.id === id);
      // Pressed twice, or deleted in another window.
      if (at === -1) return { ok: true, id: null };
      if (run?.show === id) return { ok: false, reason: "This show is running. End it first." };
      const wasStarting = starting && state().picked === id;
      const left = list.filter((s) => s.id !== id);
      const why = write({ shows: left, picked: picked === id ? ((left[at] ?? left[at - 1])?.id ?? null) : picked });
      if (why) return why;
      unpicked = picked === id ? id : null;
      if (wasStarting) {
        startTurn++;
        starting = false;
        changed();
      }
      return { ok: true, id };
    },

    restore(show, at) {
      const { shows: list, picked } = settings.get(showsArea);
      // Undo pressed twice.
      if (list.some((s) => s.id === show.id)) return { ok: true, id: show.id };
      if (list.length >= SHOW_LIMITS.shows) return FULL;
      const problem = showProblem(show);
      if (problem) return { ok: false, reason: problem };
      const pickAgain = idle() && (picked === null || unpicked === show.id);
      const why = write({ shows: [...list.slice(0, at), show, ...list.slice(at)], picked: pickAgain ? show.id : picked });
      if (why) return why;
      unpicked = null;
      return { ok: true, id: show.id };
    },

    pick(id) {
      const { shows: list } = settings.get(showsArea);
      if (!list.some((s) => s.id === id)) return GONE;
      if (state().picked !== id && !idle())
        return { ok: false, reason: run ? "A show is running. End it before you choose another." : "A show is starting. Choose another once that is done." };
      const why = write({ shows: list, picked: id });
      if (why) return why;
      ownPickAt = now();
      unpicked = null;
      return { ok: true, id };
    },

    pickDue(id) {
      const { shows: list, picked } = settings.get(showsArea);
      if (!idle() || picked === id || !list.some((s) => s.id === id)) return;
      const ago = now() - ownPickAt;
      if (ago >= 0 && ago < OWN_PICK_MS) return;
      write({ shows: list, picked: id });
    },

    // ---- D-41 to D-43

    startShow(from) {
      if (run) return no(`"${showOf(run.show)?.name ?? "A show"}" is running already.`);
      if (asking) return no(ANSWER_FIRST);
      if (starting) return no("The show is starting already.");
      if (isBounce(from, lastTurnedAt)) return no(JUST_TURNED);
      const show = showOf(state().picked ?? "");
      if (!show) return no("There is no running order yet. Make one in the Studio, on Running order.");
      if (show.parts.length === 0) return no(`"${show.name}" has no parts yet. Add one in the Studio, on Running order.`);
      if (panicOn()) return no(PANIC);
      dropOld(longAgo);
      askedBy = from;
      starting = true;
      const t = ++startTurn;
      changed();
      void checkThenStart(show, t);
      return { ok: true, done: `Starting "${show.name}"` };
    },

    next(from, inPart) {
      const here = current();
      if (!here) return no(NOT_RUNNING);
      if (inPart !== undefined && here.part.id !== inPart) return { ok: true, done: "The show has moved already" };
      return cantMove(from) ?? onward(from);
    },

    back(from, inPart) {
      const here = current();
      if (!here) return no(NOT_RUNNING);
      if (inPart !== undefined && here.part.id !== inPart) return { ok: true, done: "The show has moved already" };
      const before = here.show.parts[here.at - 1];
      if (!before) return no(`"${here.part.name}" is the first part, so there is none before it.`);
      const why = cantMove(from);
      if (why) return why;
      deps.note(`The show went back to ${before.name}${BY[from]}.`);
      enter(here.show, before);
      return { ok: true, done: `Back to ${before.name}` };
    },

    now() {
      const here = current();
      const show = here?.show ?? showOf(state().picked ?? "");
      return show ? { parts: show.parts, at: here?.at ?? -1 } : null;
    },

    goTo(from, inPart, to) {
      const here = current();
      if (!here) return no(NOT_RUNNING);
      if (here.part.id !== inPart || here.part.id === to) return { ok: true, done: "The show has moved already" };
      const part = here.show.parts.find((p) => p.id === to);
      if (!part) return no("That part has been deleted.");
      const why = cantMove(from);
      if (why) return why;
      deps.note(`The show went to ${part.name}${BY[from]}.`);
      enter(here.show, part);
      return { ok: true, done: `On to ${part.name}` };
    },

    stay(on) {
      if (!run) return no(NOT_RUNNING);
      if (run.staying !== on) {
        run = { ...run, staying: on };
        void keep();
        changed();
      }
      return { ok: true, done: on ? "Staying here" : "Moves on by itself" };
    },

    retry(id) {
      const here = current();
      if (!run || !here) return no(NOT_RUNNING);
      const problem = run.problems.find((p) => p.thing === id);
      if (!problem) return { ok: true, done: "That has been done" };
      if (panicOn()) return no(PANIC);
      if (busy) return no("This part is still being done. Try again in a moment.");
      const thing = here.part.things.find((th) => th.id === id);
      run = { ...run, problems: run.problems.filter((p) => p !== problem), todo: thing ? [id] : [] };
      if (!thing) {
        void keep();
        changed();
        return { ok: true, done: "This part doesn't do that any more" };
      }
      const t = turn;
      busy = true;
      changed();
      void doThing(t, thing, problem.again)
        .catch((err: unknown) => log.error("a thing was not tried again", { error: String(err) }))
        .then(() => {
          if (t === turn) settled();
        });
      return { ok: true, done: "Trying again" };
    },

    endShow(from) {
      if (!run) return no(NOT_RUNNING);
      if (asking) return no(ANSWER_FIRST);
      if (ending) return no("The show is ending already.");
      if (isBounce(from, lastTurnedAt)) return no(JUST_TURNED);
      return endNow(from);
    },

    endForRehearsal() {
      startTurn++;
      starting = false;
      asking = null;
      if (run) return finish((name) => `The rehearsal of the show ${name} ended.`, true);
      changed();
    },

    endForProfile() {
      startTurn++;
      starting = false;
      asking = null;
      // Quiet: its "The show ends" rules belong to the set-up that is going.
      if (run) return finish((name) => `The show ${name} stopped, as you switched profile.`, true);
      changed();
    },

    async answer(id, answer) {
      const question = asking;
      // Answered in another window, or no longer asked.
      if (question?.id !== id) return { ok: true, done: "That has been answered" };
      if ((question.kind === "not-ready" || question.kind === "go-live") && answer !== "no" && panicOn()) return no(PANIC);
      asking = null;
      /** What failed, when that is known soon; else the question comes back on the topic, with why. */
      const soon = async (work: Promise<string | null>): Promise<Pressed> => {
        let failed: string | null = null;
        await within(
          work.then((why) => void (failed = why)),
          ANSWER_MS,
        );
        return failed === null ? { ok: true, done: "Done" } : no(failed);
      };
      if (answer === "no") {
        changed();
        return { ok: true, done: "Nothing has changed" };
      }
      switch (question.kind) {
        case "not-ready":
          deps.startedAnyway?.(question.show);
          goOn(question.show);
          return { ok: true, done: "Starting the show" };
        case "go-live": {
          if (answer === "yes") return soon(goLive(question.show, question.scene));
          const show = showOf(question.show);
          if (show) begin(show);
          return { ok: true, done: "The show has started" };
        }
        case "end-stream":
          if (answer === "yes") return soon(endWithStream());
          ended();
          return { ok: true, done: "The show has ended" };
        case "end-early":
          ended();
          return { ok: true, done: "The show has ended" };
      }
    },

    async tryPart(id, partId, whileLive) {
      const refuse = (reason: string, live = false): ShowTryResult => ({ ok: false, reason, live });
      const part = showOf(id)?.parts.find((p) => p.id === partId);
      if (!part) return refuse("This part has been deleted.");
      if (panicOn()) return refuse("The panic button is on. Undo it first.");
      if (trying || busy) return refuse("ShowSteward is still doing a part. Try again in a moment.");
      if (stream.on() === true && !whileLive) return refuse("You are live, so your viewers will see it.", true);
      const things = part.things.map((thing) => {
        const tree = treeOf(thing);
        const leaves = leavesOf(tree);
        const listed = leaves.length > 0 && leaves.every(({ node }) => onlyListed(node, rule));
        const line: Extract<ShowTryResult, { ok: true }>["lines"][number] = { text: thingWords(tree, names), done: listed ? "listed" : "done" };
        return { tree, line };
      });
      trying = true;
      const all = (async () => {
        for (const { tree, line } of things) {
          if (line.done === "listed") continue;
          const real = replaceLeaves(tree, (leaf) => (onlyListed(leaf, rule) ? null : leaf));
          const report = panicOn() || !open ? null : await deps.engine.runTree(real, { owner: OWNER, event: pressEvent(), followRules: true }).done;
          const failure = report?.failures[0];
          const why = failure ? forAPart(failure) : report === null || report.status === "cancelled" ? STOPPED : null;
          if (why !== null) Object.assign(line, { text: `${line.text}. ${why}`.slice(0, 300), done: "failed" });
        }
      })().finally(() => (trying = false));
      await within(all, TRY_MS);
      // Something shown for a time, or waiting for its turn, carries on.
      return { ok: true, lines: things.map(({ line }) => ({ ...line })) };
    },

    remote() {
      const here = current();
      if (!run || !here) return null;
      const { minutes, movesOn } = here.part;
      return {
        name: here.show.name,
        part: here.part.name,
        number: here.at + 1,
        parts: here.show.parts.length,
        startedAt: run.startedAt,
        partStartedAt: run.partStartedAt,
        partEndsAt: minutes === null ? null : run.partStartedAt + minutes * 60_000,
        movesOn: movesOn && !run.staying && !isLast(here),
      };
    },
  };
}
