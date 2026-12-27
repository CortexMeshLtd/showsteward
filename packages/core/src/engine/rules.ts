/**
 * Rules as data (task 5.1). The rule model and its schemas live in `@showsteward/protocol`
 * (architecture section 2: "zod schemas shared by Core and window"); this file is the Core's thin
 * wrapper over them. It fills in timestamps a new rule lacks and turns the first schema problem
 * into one plain message with its path, e.g.
 * `rules[2].triggers[0].command.name: must be 1 to 50 letters, digits or _ (without spaces)`.
 */
import {
  actionNodeSchema,
  actionNamesIn,
  conditionSchema,
  RULE_LIMITS,
  rulePath,
  ruleSchema,
  triggerSchema,
  type ActionNode,
  type Condition,
  type Rule,
  type Trigger,
} from "@showsteward/protocol";

export {
  actionChildren,
  momentCondition,
  RULE_KINDS,
  RULE_LIMITS,
  RULE_SET_FORMAT,
  RULES_SCHEMA_VERSION,
  sameRuleData,
  TEXT_MATCH_MODES,
  upgradeRuleV1,
  WHILE_RUNNING,
  type ActionNode,
  type ActionNodeType,
  type CommandTrigger,
  type Condition,
  type ConditionKind,
  type RewardTrigger,
  type Rule,
  type RuleInput,
  type RuleKind,
  type RuleMeta,
  type RuleSetDocument,
  type TextMatchMode,
  type TimerTrigger,
  type Trigger,
  type WhileRunning,
} from "@showsteward/protocol";
export { actionNamesIn };

export const MAX_RULES = RULE_LIMITS.maxRules;
export const MAX_ACTION_DEPTH = RULE_LIMITS.maxActionDepth;
export const MAX_ACTION_NODES = RULE_LIMITS.maxActionNodes;
/** Longest wait one step may ask for. */
export const MAX_WAIT_MS = RULE_LIMITS.maxWaitMs;
/** Longest cooldown. */
export const MAX_COOLDOWN_SECONDS = RULE_LIMITS.maxCooldownSeconds;

export class RuleValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleValidationError";
  }
}

const RULE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isRuleId(value: unknown): value is string {
  return typeof value === "string" && RULE_ID.test(value);
}

/** What the Core needs of a protocol schema (the Core does not depend on zod itself). */
interface Schema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] } };
}

/** Parses with a protocol schema, or throws RuleValidationError naming the first problem. */
function check<T>(schema: Schema<T>, value: unknown, path: string): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue ? rulePath(issue.path) : "";
  const full = where ? (where.startsWith("[") ? `${path}${where}` : `${path}.${where}`) : path;
  throw new RuleValidationError(`${full}: ${issue?.message ?? "is not valid"}`);
}

export function parseTrigger(value: unknown, path = "trigger"): Trigger {
  return check(triggerSchema, value, path);
}

export function parseCondition(value: unknown, path = "condition"): Condition {
  return check(conditionSchema, value, path);
}

export function parseActionNode(value: unknown, path = "actions"): ActionNode {
  return check(actionNodeSchema, value, path);
}

/** Checks one rule and returns it in normal form. `now` fills in missing timestamps. Throws RuleValidationError. */
export function parseRule(value: unknown, path = "rule", now = 0): Rule {
  let input = value;
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const r = value as Record<string, unknown>;
    const meta =
      typeof r.meta === "object" && r.meta !== null && !Array.isArray(r.meta) ? (r.meta as Record<string, unknown>) : r.meta === undefined ? {} : r.meta;
    if (typeof meta === "object" && meta !== null && !Array.isArray(meta)) {
      const m = meta as Record<string, unknown>;
      input = { ...r, meta: m.createdAt === undefined ? { ...m, createdAt: now } : m };
    }
  }
  return check(ruleSchema, input, path);
}

/** A list of rules: each valid, ids unique, at most MAX_RULES. */
export function parseRuleList(value: unknown, path = "rules", now = 0): Rule[] {
  if (!Array.isArray(value)) throw new RuleValidationError(`${path}: must be a list`);
  if (value.length > MAX_RULES) throw new RuleValidationError(`${path}: may hold at most ${MAX_RULES} items`);
  const rules = value.map((r, i) => parseRule(r, `${path}[${i}]`, now));
  const seen = new Set<string>();
  rules.forEach((rule, i) => {
    if (seen.has(rule.id)) throw new RuleValidationError(`${path}[${i}].id: "${rule.id}" is used by another rule`);
    seen.add(rule.id);
  });
  return rules;
}

/** Every event type that starts the rule. */
export function ruleEvents(rule: Pick<Rule, "triggers">): string[] {
  return [...new Set(rule.triggers.map((t) => t.event))];
}

/** The rule's chat command trigger, if it has one. */
export function commandTrigger(rule: Pick<Rule, "triggers">): Trigger["command"] {
  return rule.triggers.find((t) => t.command)?.command;
}

/** The rule's timer trigger, if it has one. */
export function timerTrigger(rule: Pick<Rule, "triggers">): Trigger["timer"] {
  return rule.triggers.find((t) => t.timer)?.timer;
}
