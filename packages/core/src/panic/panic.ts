/**
 * The panic button (mock-ups D-36 to D-39, decision record 45). Setting it off starts the
 * streamer's steps from the top, a moment apart; none waits for the one before, and one that can't
 * be done stops nothing. Undo starts them back from the bottom. What a step does is steps.ts's;
 * this file keeps the order, the five seconds each has, and what Undo needs.
 *
 * - Each step keeps what it found before it acts, in the settings area "panic-now". After a restart
 *   the panic is still on: new alerts are held, the overlay stays hidden, and Undo works. An Undo
 *   that was cut off goes on, each step once OBS or Twitch is connected again; and one that couldn't
 *   put everything back is kept until that is done or it is closed.
 * - Pressed again before everything is back, the new panic takes over what is still to be put back
 *   (`carried`), so its Undo goes back to how things were before the first.
 * - What was changed on Twitch is put back only on the channel it was changed on.
 * - A step marked not done after five seconds may still land: it then turns to done. One that lands
 *   after its Undo is put straight back.
 * - "Put back" undoes one step. With nothing left to put back, panic is over.
 * - Pressing while panic is on does nothing: a second press can't undo the first. Pressing at any
 *   other time sets it off at once, also while an Undo is on its way.
 */
import {
  PANIC_FIXED_KINDS,
  PANIC_HOTKEY_MS,
  PANIC_LIMITS,
  PANIC_STEP_MS,
  PANIC_UNDONE_MS,
  panicCounts,
  panicStepUndoable,
  type PanicFound,
  type PanicFrom,
  type PanicProblem,
  type PanicSettings,
  type PanicState,
  type PanicStep,
  type PanicStepState,
} from "@showsteward/protocol";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { panicArea, panicNowArea } from "./areas.js";
import { PanicStepError, stillAsLeft, stepDriver, type Done, type PanicParts, type PutBack, type StepDriver } from "./steps.js";

/** The steps start this far apart, so they can be seen to run from the top (D-37). */
export const PANIC_STEP_GAP_MS = 100;
/** An Undo that goes on after a restart gives OBS and Twitch this long to connect. */
export const PANIC_RESUME_MS = 30_000;
const LOOK_EVERY_MS = 500;

export interface PanicDeps {
  settings: Pick<Settings, "get" | "set" | "subscribe">;
  parts: Omit<PanicParts, "wait">;
  clock: Clock;
  logger: Logger;
  /** One line in Activity. */
  note: (line: { text: string; ok: boolean }) => void;
  schedule?: Schedule;
}

export interface Panic {
  /** Takes up a panic that was on when ShowSteward closed. Call before anything goes on the overlay. */
  start(): void;
  /** Panic stays on: it is taken up again at the next start. */
  stop(): void;
  state(): PanicState;
  subscribe(listener: (state: PanicState) => void): () => void;
  /** Something the state is drawn from may have changed: the queue, OBS's scene, Twitch's sign-in. */
  refresh(): void;
  /** Sets it off. Does nothing while it is on. */
  press(from: PanicFrom): PanicState;
  /** A hotkey's press: the first only arms it, unless S-33 says once. */
  pressHotkey(): PanicState;
  undo(from: PanicFrom): PanicState;
  /** Puts back one step. */
  putBack(id: string): PanicState;
  /** Tries again: a step that wasn't done, or one that couldn't be put back. */
  retry(id: string): PanicState;
  setDropHeld(on: boolean): PanicState;
  /** Closes "Undone". */
  close(): PanicState;
  saveSettings(settings: PanicSettings): Promise<PanicState>;
}

interface Entry {
  step: PanicStep;
  driver: StepDriver;
  state: PanicStepState;
  found: PanicFound | null;
  /** What an earlier panic found and its Undo didn't put back. It is still to be put back, whatever becomes of this step. */
  carried: PanicFound | null;
  /** Counts each try, so the answer to one given up on is known for what it is. */
  attempt: number;
  /** The same, of the tries forwards only. */
  runs: number;
  /** The try under way: Undo waits for it. */
  running: Promise<void> | null;
}

