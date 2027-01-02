/**
 * The engine (tasks 5.1 to 5.3): event -> rule -> conditions -> actions.
 *
 * On each event from the bus it keeps a little state (live or not, recent chat activity), turns
 * "!word" chat messages into chat.command events, finds the enabled rules with a trigger that
 * matches, checks their conditions, starts their cooldowns and runs their actions.
 *
 * The engine runs the whole rule at once; waiting for a turn on stream is per action. Each
 * on-stream action (an animation, a sound, a chat message) asks the scheduler for a place in its
 * lane, so a command's chat reply never waits behind its animation (architecture section 4, S-13,
 * S-17 "carries on without waiting").
 *
 * Per rule (S-17 "Running"):
 * - `whileRunning` says what a new start does while the rule is still running: wait its turn,
 *   run alongside, or be ignored.
 * - `alsoPlayAlert` off: when the rule runs for an event, the alert rules for that event do not
 *   ("this rule replaces it").
 *
 * Rules that set each other off ("when the title changes, set it to A" and another that sets B)
 * are stopped two ways. An event one of ShowSteward's own actions made happen carries the rules that
 * led to it, and none of them is started by it again. And a rule that events like that start
 * RUNAWAY.starts times in RUNAWAY.windowMs is off for RUNAWAY.offMs, which Activity says.
 *
 * An event can come in quietly (decision record 51, `quiet` on the bus): with "alerts", the alert
 * rules for it do not run and the streamer's own rules do; with "everything", no rule runs; with
 * "later", every rule that shows an alert waits for `handleAlerts`, and the others run.
 *
 * Every matching rule's outcome (fired, skipped and why, finished) goes to subscribers, for the
 * activity view.
 */
import { randomUUID } from "node:crypto";
import { CATCH_UP_EVENT, goalMatches, paidWithRealMoney, type Result, type StreamEvent, type TwitchGoalType } from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import {
  RuleFailedError,
  startRun,
  type ActionDefinition,
  type ActionRegistry,
  type CausedEvent,
  type RunHandle,
  type RunReport,
  type RunRuleRef,
  type RunnerDeps,
} from "./actions.js";
import type { DeliveryMeta, EventBus } from "./bus.js";
import { chatMessageKey, evaluateCondition, evaluateConditions, type ConditionState } from "./conditions.js";
import { ENGINE_EVENTS, eventVariables, payloadOf, personOf, streamStartOf, type EventPerson } from "./events.js";
import { commandTrigger, MAX_COOLDOWN_SECONDS, type ActionNode, type Condition, type Rule, type Trigger } from "./rules.js";
import type { ChatterRecord, StreamChatters } from "./seen-chatters.js";
import { MAX_COMMAND_LIST_LENGTH } from "./template.js";

/** How long chat activity is remembered, and how many messages at most. */
const CHAT_MEMORY_MS = 24 * 60 * 60 * 1000;
const MAX_CHAT_TIMES = 20_000;
const MAX_COOLDOWN_KEYS = 10_000;
/** Viewers remembered as having chatted this stream, for "First message this stream". */
const MAX_CHATTERS = 50_000;
/** First messages remembered, newest kept. */
const MAX_FIRST_MESSAGES = 1_000;
/** Action failures this recent make the engine's health "degraded". */
const FAILURE_WINDOW_MS = 5 * 60 * 1000;
/** Most starts of one rule that wait their turn ("Wait its turn"). More are skipped. */
export const MAX_WAITING_RUNS = 20;
/**
 * The same while the streamer holds what plays on stream: the run in front may be waiting for that,
 * and nothing held is lost. As many as a held lane keeps (the scheduler's HOLD_LIMIT).
 */
export const MAX_HELD_RUNS = 500;
/** Most chat commands kept back while the panic button is on (decision record 69). Later ones are dropped, and counted. */
export const MAX_HELD_COMMANDS = 100;
/** A rule that ShowSteward's own doings start this often is setting itself off, and is off for a while. */
export const RUNAWAY = { starts: 20, windowMs: 10_000, offMs: 60_000 } as const;
/** How long an action's event ("OBS scene changed") may take to come back and still count as its doing. */
const CAUSE_WINDOW_MS = 15_000;
const MAX_CAUSES = 100;
/** Most rules one "Run another rule" chain may hold. */
export const MAX_RULE_CHAIN = 8;
/** Why an alert did not play for an event that is only listed. */
/** Events whose alerts wait while a rule has replaced them: past this the oldest are forgotten. */
const MAX_REPLACED_LATER = 500;
const LISTED_ONLY_REASON = "This one is only listed, so its alert did not play.";
/** The action that runs another rule (S-17 "Run another rule"). */
export const RUN_RULE_ACTION = "rule.run";

interface ActivityBase {
  /** Milliseconds since the Unix epoch. */
  at: number;
  rule: RunRuleRef;
  eventId: string;
  eventType: string;
  test: boolean;
  /** The streamer pressed Replay: a test run that looks like the real thing (decision record 46). */
  replay?: true;
  /** Set going by a rehearsal (D-47): the event or press that started it was marked `rehearsal`. */
  rehearsal?: true;
}

export type EngineActivity =
  // The event itself rides on "fired": a test run's sample event never reaches the bus (Activity lists it, D-21).
  | (ActivityBase & { type: "fired"; runId: string; event: StreamEvent })
  | (ActivityBase & { type: "skipped"; reason: string })
  | (ActivityBase & { type: "dropped"; runId: string; reason: string })
  /** The rule kept setting itself off, so it is off until then. */
  | (ActivityBase & { type: "switched-off"; reason: string; until: number })
  | (ActivityBase & { type: "finished"; runId: string; report: RunReport });

/** What `handle` and `runRule` report for one rule. */
export type RuleOutcome = { ruleId: string; fired: true; runId: string } | { ruleId: string; fired: false; reason: string };

export interface RuleSource {
  /** Rules in order. The rule store fits. */
  list(): readonly Rule[];
}

/** How often each rule ran (S-13 "Used 1,204 times", S-17 "Ran 4 times"). The rule-stats module fits. */
export interface RuleStatsPort {
  /** Real (not test) runs so far. */
  runs(ruleId: string): number;
  /** Called when a real run starts, with who started it. */
  started(ruleId: string, at: number, by: string | null): void;
  /** Called when a real run ends. */
  finished(ruleId: string, report: RunReport): void;
}

/**
 * Whether a viewer follows the channel, for a command only followers may use. Resolves undefined
 * when it cannot tell (not signed in, Twitch unreachable). Twitch's Get Channel Followers fits.
 */
export type FollowerCheck = (userId: string) => Promise<boolean | undefined>;

