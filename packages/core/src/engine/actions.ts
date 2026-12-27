/**
 * The action framework (the framework half of task 5.3).
 *
 * - An action registry where modules register concrete actions (animation, sound, alert, chat
 *   message, OBS, music, widget). Only one is built in: "log", for tests.
 * - The composite steps every rule can use: sequence, parallel, random (weighted), wait, and set
 *   (a text variable from a template).
 * - Running a tree: steps run in order with timing from the schedule port; a failing or stuck
 *   action is reported and the rest carry on; a run can be cancelled; every action is told
 *   whether this is a test run, so it can avoid outside effects (task 5.5).
 * - An action's time limit counts its own work only: while it waits for its turn on stream
 *   (`whileQueued`) the limit stands still, and it starts afresh once the turn is given. How long
 *   something may wait is the scheduler's decision, so a held alert waits for as long as it is held.
 */
import { NEEDS_LOOK_PROBLEM, needsLook, type StreamEvent, type TwitchFeature } from "@showsteward/protocol";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import { evaluateConditions } from "./conditions.js";
import type { ActionNode, RuleKind } from "./rules.js";
import { renderTemplate } from "./template.js";

/** How long an action may run before it is stopped and reported, unless its definition says otherwise. */
export const DEFAULT_ACTION_TIMEOUT_MS = 60_000;
const ACTION_NAME = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/;

export interface RunRuleRef {
  id: string;
  name: string;
  kind: RuleKind;
}

/** How to do a step again: as a test, as a replay (no Test tag), or as part of the rehearsal running now. */
export interface AgainHow {
  test: boolean;
  replay?: boolean;
  rehearsal?: boolean;
}
export type Again = (how: AgainHow) => { fired: true; runId: string } | { fired: false; reason: string };

/** What a concrete action gets when it runs. */
export interface ActionContext {
  readonly runId: string;
  readonly event: StreamEvent;
  readonly rule: RunRuleRef;
  /**
   * A test run. The action must cause no outside effects: no chat message, no Twitch or OBS
   * change, no post to another service. It may still show itself in ShowSteward's own previews.
   */
  readonly test: boolean;
  /**
   * The streamer pressed Replay (decision record 46): it looks like the real thing, with no Test
   * tag (`showsTestTag`). `test` is true as well, because a replay sends nothing outside a second time.
   */
  readonly replay?: boolean;
  /**
   * Set going by rehearsal's pretend audience (D-47), or by the streamer while rehearsing: nothing it does may
   * reach Twitch, Discord or anything kept, also when it runs on after the rehearsal has ended.
   */
  readonly rehearsal?: boolean;
  /**
   * Does this one step again, for Replay on what it put on stream. Only in a run no rule made (a part of the
   * running order, a deck's button): a rule's play is replayed by running its rule again.
   */
  readonly again?: Again;
  /** Aborted when the run is cancelled or this action has run too long. Stop promptly when it fires. */
  readonly signal: AbortSignal;
  /** The run's text variables so far (event variables plus earlier "set" steps). */
  readonly variables: Readonly<Record<string, string>>;
  /** Fills a template from the run's variables. */
  render(template: string): string;
  /** Waits on the engine's schedule. Resolves true when the time is up, false if cancelled first. */
  sleep(ms: number): Promise<boolean>;
  /** Waits on the engine's schedule until the time is up (true) or `signal` fires (false). */
  sleepWith(ms: number, signal: AbortSignal): Promise<boolean>;
  /**
   * Aborted when the whole run is cancelled, also after this action has returned. For work an
   * action leaves running when it "carries on without waiting".
   */
  readonly runSignal: AbortSignal;
  now(): number;
  readonly logger: Logger;
  /**
   * The rules that started this run through "Run another rule", outermost first (empty for a run an
   * event started). The rule.run action refuses to start a rule already in it, so rules cannot loop.
   */
  readonly chain: readonly string[];
  /**
   * Waits for `turn` with this action's time limit standing still; the limit starts afresh when it
   * settles. Every wait for a place in a lane goes through it (../scheduler/turn.ts). Optional so
   * hand-made contexts in tests need not have it.
   */
  whileQueued?<T>(turn: Promise<T>): Promise<T>;
  /** Says what the action did, in plain words, for the run's step list ("Test run: would switch to Starting soon"). */
  note(text: string): void;
  /**
   * Gives later steps of the run a variable, as a "set" step does: "Make a clip" gives {clip_url}.
   * Optional so hand-made contexts in tests need not have it.
   */
  setVariable?(name: string, value: string): void;
  /**
   * Given when the run wants to hear how the rules it runs went (`RunRequest.followRules`): "Run
   * another rule" then fails when its rule didn't start, or failed. One it doesn't wait for is handed in here.
   */
  followRule?(went: Promise<void>): void;
}

