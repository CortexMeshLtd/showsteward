/**
 * The rules in a scenario: made through the Core, by the words the rule page has for what is in them, and what each run did.
 * A command is a rule as well, with a trigger, checks and steps of the same words (commands-world.ts).
 * A part says what its own words are (steps/<part>), as it does for its settings (by-name.ts).
 */
import { expect } from "vitest";
import { conditionsOf, draftFromRule, makeGroup, newAction, type GroupMode } from "../../../apps/desktop/src/renderer/rules/rule-form.js";
import { conditionTitle, NO_LABELS, stepDetail, stepTitle, testLines, topSteps, triggerTitle } from "../../../apps/desktop/src/renderer/rules/rule-words.js";
import type { EngineActivity } from "../../../packages/core/src/engine/index.js";
import {
  actionNodeSchema,
  conditionSchema,
  sameRuleData,
  triggerSchema,
  type ActionNode,
  type Condition,
  type Rule,
  type RuleSample,
  type Trigger,
  type WhileRunning,
} from "../../../packages/protocol/src/index.js";
import type { World } from "./world.js";

export type Row = Record<string, string>;
/** What isn't in one of a rule's three columns. */
export interface Running {
  name?: string;
  enabled?: boolean;
  whileRunning?: WhileRunning;
  stopOnError?: boolean;
  alsoPlayAlert?: boolean;
  /** Its checks: all, any or none of them. */
  checksMode?: GroupMode;
}
export interface RulePart {
  triggers?: Trigger[];
  checks?: Condition[];
  /** Checks that go into one group with those beside them. */
  group?: { mode: GroupMode; checks: Condition[] };
  steps?: ActionNode[];
  running?: Running;
  /** Says more about what a row above it said: "From", under "A donation arrives". */
  about?: (whole: Whole) => void;
  /** Once the rule is there: a thing of mine that runs it by its id. */
  once?: (rule: Rule) => Promise<void>;
}
type Makes<T> = (world: World, ...found: string[]) => T | Promise<T>;
type MakesPart = (world: World, is: string, row: Row) => RulePart | Promise<RulePart>;

/** Things that are said in words of their own, and the code for each. The first that fits. */
class Sayings<T> {
  /** For what nothing else fits. */
  any: ((world: World, said: string) => Promise<T>) | undefined;
  private readonly all: { words: RegExp; make: Makes<T> }[] = [];
  constructor(private readonly what: string) {}
  add(words: RegExp, make: Makes<T>): void {
    this.all.push({ words, make });
  }
  async read(world: World, said: string): Promise<T> {
    for (const { words, make } of this.all) {
      const found = words.exec(said);
      if (found) return make(world, ...found.slice(1));
    }
    if (this.any) return this.any(world, said);
    throw new Error(`Say what the ${this.what} "${said}" is, in steps/<part> (run/rules-world.ts)`);
  }
}
const steps = new Sayings<ActionNode>("step");
const checks = new Sayings<Condition>("check");
const triggers = new Sayings<RulePart>("trigger");
const parts = new Map<string, MakesPart>();

/** A step by its words: `Lower the music to 20%`. A row "Send a chat message | Hello" is the step `Send a chat message: Hello`. */
export const aStep = (words: RegExp, make: Makes<ActionNode>): void => steps.add(words, make);
/** A check by its words: `The stream is live`. */
export const aCheck = (words: RegExp, make: Makes<Condition>): void => checks.add(words, make);
/** What starts a rule, by its words: `Someone types !brb`. Some need a check as well: `OBS switches to scene Boss fight`. */
export const aTrigger = (words: RegExp, make: Makes<RulePart>): void => triggers.add(words, make);
/** What starts a rule by words no part has said: the rule page's own. */
export const anyTrigger = (make: (world: World, said: string) => Promise<RulePart>): void => void (triggers.any = make);
/** What a rule's table can have: a row of "what, is", or a heading where each row is a rule. `row`: what is beside it. */
export function inARule(what: string, make: MakesPart): void {
  if (parts.has(what)) throw new Error(`"${what}" in a rule has code twice`);
  parts.set(what, make);
}
export const actionStep = (action: string, params: Record<string, unknown>): ActionNode => ({ type: "action", action, params });
export const stepOf = (world: World, words: string): Promise<ActionNode> => steps.read(world, words);
export const checkOf = (world: World, words: string): Promise<Condition> => checks.read(world, words);
export const triggerOf = (world: World, words: string): Promise<RulePart> => triggers.read(world, words);