export interface EngineDeps {
  bus: EventBus;
  rules: RuleSource;
  actions: ActionRegistry;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** From 0 (inclusive) to 1 (exclusive), for random steps. Tests pass a seeded one. */
  random?: () => number;
  newId?: () => string;
  stats?: RuleStatsPort;
  followerCheck?: FollowerCheck;
  /**
   * Text variables that come from outside the event, read at the start of each run: {game} and
   * {uptime}. A name it does not return is left as written.
   */
  variables?: () => Record<string, string>;
  /** OBS's current program scene, for "The OBS scene" check. Null when OBS is not connected. */
  obsScene?: () => string | null;
  /**
   * Who ShowSteward has ever seen in the streamer's chat, for "First time in your chat". Every real
   * chat message is noted in it. The seen-chatters module fits.
   */
  chatterRecord?: ChatterRecord;
  /**
   * Decision 66: what plays instead of the event's alerts, though no rule of the streamer's does ("#drumroll" for
   * a sound's channel point reward); null when the alerts play as usual.
   */
  playsInstead?: (event: StreamEvent) => string | null;
  /** Which rules wait with an event that came in with `quiet: "later"`. Default: those of kind "alert". */
  showsAlert?: (rule: Rule) => boolean;
  /** The streamer is holding something that plays on stream, so runs may wait for as long as that takes. */
  holding?: () => boolean;
  /** D-21 test mode: while it returns true, every rule runs as a test run. Chat activity is still counted. */
  testMode?: () => boolean;
  /**
   * Rehearsal (D-47). What is pretend is decided by what set a run going: an event marked `rehearsal` on
   * the bus (DeliveryMeta), a press made while `active()`, or a rule run by one of those. Such a run keeps
   * no count, notes nobody as having chatted, has cooldowns of its own, and `listInstead` lists each action
   * that would only reach Twitch or Discord, also after the rehearsal has ended. A real run's such actions
   * are listed only while `active()`. `endRehearsal` stops what is pretend.
   */
  /**
   * Viewer points (decision record 60), for a command's "Costs points": what a viewer has (null when points are
   * off: free), and the command's can't-afford line, said when the price is the only thing that stopped it.
   */
  points?: {
    balance(userId: string, currency: string): number | null;
    short(condition: Extract<Condition, { kind: "points" }>, event: StreamEvent): void;
  };
  /** The streamer's own roles (decision record 63), for a role check's "Or anyone with". */
  ownRoles?: { of(userId: string): readonly string[]; name(id: string): string | null };
  /**
   * Why a rule that is switched on can't run now, or null: a command whose group is switched off (S-12
   * "Commands in groups"). Such a rule counts as off everywhere (chat, hotkeys, deck buttons, {commands}),
   * and its own switch is left as it is, so switching the group on again brings it back.
   */
  heldOff?: (rule: Rule) => string | null;
  /**
   * Whether a chat command's word does anything now, whoever has it. While commands are held (holdCommands) only these
   * wait; "!lol" that nothing answers to goes on as ever. Default: every one does.
   */
  isCommand?: (word: string) => boolean;
  /** A chat command joined the ones held, for whoever shows how many wait. */
  commandHeld?: () => void;
  /** Steps the panic button keeps from being done while it is on (RunnerDeps.holdBack). */
  holdBack?: RunnerDeps["holdBack"];
  rehearsal?: {
    active(): boolean;
    listInstead: (definition: ActionDefinition, params: unknown, render: (template: string) => string) => string | null;
  };
}

export interface EngineSnapshot {
  running: boolean;
  live: boolean | null;
  /** Chat messages in the last ten minutes that count as activity. */
  recentChatMessages: number;
  activeRuns: number;
}

export interface RunRuleOptions {
  test?: boolean;
  /**
   * Show again what played before (decision record 46): nothing is sent outside, as in a test, but
   * on stream it looks like the real thing, with no Test tag.
   */
  replay?: boolean;
  /** Check the rule's conditions (and start its cooldowns). Default false: a "play" button or test run. */
  checkConditions?: boolean;
  /** Pretend the stream is live or offline for the checks (S-17 "Stream is: Live (pretend)"). */
  live?: boolean;
  /** The "Run another rule" chain that led here. */
  chain?: readonly string[];
  /** Run now, whatever `whileRunning` says (the streamer pressed a button). */
  now?: boolean;
  /** Set going by a rehearsal (EngineDeps.rehearsal). */
  rehearsal?: boolean;
  /** A test of a rule that may be switched off: it runs once, and stays switched off. Only with `test`. */
  evenOff?: boolean;
}