/** Whether what a run puts on stream says "Test": a test run does, a replay looks like the real thing (decision record 46). */
export const showsTestTag = (ctx: Pick<ActionContext, "test" | "replay">): boolean => ctx.test && ctx.replay !== true;

/** An event an action is about to make happen: its type, and how to know it when it comes. */
export interface CausedEvent {
  type: string;
  matches(payload: Readonly<Record<string, unknown>>): boolean;
}

export interface ActionDefinition<P = unknown> {
  /** Lower-case dotted name used in rules: "sound.play", "chat.send", "obs.scene". */
  readonly name: string;
  /** Plain words for the editor: "Play a sound". */
  readonly label: string;
  /** Checks a rule's params. Throws an Error whose message says plainly what is wrong. */
  parse(params: Record<string, unknown>): P;
  /** Does the work. Resolves when finished, so a sequence waits for it. */
  run(params: P, context: ActionContext): void | Promise<void>;
  /** Longest it may work before it is stopped and reported. Waiting for its turn on stream does not count. */
  readonly timeoutMs?: number;
  /**
   * The event this action comes back as, when it has one a rule can listen for ("OBS scene
   * changed"). The engine then knows which rules led to that event, so they cannot set each other
   * off for ever.
   */
  causes?(params: P): CausedEvent;
  /** What stops these (valid) params working now, in plain words, for the rule editor; null when nothing does. */
  problem?(params: P): string | null;
  /** True when it reaches outside ShowSteward (Twitch, OBS, other services). Screens and test mode use it. */
  readonly outsideEffects?: boolean;
}

export interface ActionProblem {
  /** Where in the tree, e.g. "steps[1].branches[0]". */
  path: string;
  action: string;
  reason: string;
}

export interface ActionRegistry {
  /** Adds an action. Throws if the name is malformed or taken. Returns a function that removes it. */
  register<P>(definition: ActionDefinition<P>): () => void;
  get(name: string): ActionDefinition | undefined;
  list(): { name: string; label: string; outsideEffects: boolean }[];
  /** Unknown actions and bad params in a tree, for the rule editor. Empty when all is well. */
  check(tree: ActionNode): ActionProblem[];
}

export function createActionRegistry(): ActionRegistry {
  const actions = new Map<string, ActionDefinition>();
  const registry: ActionRegistry = {
    register(definition) {
      if (!ACTION_NAME.test(definition.name)) throw new Error(`Action name "${definition.name}" must be lower-case words joined by dots.`);
      if (actions.has(definition.name)) throw new Error(`An action called "${definition.name}" is already registered.`);
      const stored = definition as ActionDefinition;
      actions.set(definition.name, stored);
      return () => {
        if (actions.get(definition.name) === stored) actions.delete(definition.name);
      };
    },
    get: (name) => actions.get(name),
    list: () => [...actions.values()].map((a) => ({ name: a.name, label: a.label, outsideEffects: a.outsideEffects === true })),
    check(tree) {
      const problems: ActionProblem[] = [];
      walk(tree, "actions", (node, path) => {
        const definition = actions.get(node.action);
        if (!definition) {
          problems.push({ path, action: node.action, reason: missingAction(node.action) });
          return;
        }
        // From a file or an assistant, and not looked at yet (protocol needs-look.ts): for any action.
        if (needsLook(node.params)) {
          problems.push({ path, action: node.action, reason: NEEDS_LOOK_PROBLEM });
          return;
        }
        try {
          const params = definition.parse(node.params);
          const reason = definition.problem?.(params) ?? null;
          if (reason !== null) problems.push({ path, action: node.action, reason });
        } catch (err) {
          problems.push({ path, action: node.action, reason: `Its settings are not valid: ${messageOf(err)}` });
        }
      });
      return problems;
    },
  };
  return registry;
}