/** A row of two cells says what, and what that is. One that has more is a thing for each of its headings. */
export function pairs(row: Row): Row {
  const cells = Object.values(row);
  if ("what" in row) return { [row.what]: row.is ?? "" };
  return cells.length === 2 && ("step" in row || "Step" in row) && ("does" in row || "is" in row) ? { [cells[0]!]: cells[1]! } : row;
}
/** What a list of steps says, as the rule page has it. */
export const stepWords = (list: readonly ActionNode[]): string[] =>
  list.map((step) => [stepTitle(step, NO_LABELS), stepDetail(step, NO_LABELS)].filter(Boolean).join(" · "));
/** A step said by its name alone, set as the rule page starts it, with something in the words it needs. */
export const whole = (step: ActionNode): ActionNode => {
  if (step.type !== "action" || Object.keys(step.params).length > 0) return step;
  const { params = {} } = newAction(step.action, { animation: null, scene: null }) as Extract<ActionNode, { type: "action" }>;
  return { ...step, params: params.text === "" ? { ...params, text: "Hello" } : params };
};
/** Exactly these steps, each as far as it is said. */
export function sameSteps(want: readonly ActionNode[], is: readonly ActionNode[]): boolean {
  const holds = (said: unknown, there: unknown): boolean => {
    if (Array.isArray(said)) return Array.isArray(there) && said.length === there.length && said.every((one, i) => holds(one, there[i]));
    if (typeof said !== "object" || said === null) return said === there;
    return typeof there === "object" && there !== null && Object.entries(said).every(([key, one]) => holds(one, (there as Row)[key]));
  };
  return holds(
    want.map((step) => actionNodeSchema.parse(step)),
    is,
  );
}
export const sameChecks = (want: readonly Condition[], is: readonly Condition[]): boolean =>
  sameRuleData(
    want.map((one) => conditionSchema.parse(one)),
    is,
  );
export const sameTriggers = (want: readonly Trigger[], is: readonly Trigger[]): boolean =>
  sameRuleData(
    want.map((one) => triggerSchema.parse(one)),
    is,
  );

/** All the rows of a table together, the checks as the rule keeps them. What no row speaks of isn't there. */
export interface Whole {
  triggers?: Trigger[];
  checks?: Condition[];
  steps?: ActionNode[];
  running: Running;
  once?: (rule: Rule) => Promise<void>;
}
function together(rows: readonly RulePart[]): Whole {
  const whole: Whole = { running: {} };
  /** Where a group stands among the checks, and all of its own. */
  const groups: { at: number; mode: GroupMode; checks: Condition[] }[] = [];
  for (const { triggers: starts, checks: only, steps: does, group, running, about, once } of rows) {
    if (starts) (whole.triggers ??= []).push(...starts);
    if (only) (whole.checks ??= []).push(...only);
    if (does) (whole.steps ??= []).push(...does);
    const last = groups.at(-1);
    if (group && last?.mode === group.mode) last.checks.push(...group.checks);
    else if (group) groups.push({ ...group, checks: [...group.checks], at: (whole.checks ??= []).push(...group.checks.slice(0, 1)) - 1 });
    Object.assign(whole.running, running);
    about?.(whole);
    if (once) whole.once = once;
  }
  for (const { at, mode, checks: inIt } of groups) whole.checks![at] = makeGroup(mode, inIt);
  const { checksMode } = whole.running;
  if (whole.checks && checksMode)
    whole.checks = checksMode === "none" ? [makeGroup("none", whole.checks)] : conditionsOf({ checksMode, checks: whole.checks, price: null });
  return whole;
}

interface Run {
  name: string;
  /** Everything it said that it did, or why it didn't, step by step. */
  says: string[];
  /** What didn't work, by the name of its action. */
  failures: { action: string; reason: string }[];
  /** Each step on its own, by the name of its action. */
  steps: { action: string; says: string[] }[];
  over: boolean;
}

/** A rule without when it was last changed: "as I left it" is about what is in it. */
const inIt = ({ meta: { updatedAt: _when, ...meta }, ...rule }: Rule): unknown => ({ ...rule, meta });

export class RulesWorld {
  /** Each rule of the story's, by its name. */
  private readonly ids = new Map<string, string>();
  private readonly runs = new Map<string, Run>();
  private last: string | null = null;
  /** Every run that was no test, of any rule, by the rule's id. */
  private readonly ran: string[] = [];
  private ranBefore = 0;
  /** Rules as I left them, and as another window did, by their ids. */
  private readonly left = new Map<string, unknown>();
  private readonly others = new Map<string, { older: Rule; now: unknown }>();