interface Session {
  phase: "running" | "on" | "undoing" | "undone";
  since: number;
  endedAt: number | null;
  from: PanicFrom;
  dropHeld: boolean;
  entries: Entry[];
  /** Said in Activity once every step has had its go. */
  noted: boolean;
}

const WHERE: Readonly<Record<PanicFrom, string>> = {
  dashboard: "on the dashboard",
  studio: "in the Studio",
  hotkey: "with a hotkey",
  deck: "on a deck",
  tray: "in the tray menu",
};

const OF_OBS: ReadonlySet<string> = new Set(["scene", "mute-source", "filter"]);
const OF_TWITCH: ReadonlySet<string> = new Set(["followers-only", "subs-only", "emotes-only", "shield-mode", "chat-message"]);
const CLOSED: PanicProblem = { reason: "ShowSteward closed before this was done.", fix: "try-again", feature: null };
const CLOSED_PUTTING_BACK: PanicProblem = { reason: "ShowSteward closed before this was put back.", fix: "try-again", feature: null };

const UNDONE_FIRST: PanicProblem = { reason: "Undone before it was done.", fix: "try-again", feature: null };

function tooSlow(step: PanicStep): PanicProblem {
  const who = OF_TWITCH.has(step.kind) ? "Twitch" : OF_OBS.has(step.kind) ? "OBS" : null;
  return { reason: who ? `${who} didn't answer within 5 seconds.` : "It wasn't done within 5 seconds.", fix: "try-again", feature: null };
}

/** What a step changes: two with the same are the same step, whatever else was chosen for them. */
function thingOf(step: PanicStep): string {
  switch (step.kind) {
    case "music":
      return `music ${step.how}`;
    case "mute-source":
      return JSON.stringify([step.kind, step.source]);
    case "filter":
      return JSON.stringify([step.kind, step.source, step.filter]);
    default:
      return step.kind;
  }
}

const steps = (n: number): string => `${n} ${n === 1 ? "step" : "steps"}`;

/** What Activity says of the chat commands held meanwhile, or null when there were none. */
function commandsLine({ held, pastLimit }: { held: number; pastLimit: number }, drop: boolean): string | null {
  if (held === 0) return null;
  const n = (count: number): string => `${count} chat ${count === 1 ? "command" : "commands"}`;
  const were = (count: number): string => (count === 1 ? "was" : "were");
  if (drop) return `${n(held + pastLimit)} held meanwhile ${were(held + pastLimit)} dropped`;
  return `${n(held)} held meanwhile ${held === 1 ? "runs" : "run"} now${pastLimit > 0 ? `; ${pastLimit} more came than ShowSteward holds, and ${were(pastLimit)} dropped` : ""}`;
}