export interface Engine {
  /** Subscribes to the bus. */
  start(): void;
  /** Unsubscribes and cancels running action trees. */
  stop(): void;
  /**
   * Resolves once every action tree started so far has settled, including the clean-up of cancelled
   * ones (an OBS source put back). Await it, with a time limit, after stop() and before closing what
   * those actions use. Never rejects.
   */
  settled(): Promise<void>;
  /** Processes one event (the bus calls this). Returns an outcome for each rule whose trigger matched. */
  handle(event: StreamEvent, meta?: DeliveryMeta): RuleOutcome[];
  /** The turn of an event that came in with `quiet: "later"`: the rules that show an alert, which did not run then. */
  handleAlerts(event: StreamEvent, options?: { test?: boolean; quiet?: "alerts" }): RuleOutcome[];
  /**
   * Runs one rule against an event, whatever its trigger: "play" buttons and test runs with sample
   * data (task 5.5). Conditions are skipped unless asked for.
   */
  runRule(ruleId: string, event: StreamEvent, options?: RunRuleOptions): RuleOutcome;
  /**
   * Each of the rule's checks against the event, in order, up to the first that fails (S-17 test
   * view). Nothing is started; cooldowns are read, not used.
   */
  explain(ruleId: string, event: StreamEvent, options?: { live?: boolean }): { index: number; pass: boolean; reason: string | null }[];
  /** Why a rule can't run at all now ("Turned off.", or its command group is off), or null; a test says this before its checks. */
  offReason(ruleId: string): string | null;
  /**
   * Runs an action tree that is not a rule's (a part of the running order), as a rule's actions run:
   * with the same variables, stopped by the panic button, and known to the rules it sets off. `owner`
   * is what it runs as; its id is in the chain of every rule it starts.
   */
  runTree(
    tree: ActionNode,
    options: {
      owner: RunRuleRef;
      event: StreamEvent;
      test?: boolean;
      /** See RunRuleOptions.replay: `test` is true as well then. */
      replay?: boolean;
      variables?: Readonly<Record<string, string>>;
      followRules?: boolean;
      /** Default: whether a rehearsal runs as it starts (the running order a rehearsal started). */
      rehearsal?: boolean;
    },
  ): RunHandle;
  /** Resolves with a run's report when it ends, or null when it never started (skipped while waiting, unknown id). */
  whenDone(runId: string): Promise<RunReport | null>;
  /** Publishes manual.fired for a rule, as a dashboard or deck button does. `app`: which deck, for Activity. */
  fire(ruleId: string, options?: { test?: boolean; from?: "dashboard" | "deck" | "hotkey" | "assistant" | "rule"; app?: string }): Result<StreamEvent>;
  /** Live state from outside, e.g. the Twitch module's check at start. stream.started and stream.ended also set it. */
  setLive(live: boolean | null): void;
  subscribe(listener: (activity: EngineActivity) => void): () => void;
  /**
   * The panic button is on (decision record 69): chat commands wait, whoever typed them and whatever answers them
   * (rules, counters, quotes, wheels, games). Nothing is checked, counted or paid until they run. Tests don't wait.
   */
  holdCommands(): void;
  /** The panic button's Undo: the commands held run now, in the order they came, or are dropped. Says how many. */
  letCommandsGo(options: { drop: boolean }): { held: number; pastLimit: number };
  /** Chat commands waiting for letCommandsGo, those past the limit left out; 0 when none are held. */
  commandsHeld(): number;
  /**
   * The streamer's Clear (decision record 70): stops the runs named and drops every start waiting its turn, the held chat
   * commands with them, but for what a viewer paid real money for. `everything` false: only starts of those runs' rules.
   */
  clearWaiting(runs: readonly { runId: string; ruleId: string }[], options: { everything: boolean }): { cleared: number; kept: number };
  /** Rule starts waiting their turn that Clear would drop. */
  startsWaiting(): number;
  /** Cancels every running action tree and every start waiting its turn (the panic button's first step). Returns how many ran. */
  cancelAll(): number;
  /**
   * A rehearsal is ending (D-47): cancels every run a rehearsal set going, and drops its starts still
   * waiting their turn (their plays leave the queues with them). Real runs carry on. Forgets the pretend
   * audience as chatters, and the rehearsal's cooldowns. Returns how many runs were stopped.
   */
  endRehearsal(): number;
  snapshot(): EngineSnapshot;
  health(): HealthStatus;
  /**
   * D-05 "first message": this chat message was the first time ShowSteward saw the viewer in your chat, ever (the
   * judge of "First time in your chat"), or a rehearsal's pretend viewer speaking for the first time in it.
   */
  firstTimeChat(messageId: string): boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Does one trigger match the event? Trigger options narrow it. */
export function oneTriggerMatches(trigger: Trigger, ruleId: string, event: StreamEvent): boolean {
  if (trigger.event !== event.type) return false;
  const p = payloadOf(event);
  if (trigger.command) {
    const command = typeof p.command === "string" ? p.command.toLowerCase() : "";
    return command === trigger.command.name || trigger.command.aliases.includes(command);
  }
  if (trigger.reward) return trigger.reward.id === null || (isObj(p.reward) && p.reward.id === trigger.reward.id);
  if (trigger.timer) return p.timerId === ruleId;
  // A stream found already running is not the stream going live.
  if (event.type === ENGINE_EVENTS.streamStarted) return !streamStartOf(event).late;
  // Decision record 38. A rule is not started again by the title or category its own action set.
  if (event.type === "twitch.channel.updated") {
    if (p.changedByRule === ruleId) return false;
    if (trigger.watch === "title") return p.titleChanged === true;
    if (trigger.watch === "category") return p.categoryChanged === true;
    return true;
  }
  // A payment from a donor, or what a supporter did, through one service only (decision records 51 and 65).
  if (trigger.from && p.provider !== trigger.from) return false;
  // "Someone pays again for a membership" (decision record 65): only renewals, or only new members.
  if (trigger.paid) return trigger.paid === "again" ? p.first === false : p.first !== false;
  if (trigger.from) return true;
  if (trigger.goal) return typeof p.goalType === "string" && goalMatches(trigger.goal, p.goalType as TwitchGoalType);
  if (trigger.upgrade) return p.kind === trigger.upgrade;
  // Twitch's own rewards and Power-ups: one of them, when the trigger names it (gap fixes 2026-12-22).
  if (trigger.builtin) return isObj(p.reward) && p.reward.type === trigger.builtin;
  if (trigger.powerUp) return p.kind === trigger.powerUp;
  // The running order's events (decision record 55): one show, and with a part start one part of it.
  if (trigger.show) {
    if (!isObj(p.show) || p.show.id !== trigger.show) return false;
    return !trigger.part || (isObj(p.part) && p.part.id === trigger.part);
  }
  // Each time a rule asks for has its own event, so a rule is started by its own (decision record 48).
  if (trigger.before !== undefined) return p.before === trigger.before;
  return true;
}

/** Does any of the rule's triggers match the event? ("any of them starts the rule", S-17) */
export function triggerMatches(rule: Pick<Rule, "id" | "triggers">, event: StreamEvent): boolean {
  return rule.triggers.some((t) => oneTriggerMatches(t, rule.id, event));
}

/** Events ShowSteward's own rules can make happen. Viewers' own events never count as a rule running away. */
const CAN_BE_OUR_DOING: ReadonlySet<string> = new Set(["twitch.channel.updated", "twitch.ad_break.started", "twitch.raid.outgoing", CATCH_UP_EVENT]);
const canBeOurDoing = (event: StreamEvent): boolean => event.type.startsWith("obs.") || CAN_BE_OUR_DOING.has(event.type);

/** "!party now" -> { command: "party", args: ["now"], argsText: "now" }. Only the first word counts (V1). */
export function parseChatCommand(text: string, prefix: string): { command: string; args: string[]; argsText: string } | null {
  const trimmed = text.trim();
  if (!prefix || !trimmed.startsWith(prefix)) return null;
  const body = trimmed.slice(prefix.length);
  const match = /^([A-Za-z0-9_]{1,50})(?:\s+([\s\S]*))?$/.exec(body);
  if (!match?.[1]) return null;
  const argsText = (match[2] ?? "").trim().slice(0, 500);
  return { command: match[1].toLowerCase(), args: argsText ? argsText.split(/\s+/).slice(0, 50) : [], argsText };
}

/** True when a condition list has to know whether the viewer follows. A subscriber passes "Followers" as a subscriber, so nobody waits for Twitch. */
function asksFollower(conditions: readonly Condition[], person: EventPerson): boolean {
  const already = (role: string, minTier: number | null = null): boolean =>
    role === "everyone" ||
    ((person.roles?.includes(role as never) ?? false) && (role !== "subscriber" || minTier === null || (person.subTier ?? 0) >= minTier));
  return conditions.some((c) => {
    if (c.kind === "role") return c.anyOf.includes("follower") && !c.anyOf.some((role) => already(role, c.minTier));
    if (c.kind === "cooldown") return c.bypass.includes("follower") && !c.bypass.some((role) => already(role));
    if (c.kind === "all" || c.kind === "any") return asksFollower(c.conditions, person);
    if (c.kind === "not") return asksFollower([c.condition], person);
    return false;
  });
}

interface Pending {
  /** As it was when the start was asked for. Read again by id before the start (it may have changed since). */
  rule: Rule;
  event: StreamEvent;
  test: boolean;
  replay: boolean;
  /** Set going by a rehearsal (EngineDeps.rehearsal). */
  rehearsal: boolean;
  /** See RunRuleOptions.evenOff: its turn comes though the rule is off. */
  evenOff: boolean;
  runId: string;
  chain: readonly string[];
}

interface Waiter {
  resolve: (report: RunReport | null) => void;
}

export function createEngine(deps: EngineDeps): Engine {
  const log = deps.logger.child("engine");
  const schedule = deps.schedule ?? systemSchedule;
  const newId = deps.newId ?? randomUUID;
  const random = deps.random ?? Math.random;
  /** Chat messages starting with this become chat.command events. */
  const prefix = "!";
  const now = (): number => deps.clock.now().getTime();
  /** For cooldowns, chat activity and everything else that measures a wait. */
  const steady = steadyNow(deps.clock);

  const startedAt = steady();
  let unsubscribe: (() => void) | null = null;
  let live: boolean | null = null;
  const chatTimes: number[] = [];
  const chatters: StreamChatters = deps.chatterRecord?.stream ?? new Set<string>();
  const firstMessages = new Set<string>();
  /** The pretend audience of the rehearsal running now (D-47), by id. */
  const rehearsed = new Set<string>();
  const pretendRecord = { seen: (userId: string) => rehearsed.has(userId), neverFirstTime: () => null };
  const rehearsing = (): boolean => deps.rehearsal?.active() === true;
  const listInstead: RunnerDeps["listInstead"] = (definition, params, render, pretend) =>
    pretend || rehearsing() ? (deps.rehearsal?.listInstead(definition, params, render) ?? null) : null;
  /** Chat messages that were the first time ShowSteward saw the viewer in the channel, ever. */
  const firstTimeMessages = new Set<string>();
  /** The first message each pretend viewer of the rehearsal running now said (D-47), for D-05's mark. */
  const pretendFirstMessages = new Set<string>();
  const cooldowns = new Map<string, number>();
  const lastRun = new Map<string, number>();
  /** The same for runs a rehearsal set going: they never hold back a real run, and go when it ends. */
  const pretendCooldowns = new Map<string, number>();
  const pretendLastRun = new Map<string, number>();
  const showsAlert = (rule: Rule): boolean => rule.kind === "alert" || deps.showsAlert?.(rule) === true;
  /** The rule that plays instead of an event's alerts, whose turn is still to come. */
  const replacedLater = new Map<string, Rule>();
  /** `tree`: a part of the running order (runTree), not a rule's. */
  const active = new Map<string, { handle: RunHandle; ruleId: string; rehearsal: boolean; tree?: true }>();
  /** Chat commands kept back while the panic button is on; null when they run as they come. */
  let heldCommands: { list: { run: () => void; rehearsal: boolean }[]; pastLimit: number } | null = null;
  /** Starts waiting their turn, per rule, oldest first. */
  const waiting = new Map<string, Pending[]>();
  /** Runs fired but not finished: who wants their report. */
  const waiters = new Map<string, Waiter[]>();
  const finishedReports = new Map<string, RunReport | null>();
  /** Runs whose actions have not all returned yet, cancelled ones included. */
  const unsettled = new Set<Promise<void>>();
  const listeners = new Set<(activity: EngineActivity) => void>();
  const failureTimes: { at: number; reason: string }[] = [];
  /** Events the rules' own actions are about to make happen, oldest first, with the rules that led to each. */
  const causes: { event: CausedEvent; chain: readonly string[]; until: number; used?: true }[] = [];
  /** When each rule was started by something that may be ShowSteward's own doing, and the ones off for it. */
  const ownStarts = new Map<string, number[]>();
  const offUntil = new Map<string, number>();

  function emit(activity: EngineActivity): void {
    for (const listener of [...listeners]) {
      try {
        listener(activity);
      } catch (err) {
        log.warn("an activity subscriber failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  const ref = (rule: Rule): RunRuleRef => ({ id: rule.id, name: rule.name, kind: rule.kind });
  const base = (rule: Rule, event: StreamEvent, test: boolean, replay = false, rehearsal = false): ActivityBase => ({
    at: now(),
    rule: ref(rule),
    eventId: event.id,
    eventType: event.type,
    test,
    ...(replay ? { replay: true } : {}),
    ...(rehearsal ? { rehearsal: true } : {}),
  });

  /**
   * Notes what an action is about to make happen. The answer starts its window again, for an action
   * that waited for its turn on stream (lesson 13): a wheel's spin behind an alert lands long after
   * it was asked for. A note already used by its event stays used.
   */
  function noteCause(event: CausedEvent, chain: readonly string[]): () => void {
    const cause: (typeof causes)[number] = { event, chain, until: steady() + CAUSE_WINDOW_MS };
    const keep = (): void => {
      causes.push(cause);
      if (causes.length > MAX_CAUSES) causes.shift();
    };
    keep();
    return () => {
      if (cause.used) return;
      cause.until = steady() + CAUSE_WINDOW_MS;
      if (!causes.includes(cause)) keep();
    };
  }

  /** The rules whose actions made this event happen, outermost first. Empty for anything else. Uses the note up: ask once per event. */
  function chainOf(event: StreamEvent, test: boolean): readonly string[] {
    if (test || causes.length === 0) return [];
    const t = steady();
    // Not in time order: a note's window can start again.
    for (let i = causes.length - 1; i >= 0; i--) if ((causes[i]?.until ?? 0) < t) causes.splice(i, 1);
    const at = causes.findIndex((c) => c.event.type === event.type && c.event.matches(payloadOf(event)));
    const found = at === -1 ? undefined : causes.splice(at, 1)[0];
    if (found) found.used = true;
    return found?.chain ?? [];
  }

  /**
   * Why a rule that keeps setting itself off may not start now, or null. Counts this start. A press
   * of the streamer's own and viewers' events are never counted: a burst of those is only busy.
   */
  function runaway(rule: Rule, event: StreamEvent, test: boolean, options: RunRuleOptions): string | null {
    if (options.now || test) return null;
    const t = steady();
    const words = `ran ${RUNAWAY.starts} times in ${RUNAWAY.windowMs / 1000} seconds, so it is off for a minute. Check that it doesn't set itself off.`;
    const until = offUntil.get(rule.id);
    if (until !== undefined) {
      if (t < until) return `It ${words}`;
      offUntil.delete(rule.id);
    }
    if (!canBeOurDoing(event)) return null;
    const starts = (ownStarts.get(rule.id) ?? []).filter((at) => at > t - RUNAWAY.windowMs);
    if (starts.length < RUNAWAY.starts) {
      ownStarts.set(rule.id, [...starts, t]);
      return null;
    }
    ownStarts.delete(rule.id);
    offUntil.set(rule.id, t + RUNAWAY.offMs);
    log.warn("a rule kept setting itself off, so it is off for a minute", { rule: rule.id, event: event.type });
    dropWaiting(rule.id, "It kept setting itself off, so what was waiting was dropped.");
    emit({ ...base(rule, event, test), type: "switched-off", reason: words, until: now() + RUNAWAY.offMs });
    return `It ${words}`;
  }

  function pruneChat(t: number): void {
    let drop = 0;
    while (drop < chatTimes.length && (chatTimes[drop] ?? 0) < t - CHAT_MEMORY_MS) drop++;
    if (chatTimes.length - drop > MAX_CHAT_TIMES) drop = chatTimes.length - MAX_CHAT_TIMES;
    if (drop > 0) chatTimes.splice(0, drop);
  }

  function startCooldown(map: Map<string, number>, key: string, t: number): void {
    map.delete(key); // re-insert so the map stays oldest-first
    map.set(key, t);
    if (map.size > MAX_COOLDOWN_KEYS) {
      for (const [k, at] of map) {
        if (map.size <= MAX_COOLDOWN_KEYS && at > t - MAX_COOLDOWN_SECONDS * 1000) break;
        map.delete(k);
      }
    }
  }

  /** Engine state from events. Test events never change it. */
  function track(event: StreamEvent, test: boolean, rehearsal: boolean): void {
    if (test) return;
    const p = payloadOf(event);
    if (event.type === ENGINE_EVENTS.chatMessage && p.fromShowSteward !== true) {
      const t = steady();
      chatTimes.push(t);
      pruneChat(t);
      trackChatter(event, rehearsal);
    } else if (event.type === ENGINE_EVENTS.streamStarted) {
      live = true;
      // A new stream, not the last one back after a drop: everyone is a first-time chatter again.
      if (streamStartOf(event).newStream) {
        chatters.clear();
        firstMessages.clear();
      }
    } else if (event.type === ENGINE_EVENTS.streamEnded) {
      live = false;
    }
  }

  /** Keeps a bounded set of message keys, newest kept. */
  function remember(keys: Set<string>, key: string): void {
    keys.add(key);
    if (keys.size > MAX_FIRST_MESSAGES) {
      const oldest = keys.values().next().value;
      if (oldest !== undefined) keys.delete(oldest);
    }
  }

  function trackChatter(event: StreamEvent, rehearsal: boolean): void {
    const person = personOf(event);
    if (!person) return;
    // Judged by the message, not the switch: a real viewer chatting during a rehearsal is noted as ever.
    if (rehearsal) {
      // Pretend people are kept apart, in memory only, until the rehearsal ends: nobody is noted as having chatted in the channel.
      if (rehearsed.has(person.id)) return;
      if (rehearsed.size >= MAX_CHATTERS) rehearsed.clear();
      rehearsed.add(person.id);
      remember(firstMessages, chatMessageKey(event));
      remember(pretendFirstMessages, chatMessageKey(event));
      return;
    }
    try {
      if (deps.chatterRecord?.see(person) === true) remember(firstTimeMessages, chatMessageKey(event));
    } catch (err) {
      log.warn("could not note who chatted", { error: err instanceof Error ? err.message : String(err) });
    }
    if (chatters.has(person.id)) return;
    if (chatters.size >= MAX_CHATTERS) chatters.clear();
    chatters.add(person.id);
    remember(firstMessages, chatMessageKey(event));
  }

  function obsScene(): string | null {
    try {
      return deps.obsScene?.() ?? null;
    } catch {
      return null;
    }
  }

  /** Why a rule can't run now ("Turned off.", or its group is off), or null when it can. */
  function offReason(rule: Rule, evenOff = false): string | null {
    if (!rule.enabled && !evenOff) return "Turned off.";
    try {
      return deps.heldOff?.(rule) ?? null;
    } catch {
      return null;
    }
  }

  /** Does an enabled command rule for this command have to know whether this viewer follows? */
  function commandNeedsFollower(command: string, person: EventPerson): boolean {
    return deps.rules.list().some((r) => {
      const trigger = commandTrigger(r);
      return (
        offReason(r) === null && trigger !== undefined && (trigger.name === command || trigger.aliases.includes(command)) && asksFollower(r.conditions, person)
      );
    });
  }

  /**
   * chat.message "!party" -> chat.command, through the bus so history and other subscribers see it.
   * When a command only followers may use, Twitch is asked first whether the viewer follows.
   */
  function deriveCommand(event: StreamEvent, test: boolean, rehearsal: boolean): void {
    if (event.type !== ENGINE_EVENTS.chatMessage) return;
    const p = payloadOf(event);
    if (p.fromShowSteward === true || typeof p.text !== "string") return;
    const parsed = parseChatCommand(p.text, prefix);
    if (!parsed) return;
    if (heldCommands && !test && isCommand(parsed.command)) {
      if (heldCommands.list.length < MAX_HELD_COMMANDS) heldCommands.list.push({ run: () => runCommand(event, parsed, test, rehearsal), rehearsal });
      else if (heldCommands.pastLimit++ === 0)
        log.warn("too many commands are held by the panic button, so the rest are dropped", { limit: MAX_HELD_COMMANDS });
      deps.commandHeld?.();
      return;
    }
    runCommand(event, parsed, test, rehearsal);
  }

  function isCommand(word: string): boolean {
    try {
      return deps.isCommand?.(word) ?? true;
    } catch {
      return true;
    }
  }

  function runCommand(event: StreamEvent, parsed: NonNullable<ReturnType<typeof parseChatCommand>>, test: boolean, rehearsal: boolean): void {
    const p = payloadOf(event);
    const publish = (user: unknown): void => {
      const result = deps.bus.publish(
        { type: ENGINE_EVENTS.chatCommand, source: event.source, payload: { messageId: p.messageId, user, ...parsed } },
        { test, ...(rehearsal ? { rehearsal } : {}) },
      );
      if (!result.ok) log.warn("could not turn a chat message into a command", { reason: result.error });
    };
    const person = personOf(event);
    const user = p.user;
    const knownRole = person?.roles?.some((r) => r === "broadcaster" || r === "moderator") ?? false;
    if (
      !deps.followerCheck ||
      test ||
      !person ||
      !isObj(user) ||
      typeof user.isFollower === "boolean" ||
      knownRole ||
      !commandNeedsFollower(parsed.command, person)
    ) {
      publish(user);
      return;
    }
    deps.followerCheck(person.id).then(
      (follows) => publish(follows === undefined ? user : { ...user, isFollower: follows }),
      () => publish(user),
    );
  }

  /**
   * {commands}: the enabled command rules, as viewers type them, without the rule that is asking.
   * As many as fit in the chat messages a reply may take, then "and 12 more".
   */
  function commandList(except: string): string {
    const names = deps.rules
      .list()
      .filter((r) => offReason(r) === null && r.id !== except && commandTrigger(r) !== undefined)
      .map((r) => `${prefix}${commandTrigger(r)?.name ?? ""}`);
    const all = names.join(" ");
    if (all.length <= MAX_COMMAND_LIST_LENGTH) return all;
    let shown = names.length;
    let text: string;
    do {
      shown--;
      text = `${names.slice(0, shown).join(" ")} and ${names.length - shown} more`;
    } while (text.length > MAX_COMMAND_LIST_LENGTH);
    return text;
  }

  function outside(): Record<string, string> {
    if (!deps.variables) return {};
    try {
      return deps.variables();
    } catch (err) {
      log.warn("could not read the outside variables", { error: err instanceof Error ? err.message : String(err) });
      return {};
    }
  }

  function settle(runId: string, report: RunReport | null): void {
    const list = waiters.get(runId);
    waiters.delete(runId);
    finishedReports.set(runId, report);
    if (finishedReports.size > 100) finishedReports.delete(finishedReports.keys().next().value as string);
    if (!list) return;
    for (const w of list) w.resolve(report);
  }

  const runnerDeps: RunnerDeps = {
    registry: deps.actions,
    clock: deps.clock,
    schedule,
    logger: deps.logger,
    random,
    onCause: noteCause,
    listInstead,
    ...(deps.holdBack ? { holdBack: deps.holdBack } : {}),
  };

  /** Starts a run. False when it could not start. */
  function startPending(pending: Pending): boolean {
    const { rule, event, test, replay, rehearsal, runId, chain } = pending;
    const runRef = ref(rule);
    const t = now();
    let count: number | null = null;
    // A rehearsal keeps no counts (D-47); the rule runs all the same.
    const counted = !test && !rehearsal;
    if (counted && deps.stats) {
      deps.stats.started(rule.id, t, personOf(event)?.displayName ?? null);
      count = deps.stats.runs(rule.id);
    }
    const variables: Record<string, string> = { ...outside(), ...eventVariables(event), commands: commandList(rule.id) };
    // {count}: how many times this command has been used, this use included (S-13). An event's own count wins.
    if (rule.kind === "command" && variables.count === undefined) variables.count = String(count ?? (deps.stats ? deps.stats.runs(rule.id) + 1 : 1));
    // {input}: the words after a command (S-13).
    if (event.type === ENGINE_EVENTS.chatCommand && variables.input === undefined && variables.args !== undefined) variables.input = variables.args;
    let handle: RunHandle;
    try {
      handle = startRun(runnerDeps, { runId, tree: rule.actions, event, rule: runRef, test, replay, ...(rehearsal ? { rehearsal } : {}), variables, chain });
    } catch (err) {
      log.error("a run did not start", { rule: rule.id, error: err instanceof Error ? err.message : String(err) });
      emit({ ...base(rule, event, test, replay, rehearsal), type: "dropped", runId, reason: "ShowSteward could not start this rule's actions." });
      settle(runId, null);
      return false;
    }
    active.set(runId, { handle, ruleId: rule.id, rehearsal });
    unsettled.add(handle.settled);
    void handle.settled.then(() => unsettled.delete(handle.settled));
    void handle.done.then((report) => {
      active.delete(runId);
      for (const failure of report.failures) failureTimes.push({ at: steady(), reason: failure.reason });
      while (failureTimes.length > 50) failureTimes.shift();
      if (counted) deps.stats?.finished(rule.id, report);
      emit({ ...base(rule, event, test, replay, rehearsal), type: "finished", runId, report });
      settle(runId, report);
      next(rule.id);
    });
    return true;
  }

  /** Drops the starts of a rule that wait their turn (those `which` picks; default all), saying why. */
  function dropWaiting(ruleId: string, reason: string, which: (p: Pending) => boolean = () => true): void {
    const queue = waiting.get(ruleId);
    if (!queue) return;
    const dropped = queue.filter(which);
    const kept = queue.filter((p) => !which(p));
    if (kept.length > 0) waiting.set(ruleId, kept);
    else waiting.delete(ruleId);
    for (const p of dropped) {
      emit({ ...base(p.rule, p.event, p.test, p.replay, p.rehearsal), type: "dropped", runId: p.runId, reason });
      settle(p.runId, null);
    }
  }

  /** Clear leaves it: a viewer paid real money for it (decision record 70). A test or a replay paid nothing. */
  const keptByClear = (p: Pending): boolean => !p.test && paidWithRealMoney(p.event);

  /** Starts the next start of a rule waiting its turn, if the rule is free: as the rule is now, not as it was. */
  function next(ruleId: string): void {
    for (;;) {
      const queue = waiting.get(ruleId);
      if (!queue || queue.length === 0) return;
      if ([...active.values()].some((a) => a.ruleId === ruleId)) return;
      const rule = deps.rules.list().find((r) => r.id === ruleId);
      const off = rule ? offReason(rule) : null;
      if (!rule || off !== null) {
        dropWaiting(
          ruleId,
          !rule ? "The rule was deleted before its turn came." : rule.enabled ? (off ?? "") : "The rule was turned off before its turn came.",
          // A test asked for while it is off still has its turn.
          (p) => !rule || offReason(rule, p.evenOff) !== null,
        );
        if (!rule || !waiting.has(ruleId)) return;
      }
      const left = waiting.get(ruleId) ?? [];
      const pending = left.shift() as Pending;
      if (left.length === 0) waiting.delete(ruleId);
      if (startPending({ ...pending, rule })) return;
    }
  }

  function isRunning(ruleId: string): boolean {
    return [...active.values()].some((a) => a.ruleId === ruleId) || (waiting.get(ruleId)?.length ?? 0) > 0;
  }

  function fireRule(rule: Rule, event: StreamEvent, test: boolean, cooldownKeys: readonly string[], options: RunRuleOptions): RuleOutcome {
    const replay = test && options.replay === true;
    const rehearsal = options.rehearsal === true;
    const skip = (reason: string): RuleOutcome => {
      emit({ ...base(rule, event, test, replay, rehearsal), type: "skipped", reason });
      return { ruleId: rule.id, fired: false, reason };
    };
    // Rules that set each other off would never stop.
    if (options.chain?.includes(rule.id)) return skip("Its own actions led to this, so it was not started again.");
    const busy = !options.now && isRunning(rule.id);
    if (busy && rule.whileRunning === "ignore") return skip("Still running, and this rule ignores a new start until it has finished.");
    if (busy && rule.whileRunning === "queue") {
      const most = deps.holding?.() === true ? MAX_HELD_RUNS : MAX_WAITING_RUNS;
      if ((waiting.get(rule.id)?.length ?? 0) >= most) return skip(`Still running, with ${most} more waiting their turn already, so this one was skipped.`);
    }
    const off = runaway(rule, event, test, options);
    if (off !== null) return skip(off);
    const t = steady();
    if (!test) {
      for (const key of cooldownKeys) startCooldown(rehearsal ? pretendCooldowns : cooldowns, key, t);
      (rehearsal ? pretendLastRun : lastRun).set(rule.id, t);
    }
    const runId = newId();
    waiters.set(runId, []);
    emit({ ...base(rule, event, test, replay, rehearsal), type: "fired", runId, event });
    const pending: Pending = { rule, event, test, replay, rehearsal, evenOff: test && options.evenOff === true, runId, chain: options.chain ?? [] };
    if (busy && rule.whileRunning === "queue") {
      const queue = waiting.get(rule.id) ?? [];
      queue.push(pending);
      waiting.set(rule.id, queue);
    } else {
      startPending(pending);
    }
    return { ruleId: rule.id, fired: true, runId };
  }

  function conditionState(rule: Rule, liveOverride: boolean | undefined, rehearsal = false, test = false): ConditionState {
    const points = deps.points;
    const at = new Date(now());
    return {
      live: liveOverride ?? live,
      chatTimes,
      cooldowns: rehearsal ? pretendCooldowns : cooldowns,
      lastRunAt: (rehearsal ? pretendLastRun : lastRun).get(rule.id) ?? null,
      startedAt,
      obsScene: obsScene(),
      // The pretend audience is new to the channel once in each rehearsal, and only at its first message.
      chatters: rehearsal ? rehearsed : chatters,
      firstMessages,
      firstTimeMessages: rehearsal ? firstMessages : firstTimeMessages,
      ...(rehearsal ? { chatterRecord: pretendRecord } : deps.chatterRecord ? { chatterRecord: deps.chatterRecord } : {}),
      minuteOfDay: at.getHours() * 60 + at.getMinutes(),
      // A test and the pretend audience pay nothing, so they never stop on a price.
      ...(points && !rehearsal && !test ? { pointsBalance: (userId: string, currency: string) => points.balance(userId, currency) } : {}),
      ...(deps.ownRoles ? { ownRoles: deps.ownRoles } : {}),
    };
  }

  function evaluateAndFire(rule: Rule, event: StreamEvent, asTest: boolean, asked: RunRuleOptions): RuleOutcome {
    // D-21 test mode: every run is a test run (plays on the overlay, sends nothing outside), and says so on stream.
    const testMode = deps.testMode?.() === true;
    const test = asTest || testMode;
    const options = testMode && asked.replay ? { ...asked, replay: false } : asked;
    const rehearsal = options.rehearsal === true;
    const off = offReason(rule, test && options.evenOff === true);
    if (off !== null) {
      emit({ ...base(rule, event, test, false, rehearsal), type: "skipped", reason: off });
      return { ruleId: rule.id, fired: false, reason: off };
    }
    let keys: readonly string[] = [];
    if (options.checkConditions === true) {
      const result = evaluateConditions(rule.conditions, {
        event,
        ruleId: rule.id,
        now: steady(),
        state: conditionState(rule, options.live, rehearsal, test),
        byRule: (options.chain?.length ?? 0) > 0,
      });
      if (!result.pass) {
        if (!test && !rehearsal) shortOfPoints(rule, event, options);
        emit({ ...base(rule, event, test, false, rehearsal), type: "skipped", reason: result.reason });
        return { ruleId: rule.id, fired: false, reason: result.reason };
      }
      keys = result.cooldownKeys;
    }
    return fireRule(rule, event, test, keys, options);
  }

  /** The price was the only thing that stopped it (a top-level "points" check, everything else passing): say so. */
  function shortOfPoints(rule: Rule, event: StreamEvent, options: RunRuleOptions): void {
    if (!deps.points) return;
    const price = rule.conditions.find((c): c is Extract<Condition, { kind: "points" }> => c.kind === "points");
    if (!price) return;
    const state = conditionState(rule, options.live);
    const input = { event, ruleId: rule.id, now: steady(), state, byRule: (options.chain?.length ?? 0) > 0 };
    if (evaluateCondition(price, input).pass) return;
    if (
      !evaluateConditions(
        rule.conditions.filter((c) => c !== price),
        input,
      ).pass
    )
      return;
    try {
      deps.points.short(price, event);
    } catch (err) {
      log.warn("the price line could not be said", { rule: rule.id, error: err instanceof Error ? err.message : String(err) });
    }
  }

  function safely(rule: Rule, run: () => RuleOutcome): RuleOutcome {
    try {
      return run();
    } catch (err) {
      log.error("rule evaluation failed", { rule: rule.id, error: err instanceof Error ? err.message : String(err) });
      return { ruleId: rule.id, fired: false, reason: "Something went wrong while checking this rule." };
    }
  }

  // ---- "Run another rule" (S-17) ----

  interface RunRuleParams {
    rule: string;
    /** Wait for the other rule to finish before the next action. Default true. */
    wait: boolean;
  }

  /** The runs each run waits for, through "Run another rule". */
  const awaiting = new Map<string, Set<string>>();

  /**
   * A new start of `target` would wait its turn behind a run that itself waits for `runId`, by however many rules:
   * two rules that run each other, started at the same moment, would wait for each other for good (REL-17).
   */
  function waitsForRun(target: Rule, runId: string): boolean {
    if (target.whileRunning !== "queue") return false;
    const seen = new Set<string>();
    const behindRule = (ruleId: string): boolean => [...active].some(([id, run]) => run.ruleId === ruleId && behind(id));
    const behind = (id: string): boolean => {
      if (id === runId) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return [...(awaiting.get(id) ?? [])].some((other) => {
        if (active.has(other)) return behind(other);
        // Still waiting for its own turn, behind whatever runs of its rule are going.
        const rule = [...waiting].find(([, starts]) => starts.some((p) => p.runId === other))?.[0];
        return rule !== undefined && behindRule(rule);
      });
    };
    return behindRule(target.id);
  }

  const runRuleAction: ActionDefinition<RunRuleParams> = {
    name: RUN_RULE_ACTION,
    label: "Run another rule",
    timeoutMs: 10 * 60 * 1000,
    parse(params) {
      const { rule, wait = true } = params;
      if (typeof rule !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(rule)) throw new Error("rule must name the rule to run");
      if (typeof wait !== "boolean") throw new Error("wait must be true or false");
      return { rule, wait };
    },
    problem: ({ rule }) => (deps.rules.list().some((r) => r.id === rule) ? null : "The rule it runs has been deleted. Choose another rule to run."),
    async run(params, ctx) {
      const chain = [...ctx.chain, ctx.rule.id];
      const target = deps.rules.list().find((r) => r.id === params.rule);
      if (!target) throw new Error("The rule it runs no longer exists.");
      if (chain.includes(target.id)) throw new Error(`"${target.name}" is already running in this chain, so running it again would loop.`);
      if (chain.length >= MAX_RULE_CHAIN) throw new Error(`Rules may run other rules at most ${MAX_RULE_CHAIN} deep.`);
      if (params.wait && waitsForRun(target, ctx.runId))
        throw new Error(`"${target.name}" is waiting for this rule to finish, so waiting for it as well would never end.`);
      const outcome = engine.runRule(target.id, ctx.event, {
        test: ctx.test,
        ...(ctx.replay ? { replay: true } : {}),
        ...(ctx.rehearsal ? { rehearsal: true } : {}),
        checkConditions: true,
        chain,
      });
      if (!outcome.fired) {
        ctx.note(`Did not run "${target.name}": ${outcome.reason}`);
        if (ctx.followRule) throw new Error(`"${target.name}": ${outcome.reason}`);
        return;
      }
      ctx.note(`Ran "${target.name}".`);
      const done = engine.whenDone(outcome.runId);
      const check = (report: RunReport | null): void => {
        if (!report) throw new Error(`"${target.name}": It was stopped before its turn came.`);
        const failure = report.failures[0];
        if (failure) throw new RuleFailedError(`"${target.name}": ${failure.reason}`, report);
      };
      if (!params.wait) return ctx.followRule?.(done.then(check));
      const stopped = new Promise<null>((resolve) => ctx.signal.addEventListener("abort", () => resolve(null), { once: true }));
      const over = Promise.race([done, stopped]);
      // The other rule's actions keep their own time limits, and may wait for their turn for as long as alerts are held.
      const awaited = awaiting.get(ctx.runId) ?? new Set<string>();
      awaiting.set(ctx.runId, awaited.add(outcome.runId));
      let report: RunReport | null;
      try {
        report = await (ctx.whileQueued ? ctx.whileQueued(over) : over);
      } finally {
        awaited.delete(outcome.runId);
        if (awaited.size === 0) awaiting.delete(ctx.runId);
      }
      if (ctx.followRule && !ctx.signal.aborted) check(report);
    },
  };
  if (!deps.actions.get(RUN_RULE_ACTION)) deps.actions.register(runRuleAction);

  const optionsFor = (event: StreamEvent, test: boolean, rehearsal: boolean, carried: readonly string[] = []): RunRuleOptions => {
    // What the event carries (the running order's own events, decision record 55), then what our actions noted.
    const noted = chainOf(event, test);
    const chain = carried.length > 0 ? [...carried, ...noted.filter((id) => !carried.includes(id))] : noted;
    return { checkConditions: true, ...(chain.length > 0 ? { chain } : {}), ...(rehearsal ? { rehearsal } : {}) };
  };
  const ownRulesFor = (event: StreamEvent): Rule[] => deps.rules.list().filter((rule) => rule.kind !== "alert" && triggerMatches(rule, event));

  /**
   * The streamer's own rules: before the alerts, so one that replaces them (S-17 "Also play the normal alert": off) can stop them.
   * `options` is worked out once per event (optionsFor uses up the "our own action caused this" note), and given to runAlerts too:
   * asking again would take the note a rule's action had just left for the next event (WHEEL4-1).
   */
  function runOwn(rules: readonly Rule[], event: StreamEvent, test: boolean, options: RunRuleOptions): { outcomes: RuleOutcome[]; replacedBy: Rule | null } {
    let replacedBy: Rule | null = null;
    const outcomes = rules.map((rule) => {
      const outcome = safely(rule, () => evaluateAndFire(rule, event, test, options));
      if (outcome.fired && !rule.alsoPlayAlert) replacedBy ??= rule;
      return outcome;
    });
    return { outcomes, replacedBy };
  }

  function runAlerts(event: StreamEvent, test: boolean, replacedBy: Rule | null, listedOnly: boolean, options: RunRuleOptions): RuleOutcome[] {
    const instead = replacedBy ? null : (deps.playsInstead?.(event) ?? null);
    return deps.rules
      .list()
      .filter((rule) => rule.kind === "alert" && triggerMatches(rule, event))
      .map((rule) => {
        if (!rule.enabled || (!listedOnly && !replacedBy && !instead)) return safely(rule, () => evaluateAndFire(rule, event, test, options));
        const reason = replacedBy
          ? `The rule "${replacedBy.name}" plays instead of this alert.`
          : instead && !listedOnly
            ? `${instead} plays instead of this alert.`
            : LISTED_ONLY_REASON;
        emit({ ...base(rule, event, test, false, options.rehearsal === true), type: "skipped", reason });
        return { ruleId: rule.id, fired: false, reason };
      });
  }

  const engine: Engine = {
    start() {
      if (unsubscribe) return;
      unsubscribe = deps.bus.subscribe((event, meta) => void engine.handle(event, meta));
      log.info("rule engine started", { rules: deps.rules.list().length });
    },

    stop() {
      unsubscribe?.();
      unsubscribe = null;
      heldCommands = null;
      const cancelled = engine.cancelAll();
      log.info("rule engine stopped", { cancelledRuns: cancelled });
    },

    settled() {
      return Promise.all([...unsettled]).then(() => undefined);
    },

    handle(event, meta = { test: false }) {
      const test = meta.test;
      // Whether it is pretend is the event's own mark (D-47), never whether a rehearsal runs as it arrives.
      const rehearsal = meta.rehearsal === true;
      track(event, test, rehearsal);
      deriveCommand(event, test, rehearsal);
      // ShowSteward's own chat messages never trigger rules, so a reply rule cannot answer itself.
      if (event.type === ENGINE_EVENTS.chatMessage && payloadOf(event).fromShowSteward === true) return [];
      // Listed and counted, and nothing more: a donation made while ShowSteward was closed.
      if (meta.quiet === "everything") return [];
      if (event.type === ENGINE_EVENTS.manualFired) {
        const ruleId = payloadOf(event).ruleId;
        if (typeof ruleId !== "string") return [];
        return [engine.runRule(ruleId, event, { test, now: true, ...(rehearsal ? { rehearsal } : {}) })];
      }
      const own = ownRulesFor(event);
      const options = optionsFor(event, test, rehearsal, meta.chain);
      if (meta.quiet === "later") {
        const { outcomes, replacedBy } = runOwn(
          own.filter((r) => !showsAlert(r)),
          event,
          test,
          options,
        );
        if (replacedBy) {
          if (replacedLater.size >= MAX_REPLACED_LATER) replacedLater.delete(replacedLater.keys().next().value as string);
          replacedLater.set(event.id, replacedBy);
        }
        return outcomes;
      }
      const { outcomes, replacedBy } = runOwn(own, event, test, options);
      return [...outcomes, ...runAlerts(event, test, replacedBy, meta.quiet === "alerts", options)];
    },

    handleAlerts(event, { test = false, quiet } = {}) {
      const options = optionsFor(event, test, false);
      const { outcomes, replacedBy } = runOwn(ownRulesFor(event).filter(showsAlert), event, test, options);
      const before = replacedLater.get(event.id) ?? null;
      replacedLater.delete(event.id);
      return [...outcomes, ...runAlerts(event, test, before ?? replacedBy, quiet === "alerts", options)];
    },

    runRule(ruleId, event, options = {}) {
      const rule = deps.rules.list().find((r) => r.id === ruleId);
      if (!rule) return { ruleId, fired: false, reason: "That rule no longer exists." };
      return safely(rule, () => evaluateAndFire(rule, event, options.test === true || options.replay === true, options));
    },

    offReason(ruleId) {
      const rule = deps.rules.list().find((r) => r.id === ruleId);
      return rule ? offReason(rule) : null;
    },

    explain(ruleId, event, options = {}) {
      const rule = deps.rules.list().find((r) => r.id === ruleId);
      if (!rule) return [];
      const input = { event, ruleId, now: steady(), state: conditionState(rule, options.live) };
      const out: { index: number; pass: boolean; reason: string | null }[] = [];
      for (const [index, condition] of rule.conditions.entries()) {
        const result = evaluateCondition(condition, input);
        out.push({ index, pass: result.pass, reason: result.pass ? null : result.reason });
        if (!result.pass) break;
      }
      return out;
    },

    runTree(tree, { owner, event, test = false, replay = false, variables = {}, followRules = false, rehearsal = rehearsing() }) {
      const runId = newId();
      const testMode = deps.testMode?.() === true;
      const handle = startRun(runnerDeps, {
        runId,
        tree,
        event,
        rule: owner,
        test: test || replay || testMode,
        ...(replay && !testMode ? { replay } : {}),
        ...(rehearsal ? { rehearsal } : {}),
        again: (step, asTheyWere, how) => ({
          fired: true,
          runId: engine.runTree(step, { owner, event, variables: asTheyWere, ...how, rehearsal: how.rehearsal === true }).runId,
        }),
        variables: { ...outside(), ...eventVariables(event), commands: commandList(owner.id), ...variables },
        followRules,
      });
      active.set(runId, { handle, ruleId: owner.id, rehearsal, tree: true });
      unsettled.add(handle.settled);
      void handle.settled.then(() => unsettled.delete(handle.settled));
      void handle.done.then(() => active.delete(runId));
      return handle;
    },

    whenDone(runId) {
      const list = waiters.get(runId);
      if (!list) return Promise.resolve(finishedReports.get(runId) ?? null);
      return new Promise((resolve) => list.push({ resolve }));
    },

    fire(ruleId, options = {}) {
      return deps.bus.publish(
        {
          type: ENGINE_EVENTS.manualFired,
          source: "manual",
          payload: { ruleId, from: options.from ?? "dashboard", ...(options.app ? { app: options.app } : {}) },
        },
        // The streamer's press while rehearsing is part of the rehearsal (D-47).
        { test: options.test === true, ...(options.test !== true && rehearsing() ? { rehearsal: true } : {}) },
      );
    },

    setLive(value) {
      live = value;
    },

    firstTimeChat: (messageId) => firstTimeMessages.has(messageId) || pretendFirstMessages.has(messageId),

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    holdCommands() {
      heldCommands ??= { list: [], pastLimit: 0 };
    },

    letCommandsGo({ drop }) {
      const held = heldCommands;
      heldCommands = null;
      if (!held) return { held: 0, pastLimit: 0 };
      if (!drop) for (const { run } of held.list) run();
      return { held: held.list.length, pastLimit: held.pastLimit };
    },

    commandsHeld: () => heldCommands?.list.length ?? 0,

    clearWaiting(runs, { everything }) {
      const result = { cleared: 0, kept: 0 };
      // The waiting starts first, so a run stopped below gives its turn to nothing that was cleared.
      const rules = everything ? [...waiting.keys()] : [...new Set(runs.map((r) => r.ruleId))];
      for (const ruleId of rules) {
        const kept = (waiting.get(ruleId) ?? []).filter(keptByClear).length;
        result.cleared += (waiting.get(ruleId)?.length ?? 0) - kept;
        result.kept += kept;
        dropWaiting(ruleId, "Cleared from the queue by the streamer.", (p) => !keptByClear(p));
      }
      if (everything && heldCommands) {
        result.cleared += heldCommands.list.length;
        heldCommands = { list: [], pastLimit: 0 };
      }
      for (const { runId } of runs) {
        const run = active.get(runId);
        // The running order carries on: only the play is left out (it is not a rule somebody set off).
        if (run && !run.tree) run.handle.cancel();
      }
      return result;
    },

    startsWaiting: () => [...waiting.values()].reduce((n, queue) => n + queue.filter((p) => !keptByClear(p)).length, 0),

    cancelAll() {
      for (const ruleId of [...waiting.keys()]) dropWaiting(ruleId, "Stopped before its turn came.");
      const handles = [...active.values()];
      for (const { handle } of handles) handle.cancel();
      return handles.length;
    },

    endRehearsal() {
      // The waiting ones first, so a run cancelled below gives its turn to nothing pretend.
      for (const ruleId of [...waiting.keys()]) dropWaiting(ruleId, "The rehearsal ended before its turn came.", (p) => p.rehearsal);
      if (heldCommands) heldCommands.list = heldCommands.list.filter((c) => !c.rehearsal);
      const pretend = [...active.values()].filter((a) => a.rehearsal);
      for (const { handle } of pretend) handle.cancel();
      rehearsed.clear();
      pretendFirstMessages.clear();
      pretendCooldowns.clear();
      pretendLastRun.clear();
      return pretend.length;
    },

    snapshot() {
      const since = steady() - 10 * 60_000;
      return {
        running: unsubscribe !== null,
        live,
        recentChatMessages: chatTimes.filter((t) => t >= since).length,
        activeRuns: active.size,
      };
    },

    health() {
      if (!unsubscribe) return { state: "degraded", reason: "The rule engine is not running, so alerts and commands will not play." };
      const recent = failureTimes.filter((f) => f.at >= steady() - FAILURE_WINDOW_MS);
      const latest = recent[recent.length - 1];
      if (latest) {
        const count = recent.length === 1 ? "An action" : `${recent.length} actions`;
        return { state: "degraded", reason: `${count} failed in the last five minutes. The latest: ${latest.reason}` };
      }
      return { state: "ok" };
    },
  };
  return engine;
}