  constructor(private readonly world: World) {}

  /** What the Core tells of every rule (CoreDeps.rulesForTests). */
  hears(activity: EngineActivity): void {
    const { rule } = activity;
    if (activity.type === "fired" && !activity.test) this.ran.push(rule.id);
    if (this.ids.get(rule.name) !== rule.id && !this.world.commands.isMine(rule.id)) return;
    if (activity.type === "fired") {
      this.last = activity.runId;
      this.runs.set(activity.runId, { name: rule.name, says: [], failures: [], steps: [], over: false });
    }
    if (activity.type === "finished") {
      const run = this.runs.get(activity.runId)!;
      run.says = activity.report.steps.flatMap(({ note, reason }) => [note, reason].filter((one) => one !== null));
      run.failures = activity.report.failures;
      run.steps = activity.report.steps.flatMap(({ action, note, reason }) => (action ? [{ action, says: [note, reason].filter((one) => one !== null) }] : []));
      run.over = true;
      this.last = activity.runId;
    }
  }
  /** I begin to do something: "runs" and "doesn't run" are about what comes of it. */
  marks(): void {
    this.ranBefore = this.ran.length;
  }

  // ------------------------------------------------------------ what is in one

  /** One cell: a part of a rule, or a step by its name with what it is set to beside it. */
  async part(what: string, is: string, row: Row = {}): Promise<RulePart> {
    const make = parts.get(what);
    if (make) return make(this.world, is, row);
    return { steps: [await stepOf(this.world, is === "" ? what : `${what}: ${is}`)] };
  }
  /** What a table says of one rule. A heading that is empty in a row says nothing there. */
  async read(rows: Row[]): Promise<Whole> {
    const made: RulePart[] = [];
    for (const row of rows) {
      const said = Object.entries(pairs(row));
      for (const [what, is] of said) if (is !== "" || said.length === 1) made.push(await this.part(what, is, row));
    }
    return together(made);
  }

  // ------------------------------------------------------------ making and changing

  /**
   * A long while goes by in leaps, and what comes due in one goes off late. A rule by the clock would then be missed, and one that
   * runs when it shouldn't would never be seen: each day stops at every time a rule names, whichever days are chosen in it.
   */
  async whileTimePasses(ms: number): Promise<void> {
    const { time } = this.world;
    const end = time.now() + ms;
    const times = this.world.isRunning ? (await this.all()).flatMap(({ triggers }) => triggers.flatMap(({ timer }) => timer?.time ?? [])) : [];
    while (time.now() < end) {
      const next = times.map((at) => {
        const [hours = 0, minutes = 0] = at.split(":").map(Number);
        const day = new Date(time.now());
        day.setHours(hours, minutes, 0, 0);
        if (day.getTime() <= time.now()) day.setDate(day.getDate() + 1);
        return day.getTime();
      });
      await time.leap(Math.min(end, ...next) - time.now());
    }
  }

  async all(): Promise<Rule[]> {
    return (await (await this.world.client()).request("rules.list", {})).rules.map(({ rule }) => rule);
  }
  /** The rule of this name, whoever made it; or null. */
  async named(name: string): Promise<Rule | null> {
    const all = await this.all();
    const id = this.ids.get(name);
    return all.find((rule) => rule.id === id) ?? all.find((rule) => rule.name === name) ?? null;
  }
  async now(name: string): Promise<Rule> {
    const rule = await this.named(name);
    if (rule) return rule;
    throw new Error(`There is no rule "${name}". There are: ${(await this.all()).map((one) => one.name).join(" · ") || "none"}`);
  }
  /** One that came in a file, or that somebody else made, is of the story from now on. */
  async takesIn(name: string): Promise<void> {
    const rule = await this.now(name);
    this.ids.set(name, rule.id);
    this.leaves(rule);
  }
  /** Keeps how it is now, for "as I left it". */
  leaves(rule: Rule): void {
    this.left.set(rule.id, inIt(rule));
  }