function walk(node: ActionNode, path: string, visit: (node: Extract<ActionNode, { type: "action" }>, path: string) => void): void {
  switch (node.type) {
    case "action":
      visit(node, path);
      return;
    case "sequence":
      node.steps.forEach((s, i) => walk(s, `${path}.steps[${i}]`, visit));
      return;
    case "parallel":
      node.branches.forEach((s, i) => walk(s, `${path}.branches[${i}]`, visit));
      return;
    case "random":
      node.choices.forEach((c, i) => walk(c.action, `${path}.choices[${i}].action`, visit));
      return;
    case "first":
      node.cases.forEach((c, i) => walk(c.action, `${path}.cases[${i}].action`, visit));
      if (node.otherwise) walk(node.otherwise, `${path}.otherwise`, visit);
      return;
    default:
      return;
  }
}

const missingAction = (name: string): string => `No action called "${name}" is installed in this copy of ShowSteward.`;

function messageOf(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.slice(0, 300) || "it failed without saying why";
}

// ---- The built-in "log" action ----

export interface LogActionParams {
  message: string;
  level: "info" | "warn";
}

/** Writes a line (a template) to ShowSteward's log. For tests and for checking a rule fires. */
export const logAction: ActionDefinition<LogActionParams> = {
  name: "log",
  label: "Write a line to ShowSteward's log",
  parse(params) {
    const { message, level = "info" } = params;
    if (typeof message !== "string" || message.length === 0 || message.length > 2000) throw new Error("message must be text of 1 to 2000 characters");
    if (level !== "info" && level !== "warn") throw new Error("level must be info or warn");
    return { message, level };
  },
  run(params, context) {
    context.logger[params.level](context.render(params.message), { rule: context.rule.id, run: context.runId, test: context.test });
  },
};

// ---- Running a tree ----

export interface ActionFailure {
  path: string;
  action: string;
  reason: string;
  /** It may have happened all the same: no clear answer came. */
  unsure?: true;
  /** Twitch's permission it needs and doesn't have. */
  feature?: TwitchFeature;
  /** It ran a rule that failed: how that went. */
  run?: RunReport;
}

/** "Run another rule" ran it, and it failed. */
export class RuleFailedError extends Error {
  constructor(
    message: string,
    readonly run: RunReport,
  ) {
    super(message);
    this.name = "RuleFailedError";
  }
}

/** What an error says about itself, or the one it was made from: whether it is certain, and a missing Twitch permission. */
function factsOf(err: unknown): Pick<ActionFailure, "unsure" | "feature" | "run"> {
  if (err instanceof RuleFailedError) return { run: err.run };
  let at = err;
  for (let depth = 0; depth < 5 && typeof at === "object" && at !== null; depth++) {
    const e = at as { unsure?: unknown; code?: unknown; feature?: unknown; cause?: unknown };
    if (e.code === "missing-permission" && typeof e.feature === "string") return { feature: e.feature as TwitchFeature };
    if (e.unsure === true) return { unsure: true };
    at = e.cause;
  }
  return {};
}

export type RunStatus = "completed" | "completed-with-failures" | "cancelled";

/** One action or wait in a run, with its timing: the rule editor's step list (S-17). */
export interface RunStep {
  /** Where in the tree: "actions.steps[1]". */
  path: string;
  type: "action" | "wait";
  /** The action's name; null for a wait. */
  action: string | null;
  /** Milliseconds from the start of the run. */
  startMs: number;
  endMs: number | null;
  status: "done" | "failed" | "cancelled" | "running";
  note: string | null;
  reason: string | null;
}

/** Most steps one run keeps. */
const MAX_STEPS = 400;

export interface RunReport {
  runId: string;
  rule: RunRuleRef;
  eventId: string;
  test: boolean;
  status: RunStatus;
  failures: ActionFailure[];
  /** Concrete actions started (composite steps not counted). */
  actionsRun: number;
  startedAt: number;
  endedAt: number;
  steps: RunStep[];
}

export interface RunHandle {
  readonly runId: string;
  /** Resolves when the run is over. Never rejects. */
  readonly done: Promise<RunReport>;
  /**
   * Resolves once `done` has and every action the run started has returned, including the clean-up
   * an action does after its signal fires (for example putting an OBS source back). After a cancel
   * this can be later than `done`. Never rejects.
   */
  readonly settled: Promise<void>;
  /** With `followRules`: once the rules it didn't wait for are over too, what of them failed. Never rejects. */
  readonly late: Promise<ActionFailure[]>;
  /** The text variables its steps have set so far ({clip_url}), for a run that carries on from this one. */
  readonly set: Readonly<Record<string, string>>;
  /** Stops the run: waits end at once, running actions are told through their signal, nothing further starts. */
  cancel(): void;
}