export function createPanic(deps: PanicDeps): Panic {
  const { settings, clock } = deps;
  const log = deps.logger.child("panic");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => clock.now().getTime();
  const parts: PanicParts = { ...deps.parts, wait: (ms) => new Promise((resolve) => void schedule(resolve, ms)) };
  const listeners = new Set<(state: PanicState) => void>();
  const cleanups: (() => void)[] = [];

  let session: Session | null = null;
  let pressAgainUntil: number | null = null;
  let cancelArmed: (() => void) | null = null;
  let cancelClose: (() => void) | null = null;
  let told = "";
  let stopped = false;

  // ---------------------------------------------------------------- what windows see

  /** It changed something, and that hasn't been put back. */
  const isDone = (e: Entry): boolean => e.state.status === "done" && (e.state.undo === "none" || e.state.undo === "failed");
  const canPutBack = (e: Entry): boolean => isDone(e) && panicStepUndoable(e.step.kind);
  const notPutBack = (s: Session): boolean => s.entries.some((e) => e.state.undo === "failed" || e.state.undo === "running");
  /** Given up on with the change perhaps made: Undo looks, and puts back what it finds. */
  const maybeDone = (e: Entry): boolean => e.state.status === "failed" && (e.found ?? e.carried) !== null && panicStepUndoable(e.step.kind);
  const isOn = (s: Session): boolean => s.phase === "running" || s.phase === "on";

  function view(): PanicState {
    const s = session;
    const alerts = s?.entries.find((e) => e.step.kind === "stop-alerts");
    const holding = s !== null && s.phase !== "undone" && alerts?.state.status === "done" && alerts.state.undo !== "done";
    const held = holding ? (parts.alerts.held() ?? 0) : null;
    return {
      phase: s?.phase ?? "off",
      since: s?.since ?? null,
      endedAt: s?.endedAt ?? null,
      from: s?.from ?? null,
      steps: (s?.entries ?? []).map((e) => shown(e, s as Session, held)),
      scene: s ? sceneSeen(s) : null,
      dropHeld: s?.dropHeld ?? false,
      held,
      heldCommands: s !== null && s.phase !== "undone" ? parts.commands.held() : 0,
      pressAgainUntil,
      settings: settings.get(panicArea),
    };
  }

  function shown(e: Entry, s: Session, held: number | null): PanicStepState {
    const state: PanicStepState = { ...e.state, canPutBack: s.phase === "on" && canPutBack(e) };
    if (state.problem?.fix === "open-chat" && parts.twitchConnected()) state.problem = { ...state.problem, fix: "try-again" };
    if (e.step.kind === "stop-alerts" && state.status === "done" && held !== null) {
      if (held > 0) state.detail = `${held} new ${held === 1 ? "alert" : "alerts"} held since`;
      state.putsBack =
        held === 0
          ? "Alerts on"
          : s.dropHeld
            ? `Alerts on; the ${held} held dropped`
            : `Alerts on; the ${held} held ${held === 1 ? "one waits" : "ones wait"} for you`;
    }
    return state;
  }

  /** The panic scene, while it is what OBS shows. */
  function sceneSeen(s: Session): string | null {
    const e = s.entries.find((entry) => entry.step.kind === "scene");
    const scene = typeof e?.found?.to === "string" ? e.found.to : null;
    if (!e || scene === null || s.phase === "undone") return null;
    const on = e.state.status === "same" || isDone(e);
    return on && parts.obs?.state().currentScene?.name === scene ? scene : null;
  }

  function tell(): void {
    const state = view();
    const text = JSON.stringify(state);
    if (text === told) return;
    told = text;
    for (const listener of [...listeners]) {
      try {
        listener(state);
      } catch (err) {
        log.error("a panic listener failed", { error: err });
      }
    }
  }

  function keep(): void {
    // Closing takes OBS and Twitch away too: what is kept is how it was before that.
    if (stopped) return;
    const s = session;
    const value =
      s === null || (s.phase === "undone" && !notPutBack(s))
        ? { panic: null }
        : {
            panic: {
              phase: s.phase,
              since: s.since,
              endedAt: s.endedAt,
              from: s.from,
              dropHeld: s.dropHeld,
              steps: s.entries.map(({ step, state, found, carried }) => ({ step, state, found, carried })),
            },
          };
    settings.set(panicNowArea, value).catch((err: unknown) => log.warn("the panic button's Undo could not be saved", { error: err }));
  }

  const changed = (): void => {
    keep();
    tell();
  };

  // ---------------------------------------------------------------- one step, forwards

  function newEntry(step: PanicStep): Entry {
    const driver = stepDriver(step, parts);
    return {
      step,
      driver,
      found: null,
      carried: null,
      attempt: 0,
      runs: 0,
      running: null,
      state: {
        id: step.id,
        kind: step.kind,
        status: "waiting",
        title: driver.words.title,
        text: driver.words.title,
        did: driver.words.title,
        detail: null,
        putsBack: "",
        problem: null,
        undo: "none",
        undone: null,
        canPutBack: false,
      },
    };
  }

  /** A step with nothing to do now but be put back: of a panic before this one, and not among this one's. */
  function leftOver(s: Session, { step, state }: Entry, found: PanicFound): void {
    if (s.entries.length >= PANIC_FIXED_KINDS.length + PANIC_LIMITS.added + PANIC_LIMITS.carried) return;
    const e = newEntry(step);
    let id = step.id;
    for (let n = 2; s.entries.some((other) => other.step.id === id); n++) id = `${step.id.slice(0, 28)}-${n}`;
    e.step = { ...step, id };
    e.found = e.carried = found;
    e.state = { ...state, id, status: "done", undo: "none", undone: null, problem: null, putsBack: state.putsBack || "Back as it was" };
    s.entries.push(e);
  }

  /** What the panic before this one changed and hasn't put back is now this one's to put back. */
  function takeOver(s: Session, earlier: Session): void {
    for (const old of earlier.entries) {
      const { status, undo } = old.state;
      const found = old.found ?? old.carried;
      const still =
        old.carried !== null ||
        undo === "failed" ||
        undo === "running" ||
        (earlier.phase === "undoing" && (status === "done" || status === "failed" || status === "running"));
      if (!found || !still || undo === "done" || undo === "left" || !panicStepUndoable(old.step.kind)) continue;
      const same = s.entries.find((e) => e.carried === null && thingOf(e.step) === thingOf(old.step));
      if (!same) {
        leftOver(s, old, found);
        continue;
      }
      same.carried = found;
      // They are still held, so there is nothing to stop, and what is held stays so.
      if (old.step.kind === "stop-alerts" && isDone(old)) {
        same.found = found;
        same.state = { ...old.state, id: same.step.id, undo: "none", problem: null };
      }
    }
  }

  /** The step of the panic that is on now that changes the same as this one of a panic before it. */
  const sameNow = (old: Entry): Entry | undefined =>
    session && isOn(session) && !session.entries.includes(old) ? session.entries.find((e) => thingOf(e.step) === thingOf(old.step)) : undefined;

  /** An earlier panic's step was put back after this one was pressed, too late to be stopped: this one's is done again. */
  function doAgain(old: Entry): void {
    const [s, e] = [session, sameNow(old)];
    if (!s || !e) return;
    const wanted = (): boolean => session === s && isOn(s) && s.entries.includes(e) && e.state.status !== "waiting" && e.state.undo === "none";
    if (!wanted()) return;
    void Promise.resolve(e.running).then(() => {
      if (!wanted()) return;
      run(s, e);
      changed();
    });
  }

  function problemOf(err: unknown, e: Entry): PanicProblem {
    if (err instanceof PanicStepError) return err.problem;
    log.error("a step of the panic button failed", { step: e.step.kind, error: err });
    return { reason: "Something went wrong in ShowSteward. The logs say what.", fix: "try-again", feature: null };
  }

  /** Runs `work` with the five seconds a step has. `late` hears how it went after they were up. */
  function limited<T>(work: Promise<T>, late: (result: T) => void): Promise<{ ok: true; value: T } | { ok: false; error: unknown } | "too-slow"> {
    return new Promise((resolve) => {
      let over = false;
      const cancel = schedule(() => {
        over = true;
        resolve("too-slow");
      }, PANIC_STEP_MS);
      work.then(
        (value) => {
          if (over) return late(value);
          cancel();
          resolve({ ok: true, value });
        },
        (error: unknown) => {
          if (over) return log.warn("a step of the panic button failed after its time was up", { error });
          cancel();
          resolve({ ok: false, error });
        },
      );
    });
  }

  type Landed = { same: string; leaves: string } | Done;

  function land(s: Session, e: Entry, result: Landed): void {
    if ("same" in result) e.state = { ...e.state, status: "same", text: result.same, did: result.same, putsBack: result.leaves, problem: null };
    else {
      e.found = { ...e.found, ...result.found };
      e.state = { ...e.state, status: "done", text: result.text, did: result.did, detail: result.detail ?? null, putsBack: result.putsBack, problem: null };
    }
    settled(s);
  }

  function run(s: Session, e: Entry): void {
    const attempt = ++e.attempt;
    const thisRun = ++e.runs;
    const current = (): boolean => e.attempt === attempt && session === s && e.state.undo === "none" && s.phase !== "undoing" && s.phase !== "undone";
    e.state = { ...e.state, status: "running", text: e.driver.words.doing, problem: null };

    const work = async (): Promise<Landed> => {
      const on = OF_TWITCH.has(e.step.kind) ? parts.channel() : null;
      // What was found on one channel says nothing about another.
      if (on && e.found?.channel !== undefined && e.found.channel !== on.id) e.found = null;
      if (on && e.carried?.channel !== undefined && e.carried.channel !== on.id) {
        leftOver(s, e, e.carried);
        e.carried = null;
      }
      // Found already: a step tried again keeps what it was before the first try, not what that try left.
      if (e.found === null) {
        const look = await e.driver.look();
        // Undone, or tried again, while it was still looking: it does nothing any more.
        if (!current()) throw new PanicStepError(UNDONE_FIRST);
        e.carried = e.carried && (e.driver.stillAsLeft ?? stillAsLeft)(e.carried, look);
        const found = e.carried ?? look.found;
        if (found) e.found = { ...found, ...(on ? { channel: on.id, channelName: on.name } : {}) };
        if ("same" in look && !e.carried) return look;
        keep();
      }
      return e.driver.act(e.found ?? {});
    };
    const late = (result: Landed): void => {
      if (current()) return land(s, e, result);
      // A panic pressed since wants it like this, and puts it back with the rest.
      const since = sameNow(e);
      if (since) {
        if (since.found === null && (since.state.status === "waiting" || since.state.status === "running")) since.carried ??= e.found;
        return;
      }
      // It landed after its Undo, so it is put back by itself. (A newer try speaks for itself.)
      if (e.runs === thisRun && !("same" in result) && e.found && panicStepUndoable(e.step.kind)) {
        log.info("a step landed after Undo and is put back", { step: e.step.kind });
        Promise.resolve(e.driver.putBack(e.found, { drop: s.dropHeld })).then(
          () => doAgain(e),
          (err: unknown) => log.warn("it could not be put back", { error: err }),
        );
      }
    };

    const done = limited(work(), late).then((outcome) => {
      if (e.attempt !== attempt) return;
      e.running = null;
      if (outcome !== "too-slow" && outcome.ok) return land(s, e, outcome.value);
      const problem = outcome === "too-slow" ? tooSlow(e.step) : problemOf(outcome.error, e);
      log.warn("a step of the panic button was not done", { step: e.step.kind, reason: problem.reason });
      e.state = { ...e.state, status: "failed", text: e.state.title, problem };
      settled(s);
    });
    e.running = done;
  }

  /** A step has finished, one way or the other. */
  function settled(s: Session): void {
    if (session !== s) return;
    if (s.phase === "running" && s.entries.every((e) => e.state.status !== "waiting" && e.state.status !== "running")) {
      s.phase = "on";
      if (!s.noted) {
        s.noted = true;
        const { total, done, failed } = panicCounts({ steps: s.entries.map((e) => e.state) });
        const missed = s.entries.filter((e) => e.state.status === "failed").map((e) => e.state.title);
        deps.note({
          text: `Panic button pressed ${WHERE[s.from]}: ${failed === 0 ? `${steps(total)} done` : `${done} of ${steps(total)} done. Not done: ${missed.join(", ")}`}`,
          ok: failed === 0,
        });
      }
    }
    changed();
  }

  // ---------------------------------------------------------------- and back

  function back(s: Session, e: Entry): Promise<void> {
    const attempt = ++e.attempt;
    const unsure = e.state.status === "failed" && e.carried === null;
    e.state = { ...e.state, undo: "running", ...(unsure ? {} : { status: "done", problem: null }) };
    changed();

    const finish = (result: PutBack): void => {
      e.carried = null;
      // A step that wasn't done, and proves not to have been: nothing to say about it.
      if (unsure && result.left) e.state = { ...e.state, undo: "none" };
      else e.state = { ...e.state, status: "done", undo: result.left ? "left" : "done", undone: result.text, problem: null };
    };
    const work = async (): Promise<PutBack> => {
      const found = e.found ?? e.carried ?? {};
      const { channel, channelName } = found;
      const on = parts.channel();
      if (on && typeof channel === "string" && channel !== on.id) {
        const reason = `The panic button changed this on another channel. Sign in as ${String(channelName)} to put it back.`;
        throw new PanicStepError({ reason, fix: "try-again", feature: null });
      }
      const result = await e.driver.putBack(found, { drop: s.dropHeld });
      if (!result.left) doAgain(e);
      return result;
    };
    const late = (result: PutBack): void => {
      if (e.attempt !== attempt || session !== s) return;
      finish(result);
      over(s);
    };
    const done = limited(work(), late).then((outcome) => {
      if (e.attempt !== attempt) return;
      e.running = null;
      if (outcome !== "too-slow" && outcome.ok) finish(outcome.value);
      else {
        const problem = outcome === "too-slow" ? tooSlow(e.step) : problemOf(outcome.error, e);
        log.warn("a step of the panic button could not be put back", { step: e.step.kind, reason: problem.reason });
        // Whether a step that wasn't done changed anything can't be told, so it goes on saying why it wasn't done.
        e.state = unsure ? { ...e.state, undo: "none" } : { ...e.state, undo: "failed", problem };
      }
      if (session === s) over(s);
    });
    e.running = done;
    return done;
  }

  /** After something was put back: is that all of it? */
  function over(s: Session): void {
    if (s.phase === "undoing" || s.phase === "undone") return changed();
    const left = s.entries.some(
      (e) => canPutBack(e) || e.carried !== null || e.state.undo === "running" || e.state.status === "running" || e.state.status === "waiting",
    );
    if (left) return changed();
    finishUndo(s, "Panic is over: every step was put back");
  }

  function finishUndo(s: Session, line: string): void {
    s.phase = "undone";
    s.endedAt = now();
    // Once everything is back as it was, so a command that switches a scene does what it says.
    const said = commandsLine(parts.commands.letGo(s.dropHeld), s.dropHeld);
    if (said) line = `${line}. ${said}`;
    const missed = s.entries.filter((e) => e.state.undo === "failed");
    deps.note({ text: missed.length === 0 ? line : `${line}. Not put back: ${missed.map((e) => e.state.title).join(", ")}`, ok: missed.length === 0 });
    changed();
    closeSoon(s);
  }

  /** "Undone" closes by itself, unless a step couldn't be put back. */
  function closeSoon(s: Session): void {
    cancelClose?.();
    cancelClose = null;
    if (notPutBack(s)) return;
    cancelClose = schedule(() => {
      cancelClose = null;
      if (session === s) forget();
    }, PANIC_UNDONE_MS);
  }

  function forget(): void {
    cancelClose?.();
    cancelClose = null;
    session = null;
    changed();
  }

  const apart = (i: number): Promise<void> => (i === 0 ? Promise.resolve() : parts.wait(i * PANIC_STEP_GAP_MS));

  /** What the step needs has answered since ShowSteward started, so it can see how things are. */
  function reachable({ step: { kind } }: Entry): boolean {
    if (OF_OBS.has(kind)) return parts.obs?.state().status === "connected";
    if (!OF_TWITCH.has(kind)) return true;
    return parts.twitchConnected() && (kind === "shield-mode" ? parts.shield.state().active !== null : parts.chatModes.settings().modes !== null);
  }
  async function untilReachable(s: Session, e: Entry): Promise<void> {
    for (let waited = 0; waited < PANIC_RESUME_MS && !stopped && session === s && !reachable(e); waited += LOOK_EVERY_MS) await parts.wait(LOOK_EVERY_MS);
  }

  async function undoAll(s: Session, from: PanicFrom, afterRestart: boolean): Promise<void> {
    // Steps not begun never begin; what is on its way is waited for, so it can be put back.
    s.entries = s.entries.filter((e) => e.state.status !== "waiting" || e.carried !== null);
    for (const e of s.entries) if (e.state.status === "waiting") e.state = { ...e.state, status: "failed", problem: UNDONE_FIRST };
    const pending = s.entries.filter((e) => e.state.status !== "same").reverse();
    await Promise.all(
      pending.map(async (e, i) => {
        await apart(i);
        await e.running;
        if (afterRestart && (canPutBack(e) || maybeDone(e))) await untilReachable(s, e);
        if (session === s && !stopped && (canPutBack(e) || maybeDone(e))) await back(s, e);
      }),
    );
    if (session === s && !stopped) finishUndo(s, `Panic button undone ${WHERE[from]}`);
  }

  // ---------------------------------------------------------------- pressed

  function disarm(): void {
    cancelArmed?.();
    cancelArmed = null;
    pressAgainUntil = null;
  }

  function press(from: PanicFrom): PanicState {
    disarm();
    const earlier = session;
    if (earlier && isOn(earlier)) {
      tell();
      return view();
    }
    if (stopped) return view();
    cancelClose?.();
    cancelClose = null;
    const chosen = settings.get(panicArea);
    const s: Session = {
      phase: "running",
      since: now(),
      endedAt: null,
      from,
      dropHeld: chosen.dropHeld,
      entries: chosen.steps.filter((step) => step.on).map(newEntry),
      noted: false,
    };
    if (earlier) takeOver(s, earlier);
    session = s;
    parts.commands.hold();
    log.warn("panic button pressed", { from, steps: s.entries.map((e) => e.step.kind) });
    s.entries.forEach((e, i) => {
      if (e.state.status !== "waiting") return;
      if (i === 0) return run(s, e);
      schedule(() => {
        if (session !== s || s.phase !== "running" || e.state.status !== "waiting") return;
        run(s, e);
        tell();
      }, i * PANIC_STEP_GAP_MS);
    });
    // Every step is switched off: there is nothing to do, and the bar says so.
    if (s.entries.every((e) => e.state.status === "done")) settled(s);
    else changed();
    return view();
  }

  const find = (id: string): Entry | undefined => session?.entries.find((e) => e.step.id === id);

  function undo(from: PanicFrom, afterRestart = false): PanicState {
    const s = session;
    if (!s || s.phase === "undoing" || s.phase === "undone") return view();
    s.phase = "undoing";
    log.warn("panic button undone", { from });
    changed();
    undoAll(s, from, afterRestart).catch((err: unknown) => log.error("the panic button's Undo failed", { error: err }));
    return view();
  }

  return {
    start() {
      stopped = false;
      cleanups.push(settings.subscribe(panicArea, () => (takeUpChoices() ? changed() : tell())));
      const kept = settings.get(panicNowArea).panic;
      if (!kept) return;
      const over = kept.phase === "undone";
      const s: Session = {
        phase: over ? "undone" : "on",
        since: kept.since,
        endedAt: kept.endedAt ?? null,
        from: kept.from,
        dropHeld: kept.dropHeld,
        noted: true,
        entries: [],
      };
      s.entries = kept.steps.map(({ step, state, found, carried }) => {
        const e = newEntry(step);
        const begun = state.status === "running" || state.status === "waiting";
        e.found = found ? { ...found } : null;
        e.carried = carried ? { ...carried } : null;
        e.state = {
          ...state,
          ...(begun ? { status: "failed" as const, text: state.title, problem: CLOSED } : {}),
          undo: state.undo === "running" ? "none" : state.undo,
          ...(over && state.undo === "running" ? { undo: "failed" as const, problem: CLOSED_PUTTING_BACK } : {}),
        };
        return e;
      });
      session = s;
      if (over) {
        log.warn("the panic button's Undo still has steps that were not put back");
        return changed();
      }
      parts.commands.hold();
      for (const e of s.entries) if (isDone(e)) resume(e);
      log.warn("panic is still on from before ShowSteward closed", { since: new Date(s.since).toISOString() });
      // An Undo that was on its way goes on.
      if (kept.phase === "undoing") undo(kept.from, true);
      else changed();
    },

    stop() {
      stopped = true;
      disarm();
      cancelClose?.();
      cancelClose = null;
      for (const cleanup of cleanups.splice(0)) cleanup();
    },

    state: view,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    refresh: tell,
    press,

    pressHotkey() {
      if (session && isOn(session)) return view();
      if (settings.get(panicArea).hotkey === "once" || (pressAgainUntil !== null && now() <= pressAgainUntil)) return press("hotkey");
      disarm();
      pressAgainUntil = now() + PANIC_HOTKEY_MS;
      cancelArmed = schedule(() => {
        disarm();
        tell();
      }, PANIC_HOTKEY_MS);
      tell();
      return view();
    },

    undo: (from) => undo(from),

    putBack(id) {
      const [s, e] = [session, find(id)];
      if (s && e && s.phase === "on" && canPutBack(e)) void back(s, e);
      return view();
    },

    retry(id) {
      const [s, e] = [session, find(id)];
      if (!s || !e || s.phase === "undoing") return view();
      if (e.state.undo === "failed") {
        cancelClose?.();
        cancelClose = null;
        void back(s, e).then(() => {
          if (session === s && s.phase === "undone") closeSoon(s);
        });
      } else if (e.state.status === "failed" && s.phase !== "undone") {
        run(s, e);
        changed();
      }
      return view();
    },

    setDropHeld(on) {
      if (session && session.phase !== "undone") {
        session.dropHeld = on;
        changed();
      }
      return view();
    },

    close() {
      if (session?.phase === "undone") forget();
      return view();
    },

    async saveSettings(next) {
      await settings.set(panicArea, next);
      return view();
    },
  };

  /**
   * "Choose a scene" done while panic is on: the step that wasn't done is now the one chosen, and
   * waits for Try again, so changing a setting never switches a live scene by itself.
   */
  function takeUpChoices(): boolean {
    if (session?.phase !== "on") return false;
    let any = false;
    session.entries = session.entries.map((e) => {
      const fix = e.state.status === "failed" && e.found === null ? e.state.problem?.fix : null;
      const step = settings.get(panicArea).steps.find((s) => s.id === e.step.id && s.kind === e.step.kind);
      if ((fix !== "choose-scene" && fix !== "choose-step") || !step || JSON.stringify(step) === JSON.stringify(e.step)) return e;
      any = true;
      const chosen = newEntry(step);
      chosen.carried = e.carried;
      chosen.state = {
        ...chosen.state,
        status: "failed",
        problem: { reason: "You have changed this step since. Try again to do it now.", fix: "try-again", feature: null },
      };
      return chosen;
    });
    return any;
  }

  /** What a step of ShowSteward's own leaves on only while it runs is put on again after a restart. */
  function resume(e: Entry): void {
    if (e.step.kind === "stop-alerts") parts.alerts.hold();
    if (e.step.kind === "hide-overlay") parts.overlay.setHidden(true);
    if (e.step.kind === "pause-timers") parts.timers.setPaused(true);
  }
}