  /** A rule of mine. One of this name there is already becomes this. With no trigger, only I run it. */
  async have(
    name: string,
    { triggers: starts = [], checks: only = [], steps: does = [], running = {}, once }: Partial<Whole>,
    kind: "custom" | "reward" = "custom",
  ): Promise<void> {
    const id = this.ids.get(name);
    const { enabled = true, whileRunning, alsoPlayAlert, stopOnError = false } = running;
    const { rule } = await (
      await this.world.client()
    ).request("rules.save", {
      rule: {
        ...(id === undefined ? {} : { id }),
        name,
        kind,
        enabled,
        triggers: starts.length > 0 ? starts : [{ event: "manual.fired" }],
        conditions: only,
        actions: { type: "sequence", stopOnError, steps: does.map(whole) },
        ...(whileRunning ? { whileRunning } : {}),
        ...(alsoPlayAlert === undefined ? {} : { alsoPlayAlert }),
      },
    });
    this.ids.set(name, rule.id);
    this.leaves(rule);
    await once?.(rule);
  }
  /** I change what the table speaks of, and leave the rest of it as it is. */
  async change(name: string, { triggers: starts, checks: only, steps: does, running }: Whole): Promise<void> {
    const rule = await this.now(name);
    const { checksMode: _mode, stopOnError, ...rest } = running;
    const stops = stopOnError ?? (rule.actions.type === "sequence" && rule.actions.stopOnError);
    const to = {
      ...rule,
      ...rest,
      ...(starts ? { triggers: starts } : {}),
      ...(only ? { conditions: only } : {}),
      ...(does || stopOnError !== undefined ? { actions: { type: "sequence", stopOnError: stops, steps: does?.map(whole) ?? topSteps(rule.actions) } } : {}),
    };
    await this.world.does((client) => client.request("rules.save", { rule: to }));
    this.leaves(await this.now(name));
  }
  async turn(name: string, enabled: boolean): Promise<void> {
    const { id, enabled: was } = await this.now(name);
    if (was === enabled) throw new Error(`The rule "${name}" is ${enabled ? "on" : "off"} already`);
    await this.world.does((client) => client.request("rules.setEnabled", { id, enabled }));
    this.leaves(await this.now(name));
  }
  /** Another window saves it while mine has it as it was. */
  async changedElsewhere(name: string): Promise<void> {
    const older = await this.now(name);
    const more = actionStep("chat.send", { text: "From the other window" });
    const { rule } = await (
      await this.world.client()
    ).request("rules.save", { rule: { ...older, actions: { type: "sequence", stopOnError: false, steps: [...topSteps(older.actions), more] } } });
    this.others.set(rule.id, { older, now: inIt(rule) });
    await this.world.time.settle();
  }

  // ------------------------------------------------------------ looking

  /** What the table speaks of is so. Its triggers, its checks and its steps are each exactly those said, when any of them are. */
  async has(name: string, want: Whole): Promise<void> {
    const rule = await this.now(name);
    const isIn = topSteps(rule.actions);
    const { checksMode: _mode, stopOnError, ...running } = want.running;
    const right =
      (!want.triggers || sameTriggers(want.triggers, rule.triggers)) &&
      (!want.checks || sameChecks(want.checks, rule.conditions)) &&
      (!want.steps || sameSteps(want.steps, isIn)) &&
      (stopOnError === undefined || stopOnError === (rule.actions.type === "sequence" && rule.actions.stopOnError)) &&
      Object.entries(running).every(([key, is]) => rule[key as keyof Rule] === is);
    if (right) return;
    const lines = [
      `it is ${rule.enabled ? "on" : "off"}`,
      ...rule.triggers.map((one) => `trigger: ${triggerTitle(one, NO_LABELS)}`),
      ...rule.conditions.map((one) => `check: ${conditionTitle(one)}`),
      ...stepWords(isIn).map((one) => `step: ${one}`),
      `if it is triggered again: ${rule.whileRunning}`,
      `if an action fails: ${rule.actions.type === "sequence" && rule.actions.stopOnError ? "stop" : "carry on"}`,
      `the normal alert as well: ${rule.alsoPlayAlert ? "yes" : "no"}`,
    ];
    throw new Error(`The rule "${name}" has:\n  ${lines.join("\n  ")}\n(its data: ${JSON.stringify(rule)})`);
  }
  async isAsILeftIt(name: string): Promise<void> {
    const rule = await this.now(name);
    if (!this.left.has(rule.id)) throw new Error(`Nothing before this says how I left the rule "${name}"`);
    expect(inIt(rule)).toEqual(this.left.get(rule.id));
  }
  async isAsTheOtherLeftIt(name: string): Promise<void> {
    const rule = await this.now(name);
    if (!this.others.has(rule.id)) throw new Error(`No other window has changed the rule "${name}"`);
    expect(inIt(rule)).toEqual(this.others.get(rule.id)!.now);
  }
  /** As my window still has it, when another has changed it since. */
  async olderCopy(name: string): Promise<Rule> {
    const rule = await this.now(name);
    const found = this.others.get(rule.id);
    if (!found) throw new Error(`No other window has changed the rule "${name}"`);
    return found.older;
  }