export interface RunnerDeps {
  registry: ActionRegistry;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
  /** A number from 0 (inclusive) to 1 (exclusive). Tests pass a seeded one. */
  random: () => number;
  /**
   * A real (not test) action is about to make this event happen; `chain`: the rules that led to it, this run's last.
   * May answer with a function that starts the note's window again: called when the action's wait for its turn ends.
   */
  onCause?: (event: CausedEvent, chain: readonly string[]) => (() => void) | void;
  /**
   * Rehearsal (D-47): an action that would only reach Twitch or Discord is listed, not run. Returns the
   * note for its step when it is listed, or null to run it. Never asked in a test run. `rehearsal`: the
   * run's own mark (RunRequest.rehearsal), whether or not a rehearsal runs now.
   */
  listInstead?: (definition: ActionDefinition, params: unknown, render: (template: string) => string, rehearsal: boolean) => string | null;
  /** The panic button (decision record 69): the note for a step that isn't done while it is on, or null to run it. Never asked in a test run. */
  holdBack?: (definition: ActionDefinition, params: unknown, event: StreamEvent) => string | null;
}

export interface RunRequest {
  runId: string;
  tree: ActionNode;
  event: StreamEvent;
  rule: RunRuleRef;
  test: boolean;
  /** See ActionContext.replay. Default false. */
  replay?: boolean;
  /** See ActionContext.rehearsal: decided once, by what set the run going. Default false. */
  rehearsal?: boolean;
  /** Starting variables: the event's, plus anything the engine adds ({commands}). */
  variables: Record<string, string>;
  /** See ActionContext.chain. Default empty. */
  chain?: readonly string[];
  /** See ActionContext.followRule. Default false: a rule that didn't start, or failed, is a note. */
  followRules?: boolean;
  /** See ActionContext.again: runs one step of this tree again, with the run's variables as they were. */
  again?: (step: ActionNode, variables: Readonly<Record<string, string>>, how: AgainHow) => ReturnType<Again>;
}

/** A timer on the schedule port that can also be cut short by a signal. */
function sleepOn(schedule: Schedule, ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = (): void => {
      cancel();
      resolve(false);
    };
    const cancel = schedule(
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve(true);
      },
      Math.max(0, ms),
    );
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * The index of the first case of a "first" node whose conditions the event meets, or null. Cases
 * hold only conditions about the event (the rule parser refuses the others), so no engine state
 * is needed.
 */
export function firstCase(node: Extract<ActionNode, { type: "first" }>, event: StreamEvent, now: number): number | null {
  const state = { live: null, chatTimes: [], cooldowns: new Map<string, number>(), lastRunAt: null, startedAt: now };
  const index = node.cases.findIndex((c) => evaluateConditions(c.when, { event, ruleId: "", now, state }).pass);
  return index === -1 ? null : index;
}

/** Picks a choice by weight. `roll` is from 0 to 1. */
export function pickWeighted<T extends { weight: number }>(choices: readonly T[], roll: number): T | undefined {
  const total = choices.reduce((sum, c) => sum + Math.max(0, c.weight), 0);
  if (total <= 0) return undefined;
  let point = Math.min(Math.max(roll, 0), 0.999999999) * total;
  for (const choice of choices) {
    const weight = Math.max(0, choice.weight);
    if (point < weight) return choice;
    point -= weight;
  }
  return [...choices].reverse().find((c) => c.weight > 0);
}