  get count(): number {
    return this.ids.size + 1;
  }
  id(name: string): string {
    const id = this.ids.get(name);
    if (id === undefined) throw new Error(`I have no rule "${name}". There are: ${[...this.ids.keys()].join(" · ") || "none"}`);
    return id;
  }

  // ------------------------------------------------------------ running

  /** It runs, for nobody: the button beside it. */
  async run(name: string): Promise<void> {
    const { id } = await this.now(name);
    await this.world.does((client) => client.request("rules.runNow", { id }));
  }
  /** How often a rule, or a command, has run by its id: in the whole story, and since I last did something. No test counts. */
  timesRun(id: string): { inAll: number; now: number } {
    const times = (all: string[]): number => all.filter((one) => one === id).length;
    return { inAll: times(this.ran), now: times(this.ran.slice(this.ranBefore)) };
  }
  /** The run that began or ended last, whoever started it. */
  latest(): Run {
    const run = this.last === null ? undefined : this.runs.get(this.last);
    if (!run) throw new Error("No rule has run");
    return run;
  }
  latestIs(name: string): boolean {
    return this.latest().name === name;
  }
  /** "Test this rule": I am told what its page says of it, a line for its trigger and for each check and step. */
  async tries(name: string, sample?: RuleSample): Promise<void> {
    const rule = await this.now(name);
    this.tested = [];
    await this.world.does(async (client) => {
      const result = await client.request("rules.test", { id: rule.id, ...(sample ? { sample } : {}) });
      this.tested = testLines(result, draftFromRule(rule), NO_LABELS, 0).map(({ text }) => text);
      return result;
    });
    this.world.answered.push(...this.tested);
  }
  tested: string[] = [];
  /** "Test" in an open step: it does that step now, for real, with the sample of "Test this rule". I am told what came of it. */
  async triesStep(name: string, step: string, sample?: RuleSample): Promise<void> {
    const rule = await this.now(name);
    const found = topSteps(rule.actions).find((one) => one.type === "action" && stepTitle(one, NO_LABELS) === step);
    if (found?.type !== "action")
      throw new Error(
        `The rule "${name}" has no step "${step}". It has: ${topSteps(rule.actions)
          .map((one) => stepTitle(one, NO_LABELS))
          .join(" · ")}`,
      );
    const { action, params } = found;
    await this.world.does(async (client) => {
      const { words } = await client.request("rules.testStep", {
        triggers: rule.triggers,
        action: action as "discord.post",
        params,
        ...(sample ? { sample } : {}),
      });
      return { message: words };
    });
  }
  /** Why each step of that name can't work any more, as its page says it. */
  async problemsOf(name: string, step: string): Promise<string[]> {
    const { id, actions } = await this.now(name);
    const { rules } = await (await this.world.client()).request("rules.list", {});
    const called = new Set(topSteps(actions).flatMap((one) => (one.type === "action" && stepTitle(one, NO_LABELS) === step ? [one.action] : [])));
    if (called.size === 0)
      throw new Error(
        `The rule "${name}" has no step "${step}". It has: ${topSteps(actions)
          .map((one) => stepTitle(one, NO_LABELS))
          .join(" · ")}`,
      );
    return rules.find(({ rule }) => rule.id === id)!.problems.flatMap(({ action, reason }) => (called.has(action) ? [reason] : []));
  }
  /** What didn't work in the run of a rule that ended last. */
  async failuresOf(name: string): Promise<Run["failures"]> {
    await this.world.time.settle();
    const run = [...this.runs.values()].findLast((one) => one.name === name && one.over);
    if (!run) throw new Error(`The rule "${name}" hasn't run to its end`);
    return run.failures;
  }
  isRunning(name: string): boolean {
    return [...this.runs.values()].some((run) => run.name === name && !run.over);
  }
  /** What the run made just now said it did, once it is over. */
  async said(): Promise<string[]> {
    return this.saysOf(this.latest());
  }
  /** The same of this rule's last run. */
  async saidBy(name: string): Promise<string[]> {
    await this.world.time.settle();
    const run = [...this.runs.values()].findLast((one) => one.name === name);
    if (!run) throw new Error(`The rule "${name}" hasn't run`);
    return this.saysOf(run);
  }
  private async saysOf(run: Run): Promise<string[]> {
    await this.world.time.sees(() => expect({ rule: run.name, over: run.over }).toEqual({ rule: run.name, over: true }));
    return run.says;
  }
}