export function startRun(deps: RunnerDeps, request: RunRequest): RunHandle {
  const controller = new AbortController();
  const runSignal = controller.signal;
  const variables: Record<string, string> = { ...request.variables };
  const set: Record<string, string> = {};
  const failures: ActionFailure[] = [];
  const startedAt = deps.clock.now().getTime();
  let actionsRun = 0;
  const log = deps.logger.child("actions");
  const steps: RunStep[] = [];
  const chain = request.chain ?? [];
  const elapsed = (): number => Math.max(0, deps.clock.now().getTime() - startedAt);
  const addStep = (step: Omit<RunStep, "startMs" | "endMs" | "status" | "note" | "reason">): RunStep | null => {
    if (steps.length >= MAX_STEPS) return null;
    const entry: RunStep = { ...step, startMs: elapsed(), endMs: null, status: "running", note: null, reason: null };
    steps.push(entry);
    return entry;
  };
  const endStep = (step: RunStep | null, status: RunStep["status"], reason: string | null = null): void => {
    if (!step) return;
    step.endMs = elapsed();
    step.status = status;
    if (reason) step.reason = reason.slice(0, 600);
  };
  /** Actions still running, also after the run stopped waiting for them (cancelled or timed out). */
  const working = new Set<Promise<unknown>>();
  const late: Promise<ActionFailure[]>[] = [];

  const render = (template: string): string => renderTemplate(template, variables);
  /** Notes a failure and hands its reason back, for the step it belongs to. */
  const fail = (path: string, action: string, reason: string, facts: ReturnType<typeof factsOf> = {}): string => {
    failures.push({ path, action, reason, ...facts });
    log.warn("action failed", { rule: request.rule.id, run: request.runId, path, action, reason });
    return reason;
  };

  /** Runs one action. True when it failed: judged by itself, as others may be failing beside it. */
  async function runAction(node: Extract<ActionNode, { type: "action" }>, path: string): Promise<boolean> {
    const step = addStep({ path, type: "action", action: node.action });
    const failed = await runActionBody(node, path, step);
    endStep(step, failed !== null ? "failed" : runSignal.aborted ? "cancelled" : "done", failed);
    return failed !== null;
  }

  /** Why it failed, or null. */
  async function runActionBody(node: Extract<ActionNode, { type: "action" }>, path: string, step: RunStep | null): Promise<string | null> {
    const definition = deps.registry.get(node.action);
    if (!definition) return fail(path, node.action, missingAction(node.action));
    // A step from a file or an assistant that the streamer hasn't looked at does nothing (lesson 110).
    if (needsLook(node.params)) return fail(path, node.action, NEEDS_LOOK_PROBLEM);
    let params: unknown;
    try {
      params = definition.parse(node.params);
    } catch (err) {
      return fail(path, node.action, `Its settings are not valid: ${messageOf(err)}`);
    }
    actionsRun++;
    const listed = request.test
      ? null
      : (deps.holdBack?.(definition, params, request.event) ?? deps.listInstead?.(definition, params, render, request.rehearsal === true) ?? null);
    if (listed !== null) {
      if (step) step.note = listed.slice(0, 600);
      return null;
    }
    /** Starts the window of what this action causes again: its event comes once it has had its turn (lesson 13). */
    let causeAgain: (() => void) | undefined;
    if (!request.test && deps.onCause) {
      const event = definition.causes?.(params);
      if (event) causeAgain = deps.onCause(event, [...chain, request.rule.id]) ?? undefined;
    }
    const timeoutMs = definition.timeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS;
    type Outcome = { kind: "done" } | { kind: "error"; err: unknown } | { kind: "timeout" } | { kind: "cancelled" };
    let over = false;
    let timedOut = (): void => undefined;
    const timeout = new Promise<Outcome>((resolve) => (timedOut = () => resolve({ kind: "timeout" })));
    let stopLimit: () => void = () => undefined;
    const startLimit = (): void => {
      if (!over) stopLimit = deps.schedule(timedOut, timeoutMs);
    };
    /** Waits for a turn under way in this action. */
    let turns = 0;
    const whileQueued = async <T>(turn: Promise<T>): Promise<T> => {
      if (over) return turn;
      turns++;
      stopLimit();
      try {
        return await turn;
      } finally {
        turns--;
        if (turns === 0) {
          startLimit();
          causeAgain?.();
        }
      }
    };
    const own = new AbortController();
    const { again } = request;
    const asItWas = { ...variables };
    const stop = (): void => own.abort();
    runSignal.addEventListener("abort", stop, { once: true });
    const context: ActionContext = {
      runId: request.runId,
      event: request.event,
      rule: request.rule,
      test: request.test,
      ...(request.replay ? { replay: true } : {}),
      ...(request.rehearsal ? { rehearsal: true } : {}),
      ...(again ? { again: (how: AgainHow) => again(node, asItWas, how) } : {}),
      signal: own.signal,
      variables: asItWas,
      render,
      sleep: (ms) => sleepOn(deps.schedule, ms, own.signal),
      sleepWith: (ms, signal) => sleepOn(deps.schedule, ms, signal),
      runSignal,
      now: () => deps.clock.now().getTime(),
      logger: log,
      chain,
      whileQueued,
      note: (text) => {
        if (step) step.note = text.slice(0, 600);
      },
      setVariable: (name, value) => {
        variables[name] = set[name] = value;
      },
      ...(request.followRules
        ? {
            followRule: (went) =>
              void late.push(
                went.then(
                  () => [],
                  (err: unknown) => [{ path, action: node.action, reason: messageOf(err), ...factsOf(err) }],
                ),
              ),
          }
        : {}),
    };
    startLimit();
    const work: Promise<Outcome> = Promise.resolve()
      .then(() => definition.run(params, context))
      .then(
        (): Outcome => ({ kind: "done" }),
        (err: unknown): Outcome => ({ kind: "error", err }),
      );
    working.add(work);
    void work.then(() => working.delete(work));
    let onCancel = (): void => undefined;
    const cancelled = new Promise<Outcome>((resolve) => {
      onCancel = () => resolve({ kind: "cancelled" });
      if (runSignal.aborted) onCancel();
      else runSignal.addEventListener("abort", onCancel, { once: true });
    });
    const outcome = await Promise.race([work, timeout, cancelled]);
    over = true;
    stopLimit();
    runSignal.removeEventListener("abort", stop);
    runSignal.removeEventListener("abort", onCancel);
    if (outcome.kind === "error") return fail(path, node.action, messageOf(outcome.err), factsOf(outcome.err));
    if (outcome.kind === "timeout") {
      own.abort();
      const seconds = Math.max(1, Math.round(timeoutMs / 1000));
      return fail(path, node.action, `It took longer than ${seconds} second${seconds === 1 ? "" : "s"}, so ShowSteward stopped waiting for it.`, {
        unsure: true,
      });
    }
    return null;
  }

  /** Runs a node. True when it, or anything in it, failed. */
  async function exec(node: ActionNode, path: string): Promise<boolean> {
    if (runSignal.aborted) return false;
    switch (node.type) {
      case "sequence": {
        let failed = false;
        for (let i = 0; i < node.steps.length; i++) {
          if (await exec(node.steps[i] as ActionNode, `${path}.steps[${i}]`)) failed = true;
          if (runSignal.aborted || (node.stopOnError && failed)) break;
        }
        return failed;
      }
      case "parallel":
        return (await Promise.all(node.branches.map((b, i) => exec(b, `${path}.branches[${i}]`)))).includes(true);
      case "random": {
        const choice = pickWeighted(node.choices, deps.random());
        return choice ? exec(choice.action, `${path}.choices[${node.choices.indexOf(choice)}].action`) : false;
      }
      case "first": {
        const index = firstCase(node, request.event, deps.clock.now().getTime());
        if (index !== null) return exec((node.cases[index] as { action: ActionNode }).action, `${path}.cases[${index}].action`);
        return node.otherwise ? exec(node.otherwise, `${path}.otherwise`) : false;
      }
      case "wait": {
        const step = addStep({ path, type: "wait", action: null });
        const full = await sleepOn(deps.schedule, node.ms, runSignal);
        endStep(step, full ? "done" : "cancelled");
        return false;
      }
      case "set":
        variables[node.name] = set[node.name] = render(node.template);
        return false;
      case "action":
        try {
          return await runAction(node, path);
        } catch (err) {
          fail(path, node.action, messageOf(err));
          return true;
        }
    }
  }

  const done: Promise<RunReport> = exec(request.tree, "actions").then(() => ({
    runId: request.runId,
    rule: request.rule,
    eventId: request.event.id,
    test: request.test,
    status: runSignal.aborted ? "cancelled" : failures.length > 0 ? "completed-with-failures" : "completed",
    failures,
    actionsRun,
    startedAt,
    endedAt: deps.clock.now().getTime(),
    steps,
  }));

  // Nothing new starts once `done` has resolved, so the actions still running then are all there are.
  const settled = done.then(() => Promise.all([...working])).then(() => undefined);

  return { runId: request.runId, done, settled, late: done.then(() => Promise.all(late)).then((all) => all.flat()), set, cancel: () => controller.abort() };
}
