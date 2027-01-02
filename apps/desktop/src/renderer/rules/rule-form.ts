/**
 * The rule editor's form (S-17, docs/v2/mockups/studio.html "S-17 rule editor"): a rule as the
 * editor holds it, and back. Pure, so it is tested alone.
 *
 * The form is the rule itself, with two changes that make it easier to show:
 * - Checks: "Run when all checks pass / any check passes". The Core's rule has one list of checks
 *   that must all pass; "any" is one "any" check holding the others. A rule whose only check is an
 *   "any" check is shown as that check's own list, with "any check passes" chosen.
 * - Actions: the action tree as it is. A "step list" is a place in the tree that holds steps: a
 *   sequence's steps, or one step on its own (a rule made by the alert editor plays one animation,
 *   with no sequence round it). Adding a second step there makes it a sequence.
 *
 * - A command's price (decision record 60, UX-001 CMD-11): a priced command's rule takes the price
 *   first and runs its steps inside a sequence after it, and has a points check last. The form keeps
 *   the price apart and shows the command's own steps as the top list, without that check; saving puts
 *   both back as the Core's commandRuleParts does (commandStepsOf and pricedActions), so the price can
 *   never be half removed in the rule editor.
 *
 * Nothing else is changed, so a rule that is opened and saved without a change is saved exactly as
 * it was: an alert stays editable in its own simple form (alerts/compile.ts in the Core compares the
 * rule with the one its form would make), and a command keeps its price and its steps.
 */
import {
  AD_BREAK_SOON_EVENT,
  AD_WARNING_SECONDS,
  commandStepPath,
  commandStepsOf,
  momentCondition,
  pricedActions,
  RULE_LIMITS,
  sameRuleData,
  type RuleTemplate,
  type ActionNode,
  type AmountField,
  type CommandPrice,
  type Condition,
  type Rule,
  type RuleKind,
  type TextField,
  type HaTarget,
  type HueTarget,
  type Trigger,
  type WhileRunning,
} from "@showsteward/protocol";
import { discordActionGap, discordNewParams } from "./discord-step-words.js";
import { lightsActionGap, lightsNewParams } from "./lights-words.js";
import { musicActionGap, musicNewParams } from "./music-words.js";
import { obsActionGap, obsNewParams } from "./obs-words.js";
import { pollActionGap, pollNewParams } from "./poll-words.js";
import { readAloudActionGap, readAloudNewParams } from "./read-aloud-words.js";
import { webProgramActionGap, webProgramNewParams } from "./web-program-words.js";

export interface RuleDraft {
  /** Null until the rule is first saved. */
  id: string | null;
  name: string;
  kind: RuleKind;
  enabled: boolean;
  triggers: Trigger[];
  checksMode: "all" | "any";
  checks: Condition[];
  actions: ActionNode;
  whileRunning: WhileRunning;
  alsoPlayAlert: boolean;
  /** Kept as they are: an alert's tags say which alert it is. */
  meta: { description: string; group: string | null; tags: string[] };
  /**
   * A command's price (decision record 60), kept apart: `actions` are then the command's own steps
   * and `checks` leave out the price's points check. Missing or null for a rule with no price.
   */
  price?: CommandPrice | null;
}

const EMPTY_SEQUENCE: ActionNode = { type: "sequence", steps: [], stopOnError: false };

/** A new rule of the streamer's own: no name yet, no triggers, no checks, no actions. */
export function newDraft(): RuleDraft {
  return {
    id: null,
    name: "",
    kind: "custom",
    enabled: true,
    triggers: [],
    checksMode: "all",
    checks: [],
    actions: EMPTY_SEQUENCE,
    whileRunning: "queue",
    alsoPlayAlert: true,
    meta: { description: "", group: null, tags: [] },
    price: null,
  };
}

/** A template (S-16 "Start from a template") as a new, unsaved rule for the streamer to finish. */
export function draftFromTemplate(template: RuleTemplate): RuleDraft {
  const only = template.conditions.length === 1 ? template.conditions[0] : undefined;
  const anyGroup = only?.kind === "any" && only.conditions.length > 0 ? only : null;
  return {
    ...newDraft(),
    name: template.label,
    triggers: template.triggers,
    checksMode: anyGroup ? "any" : "all",
    checks: anyGroup ? anyGroup.conditions : template.conditions,
    actions: template.actions,
    whileRunning: template.whileRunning,
  };
}

export function draftFromRule(rule: Rule): RuleDraft {
  const { price, actions, conditions } = commandParts(rule);
  const only = conditions.length === 1 ? conditions[0] : undefined;
  const anyGroup = only?.kind === "any" && only.conditions.length > 0 ? only : null;
  return {
    id: rule.id,
    name: rule.name,
    kind: rule.kind,
    enabled: rule.enabled,
    triggers: rule.triggers,
    checksMode: anyGroup ? "any" : "all",
    checks: anyGroup ? anyGroup.conditions : conditions,
    actions,
    whileRunning: rule.whileRunning,
    alsoPlayAlert: rule.alsoPlayAlert,
    meta: { description: rule.meta.description, group: rule.meta.group, tags: [...rule.meta.tags] },
    price,
  };
}

/** The points check a price makes (the Core's commandRuleParts): there only while the price is on. */
const priceCheck = (price: CommandPrice): Condition => ({ kind: "points", currency: price.currency, amount: price.amount, short: price.short });

/**
 * A command's rule as the form shows it: its price, its own steps, and its checks without the
 * price's. Any other rule, and a command with no price, is shown as it is.
 */
function commandParts(rule: Pick<Rule, "kind" | "actions" | "conditions">): { price: CommandPrice | null; actions: ActionNode; conditions: Condition[] } {
  const none = { price: null, actions: rule.actions, conditions: rule.conditions };
  if (rule.kind !== "command") return none;
  const { price, steps, stopOnError: stop } = commandStepsOf(rule.actions);
  if (!price) return none;
  // The first check that is the price's own: the one the Core's readCommand reads into the price.
  const check = priceCheck(price);
  const at = price.on ? rule.conditions.findIndex((c) => sameRuleData(c, check)) : -1;
  return {
    price,
    actions: { type: "sequence", steps, stopOnError: stop },
    conditions: at < 0 ? rule.conditions : rule.conditions.filter((_, i) => i !== at),
  };
}

/** The rule's actions: a priced command's steps wrapped in its price again, as the Core wraps them. */
export function actionsOf(draft: Pick<RuleDraft, "actions" | "price">): ActionNode {
  if (!draft.price) return draft.actions;
  // "Stop the rule" on the command's own steps (the price's sequence always stops when it can't be taken).
  return pricedActions(draft.price, stepsAt(draft.actions, []), stopsOnError(draft.actions));
}

export function conditionsOf(draft: Pick<RuleDraft, "checksMode" | "checks" | "price">): Condition[] {
  const own: Condition[] = draft.checksMode === "any" && draft.checks.length > 0 ? [{ kind: "any", conditions: draft.checks }] : draft.checks;
  // A price that is on checks the viewer has enough last, once everything else has let it run.
  return draft.price?.on ? [...own, priceCheck(draft.price)] : own;
}

/** What `rules.save` takes: the whole rule, without timestamps (the Core keeps those). */
export function ruleFromDraft(draft: RuleDraft): Record<string, unknown> {
  return {
    ...(draft.id ? { id: draft.id } : {}),
    name: draft.name.trim(),
    kind: draft.kind,
    enabled: draft.enabled,
    triggers: draft.triggers,
    conditions: conditionsOf(draft),
    actions: actionsOf(draft),
    whileRunning: draft.whileRunning,
    alsoPlayAlert: draft.alsoPlayAlert,
    meta: { description: draft.meta.description, group: draft.meta.group, tags: draft.meta.tags },
  };
}

/** True when saving the draft would leave the rule as it is. */
export function sameAsRule(draft: RuleDraft, rule: Rule): boolean {
  const sent = ruleFromDraft(draft);
  const { meta, id: _id, ...rest } = sent;
  const kept = { name: rule.name, kind: rule.kind, enabled: rule.enabled, triggers: rule.triggers, conditions: rule.conditions, actions: rule.actions };
  return (
    sameRuleData(rest, { ...kept, whileRunning: rule.whileRunning, alsoPlayAlert: rule.alsoPlayAlert }) &&
    sameRuleData(meta, { description: rule.meta.description, group: rule.meta.group, tags: rule.meta.tags })
  );
}

// ---------- places in the action tree ----------

/** Keys from the tree's top to one node: ["steps", 1, "branches", 0]. The top is []. */
export type NodePath = readonly (string | number)[];

type Json = Record<string | number, unknown>;

export function getIn(node: unknown, path: NodePath): unknown {
  let at: unknown = node;
  for (const key of path) {
    if (typeof at !== "object" || at === null) return undefined;
    at = (at as Json)[key];
  }
  return at;
}

export function setIn<T>(node: T, path: NodePath, value: unknown): T {
  if (path.length === 0) return value as T;
  const [key, ...rest] = path as [string | number, ...(string | number)[]];
  const here = node as unknown as Json;
  const child = setIn(here[key], rest, value);
  if (Array.isArray(node)) {
    const copy = [...(node as unknown[])];
    copy[key as number] = child;
    return copy as T;
  }
  return { ...here, [key]: child } as T;
}

/** The steps a step list holds: a sequence's steps, one step on its own, or none (an empty "otherwise"). */
export function stepsAt(tree: ActionNode, list: NodePath): ActionNode[] {
  const node = getIn(tree, list) as ActionNode | null | undefined;
  if (!node) return [];
  return node.type === "sequence" ? node.steps : [node];
}

/** Where the step at `index` of a step list is. */
export function stepPath(tree: ActionNode, list: NodePath, index: number): NodePath {
  const node = getIn(tree, list) as ActionNode | null | undefined;
  return node?.type === "sequence" ? [...list, "steps", index] : list;
}

function withSteps(tree: ActionNode, list: NodePath, steps: ActionNode[]): ActionNode {
  const node = getIn(tree, list) as ActionNode | null | undefined;
  const next: ActionNode = node?.type === "sequence" ? { ...node, steps } : { type: "sequence", steps, stopOnError: false };
  return setIn(tree, list, next);
}

export function insertStep(tree: ActionNode, list: NodePath, index: number, step: ActionNode): ActionNode {
  const steps = [...stepsAt(tree, list)];
  steps.splice(Math.max(0, Math.min(index, steps.length)), 0, step);
  return withSteps(tree, list, steps);
}

export function removeStep(tree: ActionNode, list: NodePath, index: number): ActionNode {
  return withSteps(
    tree,
    list,
    stepsAt(tree, list).filter((_, i) => i !== index),
  );
}

export function replaceStep(tree: ActionNode, list: NodePath, index: number, step: ActionNode): ActionNode {
  return setIn(tree, stepPath(tree, list, index), step);
}

/** Moves a step within its list. Out of range does nothing. */
export function moveStep(tree: ActionNode, list: NodePath, from: number, to: number): ActionNode {
  const steps = [...stepsAt(tree, list)];
  if (from === to || from < 0 || to < 0 || from >= steps.length || to >= steps.length) return tree;
  const [moved] = steps.splice(from, 1) as [ActionNode];
  steps.splice(to, 0, moved);
  return withSteps(tree, list, steps);
}

/** The step lists inside a group step (at `path`), with what each is called. */
export function innerLists(node: ActionNode, path: NodePath): { list: NodePath; label: string; weight?: number; when?: Condition[] }[] {
  switch (node.type) {
    case "sequence":
      return [{ list: path, label: "" }];
    case "parallel":
      return node.branches.map((_, i) => ({ list: [...path, "branches", i], label: `Together ${i + 1}` }));
    case "random":
      return node.choices.map((c, i) => ({ list: [...path, "choices", i, "action"], label: `Choice ${i + 1}`, weight: c.weight }));
    case "first":
      return [
        ...node.cases.map((c, i) => ({ list: [...path, "cases", i, "action"] as NodePath, label: `Case ${i + 1}`, when: c.when })),
        { list: [...path, "otherwise"], label: "Otherwise" },
      ];
    default:
      return [];
  }
}

/** Every node in the tree and how many there are (the Core allows RULE_LIMITS.maxActionNodes). */
export function countNodes(node: ActionNode | null | undefined): number {
  if (!node) return 0;
  switch (node.type) {
    case "sequence":
      return 1 + node.steps.reduce((n, s) => n + countNodes(s), 0);
    case "parallel":
      return 1 + node.branches.reduce((n, s) => n + countNodes(s), 0);
    case "random":
      return 1 + node.choices.reduce((n, c) => n + countNodes(c.action), 0);
    case "first":
      return 1 + node.cases.reduce((n, c) => n + countNodes(c.action), 0) + countNodes(node.otherwise);
    default:
      return 1;
  }
}

/** "actions.steps[1].branches[0]" (the Core's run report) as a path: ["steps", 1, "branches", 0]. */
export function reportPath(path: string): NodePath {
  const out: (string | number)[] = [];
  for (const part of path.replace(/^actions\.?/, "").matchAll(/([A-Za-z]+)|\[(\d+)\]/g)) {
    if (part[1]) out.push(part[1]);
    else if (part[2]) out.push(Number(part[2]));
  }
  return out;
}

/**
 * Where a place in the saved rule's actions (a run report's or a problem's path) is in the form: a
 * priced command's steps sit inside its price, so ["steps", 1, "steps", 2] is the form's
 * ["steps", 2]. Null for the price itself, which the form shows as one locked row.
 */
export function draftPath(rule: Pick<Rule, "kind" | "actions">, path: NodePath): NodePath | null {
  if (rule.kind !== "command") return path;
  return commandStepPath(rule.actions, path);
}

/** The top step a path is under (0 is the first), for "1 · Music lowered"; null for the top itself when it is one step. */
export function topStepIndex(tree: ActionNode, path: NodePath): number | null {
  if (tree.type !== "sequence") return 0;
  return path[0] === "steps" && typeof path[1] === "number" ? path[1] : null;
}

/** The number a top step shows (S-17: "1, 2, 3, then wait, 4"): waits are not counted. Null for a wait. */
export function stepNumber(tree: ActionNode, index: number): number | null {
  const steps = stepsAt(tree, []);
  if (!steps[index] || steps[index].type === "wait") return null;
  return steps.slice(0, index + 1).filter((s) => s.type !== "wait").length;
}

/** "If an action fails" (S-17 Running): the top sequence's stopOnError. One step on its own carries on. */
export function stopsOnError(tree: ActionNode): boolean {
  return tree.type === "sequence" && tree.stopOnError;
}

export function withStopOnError(tree: ActionNode, stop: boolean): ActionNode {
  if (tree.type === "sequence") return { ...tree, stopOnError: stop };
  return stop ? { type: "sequence", steps: [tree], stopOnError: true } : tree;
}

// ---------- new triggers, checks and steps ----------

export function newTrigger(event: string): Trigger {
  if (event === "chat.command") return { event, command: { name: "", aliases: [] } };
  if (event === "twitch.reward.redeemed") return { event, reward: { id: null } };
  if (event === "timer.fired") return { event, timer: { intervalSeconds: 600, atStreamStart: false, startDelaySeconds: 0 } };
  if (event === AD_BREAK_SOON_EVENT) return { event, before: AD_WARNING_SECONDS.start };
  return { event };
}

/** What each event offers to checks and tests: numbers, texts and whether it has a viewer. Unknown events offer everything. */
export interface EventShape {
  amounts: readonly AmountField[];
  texts: readonly TextField[];
  viewer: boolean;
  /** Payload values for "A detail of the event is" (field checks). */
  details: readonly string[];
}

const SHAPES: Readonly<Record<string, EventShape>> = {
  "twitch.follow": { amounts: [], texts: [], viewer: true, details: [] },
  "twitch.sub": { amounts: ["tier"], texts: [], viewer: true, details: ["isGift"] },
  "twitch.resub": { amounts: ["months", "tier"], texts: ["message"], viewer: true, details: [] },
  "twitch.gift.single": { amounts: ["count", "tier"], texts: [], viewer: true, details: [] },
  "twitch.gift.batch": { amounts: ["count", "tier"], texts: [], viewer: true, details: [] },
  "twitch.cheer": { amounts: ["bits"], texts: ["message"], viewer: true, details: [] },
  "twitch.raid": { amounts: ["viewers"], texts: [], viewer: true, details: [] },
  "twitch.raid.outgoing": { amounts: ["viewers"], texts: [], viewer: true, details: [] },
  "twitch.reward.redeemed": { amounts: ["cost"], texts: ["input"], viewer: true, details: ["reward.title"] },
  "twitch.reward.updated": { amounts: ["cost"], texts: ["input"], viewer: true, details: ["status", "reward.title"] },
  "twitch.ban": { amounts: [], texts: [], viewer: true, details: ["permanent"] },
  "twitch.ad_break.soon": { amounts: [], texts: [], viewer: false, details: [] },
  "twitch.ad_break.started": { amounts: [], texts: [], viewer: false, details: ["automatic"] },
  "twitch.ad_break.ended": { amounts: [], texts: [], viewer: false, details: [] },
  "chat.message": { amounts: [], texts: ["message"], viewer: true, details: [] },
  "chat.command": { amounts: [], texts: ["args"], viewer: true, details: [] },
  "stream.started": { amounts: [], texts: [], viewer: false, details: [] },
  "stream.ended": { amounts: [], texts: [], viewer: false, details: [] },
  "donation.received": { amounts: ["amount"], texts: ["message"], viewer: false, details: ["provider", "charity"] },
  "donation.membership": { amounts: ["amount"], texts: ["message"], viewer: false, details: ["tier", "first"] },
  "donation.shop_order": { amounts: ["amount"], texts: ["message"], viewer: false, details: ["items"] },
  "donation.commission": { amounts: ["amount"], texts: ["message"], viewer: false, details: [] },
  // Decision record 65: Fourthwall's gifts to chat, and what Patreon and Fourthwall supporters do that is no payment.
  "donation.chat_gift": { amounts: ["amount", "count"], texts: [], viewer: false, details: ["provider", "item"] },
  // Decision 110: a surprise has no amount. One that is fully funded is from nobody.
  "wishlist.gift": { amounts: ["amount"], texts: [], viewer: false, details: ["item"] },
  "wishlist.chip_in": { amounts: ["amount"], texts: [], viewer: false, details: ["item"] },
  "wishlist.funded": { amounts: [], texts: [], viewer: false, details: ["item"] },
  "supporter.membership_changed": { amounts: ["amount"], texts: [], viewer: false, details: ["provider", "tier", "change"] },
  "supporter.membership_ended": { amounts: [], texts: [], viewer: false, details: ["provider", "tier", "why"] },
  "supporter.gift_draw_started": { amounts: ["count"], texts: [], viewer: false, details: ["item"] },
  "supporter.gift_draw_ended": { amounts: ["count"], texts: [], viewer: false, details: ["item", "winnersText"] },
  "timer.fired": { amounts: [], texts: [], viewer: false, details: ["atStreamStart"] },
  "manual.fired": { amounts: [], texts: [], viewer: false, details: ["from"] },
  "alerts.catch_up": { amounts: [], texts: [], viewer: false, details: [] },
  // Decision record 58: who spun it is the viewer; null for you or a rule.
  "wheel.landed": { amounts: [], texts: [], viewer: true, details: ["wheel.name", "result", "shown"] },
  // Decision 68: a giveaway's moments. The viewer is who entered, or the winner.
  "giveaway.opened": { amounts: [], texts: [], viewer: false, details: ["giveaway.name", "giveaway.prize"] },
  "giveaway.entered": { amounts: ["count"], texts: [], viewer: true, details: ["giveaway.name", "giveaway.prize", "via"] },
  "giveaway.closed": { amounts: ["count"], texts: [], viewer: false, details: ["giveaway.name", "giveaway.prize"] },
  "giveaway.drawn": { amounts: [], texts: [], viewer: true, details: ["giveaway.name", "giveaway.prize"] },
  "giveaway.accepted": { amounts: [], texts: [], viewer: true, details: ["giveaway.name", "giveaway.prize"] },
  "giveaway.cancelled": { amounts: ["count"], texts: [], viewer: false, details: ["giveaway.name", "giveaway.prize"] },
  // Decision record 55: the running order's moments. No viewer; a show and a part are picked by name too.
  "show.started": { amounts: [], texts: [], viewer: false, details: ["show.name", "parts"] },
  "show.part_started": { amounts: [], texts: [], viewer: false, details: ["show.name", "part.name", "part.number", "parts"] },
  "show.ended": { amounts: [], texts: [], viewer: false, details: ["show.name", "part.name"] },
};
for (const step of ["begin", "progress", "level_up", "end"])
  (SHAPES as Record<string, EventShape>)[`twitch.hype_train.${step}`] = { amounts: [], texts: [], viewer: false, details: ["level", "trainType"] };
// Decision record 38: the five shared chat moments, shout-outs in, title or category changes, Twitch goals.
Object.assign(SHAPES as Record<string, EventShape>, {
  "twitch.watch_streak": { amounts: ["streak"], texts: ["message"], viewer: true, details: [] },
  "twitch.sub.upgraded": { amounts: ["tier"], texts: [], viewer: true, details: ["kind"] },
  "twitch.pay_it_forward": { amounts: [], texts: [], viewer: true, details: [] },
  "twitch.bits_badge": { amounts: ["badge"], texts: ["message"], viewer: true, details: [] },
  "twitch.mod_anniversary": { amounts: ["months"], texts: [], viewer: true, details: [] },
  "twitch.shoutout.received": { amounts: ["viewers"], texts: [], viewer: true, details: [] },
  "twitch.channel.updated": { amounts: [], texts: [], viewer: false, details: ["titleChanged", "categoryChanged"] },
  "twitch.goal.begin": { amounts: [], texts: [], viewer: false, details: ["goalType"] },
  "twitch.goal.progress": { amounts: [], texts: [], viewer: false, details: ["goalType"] },
  "twitch.goal.end": { amounts: [], texts: [], viewer: false, details: ["goalType", "achieved"] },
  // Gap fixes 2026-12-22: Twitch's own rewards and Power-ups.
  "twitch.reward.builtin": { amounts: ["cost"], texts: ["input"], viewer: true, details: ["reward.type"] },
  "twitch.power_up": { amounts: ["bits"], texts: ["message"], viewer: true, details: ["kind"] },
  // Decision record 60: viewer points' big wins.
  "points.slots_jackpot": { amounts: ["won", "bet"], texts: [], viewer: true, details: [] },
  "points.big_heist": { amounts: ["won"], texts: [], viewer: true, details: [] },
  // S-O16: "Goal reached". {amount} is how far it got; a goal bar is picked by its name.
  "overlay.goal.reached": { amounts: ["amount"], texts: [], viewer: false, details: ["name", "counts"] },
} satisfies Record<string, EventShape>);

const EVERYTHING: EventShape = {
  amounts: ["amount", "bits", "count", "viewers", "months", "tier", "cost"],
  texts: ["message", "args", "input"],
  viewer: true,
  details: [],
};

/** What the rule's triggers offer together. No triggers: everything. */
export function shapeOf(triggers: readonly Trigger[]): EventShape {
  if (triggers.length === 0) return EVERYTHING;
  const shapes = triggers.map((t) => SHAPES[t.event] ?? EVERYTHING);
  const union = <T>(pick: (s: EventShape) => readonly T[]): T[] => [...new Set(shapes.flatMap(pick))];
  return { amounts: union((s) => s.amounts), texts: union((s) => s.texts), viewer: shapes.some((s) => s.viewer), details: union((s) => s.details) };
}

export type CheckKind =
  "live" | "role" | "amount" | "text" | "cooldown" | "chatActivity" | "field" | "timeOfDay" | "obsScene" | "firstChat" | "firstTimeChatter" | "group";

/** A group check: all, any or none of the checks in it. "None" is a "not" check round one check, or round "any" of several. */
export type GroupMode = "all" | "any" | "none";

export function groupOf(c: Condition): { mode: GroupMode; items: Condition[] } | null {
  if (c.kind === "all") return { mode: "all", items: c.conditions };
  if (c.kind === "any") return { mode: "any", items: c.conditions };
  if (c.kind === "not") return c.condition.kind === "any" ? { mode: "none", items: c.condition.conditions } : { mode: "none", items: [c.condition] };
  return null;
}

export function makeGroup(mode: GroupMode, items: Condition[]): Condition {
  if (mode === "all") return { kind: "all", conditions: items };
  if (mode === "any") return { kind: "any", conditions: items };
  const [one] = items;
  return items.length === 1 && one ? { kind: "not", condition: one } : { kind: "not", condition: { kind: "any", conditions: items } };
}

/** Groups inside groups go at most this deep in the editor. */
export const MAX_GROUP_DEPTH = 3;

/** Checks a "first" case (an alert's variation) cannot use: they depend on the moment, not the event. */
export const isMomentCheck = (c: Condition): boolean => momentCondition(c) !== null;

/** A check on one detail. The donation service starts as Ko-fi, since it is picked by name. */
export const fieldCheck = (field: string): Extract<Condition, { kind: "field" }> => ({ kind: "field", field, equals: field === "provider" ? "kofi" : "" });

const AMOUNT_START: Readonly<Record<AmountField, number>> = {
  amount: 10,
  bits: 100,
  count: 5,
  viewers: 5,
  months: 3,
  tier: 2,
  cost: 100,
  streak: 5,
  badge: 1000,
  won: 5000,
  bet: 100,
};

export function newCheck(kind: CheckKind, triggers: readonly Trigger[], start: { scene: string | null } = { scene: null }): Condition {
  const shape = shapeOf(triggers);
  switch (kind) {
    case "timeOfDay":
      return { kind: "timeOfDay", from: "18:00", to: "23:00" };
    case "obsScene":
      return { kind: "obsScene", scenes: start.scene ? [start.scene] : [], is: true };
    case "firstChat":
      return { kind: "firstChat" };
    case "firstTimeChatter":
      return { kind: "firstTimeChatter" };
    case "group":
      return { kind: "any", conditions: [] };
    case "live":
      return { kind: "live", when: "live" };
    case "role":
      return { kind: "role", anyOf: ["subscriber", "vip", "moderator"], minTier: null, ifFollowerUnknown: "deny" };
    case "amount": {
      const field = shape.amounts[0] ?? "amount";
      return { kind: "amount", field, min: AMOUNT_START[field], max: null, currency: field === "amount" ? "GBP" : null };
    }
    case "text":
      return { kind: "text", field: shape.texts[0] ?? "message", mode: "contains", value: "", caseSensitive: false };
    case "cooldown":
      return { kind: "cooldown", per: "rule", seconds: 60, key: null, bypass: [] };
    case "chatActivity":
      return { kind: "chatActivity", minMessages: 10, withinMinutes: 10 };
    case "field":
      return fieldCheck(shape.details[0] ?? "");
  }
}

export type GroupKind = "wait" | "parallel" | "random" | "set";

export function newGroup(kind: GroupKind): ActionNode {
  switch (kind) {
    case "wait":
      return { type: "wait", ms: 5000 };
    case "parallel":
      return { type: "parallel", branches: [EMPTY_SEQUENCE, EMPTY_SEQUENCE] };
    case "random":
      return {
        type: "random",
        choices: [
          { weight: 1, action: EMPTY_SEQUENCE },
          { weight: 1, action: EMPTY_SEQUENCE },
        ],
      };
    case "set":
      return { type: "set", name: "greeting", template: "" };
  }
}

/** What a new action starts with: enough to show its fields, with the first animation and scene there are. */
export function newAction(
  action: string,
  start: {
    animation: string | null;
    scene: string | null;
    sound?: string | null;
    viewer?: boolean;
    chat?: boolean;
    speed?: number;
    /** Decision record 63: the first room the Hue Bridge lists, and the first area or light Home Assistant lists. */
    hueTarget?: HueTarget | null;
    haTarget?: HaTarget | null;
  },
): ActionNode {
  const params: Record<string, unknown> = ((): Record<string, unknown> => {
    switch (action) {
      case "overlay.animation":
        return { animation: start.animation ?? "", lane: "effects", sound: { source: "animation", volume: 1 }, wait: true };
      case "overlay.animation.hide":
        return { animation: start.animation ?? "" };
      case "chat.send":
      case "chat.command-reply":
        return { text: "" };
      case "chat.next-message":
        return { messages: [""] };
      case "alerts.mute-sounds":
        return { to: "toggle" };
      case "alerts.sound-volume":
        return { category: "alerts", volume: 50 };
      case "alerts.hold":
      case "show.start":
      case "show.next":
      case "show.back":
      case "show.end":
      case "raid.welcome":
        return {};
      case "alerts.release":
        return { how: "catch-up" };
      case "obs.switch-scene":
        return { scene: start.scene ?? "" };
      case "obs.set-source-visible":
        return { scene: start.scene ?? "", source: "", visible: true };
      case "obs.set-muted":
        return { input: "", muted: true };
      case "counter.add":
      case "counter.subtract":
      case "counter.reset":
        return { counter: "" };
      case "counter.set":
        return { counter: "", value: 0 };
      case "counter.show":
        return { counter: "", to: "toggle" };
      case "wheel.spin":
        return { wheel: "" };
      // Decision 68: the giveaway to run is chosen; the raffle's pot and time are its own until changed.
      case "giveaway.run":
        return { giveaway: "" };
      case "giveaway.close":
      case "giveaway.draw":
      case "raffle.start":
        return {};
      case "overlay.countdown.start":
        return { countdown: "", seconds: 300 };
      case "overlay.emote-wall":
        return { to: "toggle" };
      case "overlay.widget.show":
        return { widget: "", to: "off" };
      case "rule.run":
        return { rule: "", wait: true };
      case "log":
        return { message: "", level: "info" };
      case "sound.play":
        return { sound: { source: "library", id: start.sound ?? "" }, volume: 1 };
      case "twitch.shoutout":
        return start.viewer === false ? { who: "channel", channel: "" } : { who: "viewer" };
      case "twitch.reward-done":
        return { status: "fulfilled" };
      case "twitch.shield-mode":
        return { to: "on" };
      case "chat.pin":
        // The message that started it, when a chat message can start the rule.
        return start.chat ? { message: "trigger", text: "" } : { message: "new", text: "" };
      // Decision record 38.
      case "twitch.set-title":
        return { title: "" };
      case "twitch.set-category":
        return { category: "" };
      case "twitch.marker":
        return { note: "" };
      default:
        // Decision record 38's OBS actions (obs-words.ts), and decision record 40's polls and predictions
        // (poll-words.ts) and Read aloud (read-aloud-words.ts).
        return (
          obsNewParams(action) ??
          pollNewParams(action) ??
          readAloudNewParams(action, start.speed ?? 1) ??
          musicNewParams(action) ??
          // Decision record 63 (lights-words.ts).
          lightsNewParams(action, start) ??
          webProgramNewParams(action) ??
          // Decision record 34 (discord-step-words.ts).
          discordNewParams(action) ??
          {}
        );
    }
  })();
  return { type: "action", action, params };
}

// ---------- what stops a save ----------

/** What "Run a command or another rule" lists: commands first (they are called by what viewers type), then the other rules. */
export function runnable(rules: readonly { id: string; name: string; kind: RuleKind }[], self: string | null): { id: string; name: string }[] {
  const others = rules.filter((r) => r.id !== self);
  return [...others.filter((r) => r.kind === "command"), ...others.filter((r) => r.kind !== "command")].map(({ id, name }) => ({ id, name }));
}

/** Something the editor can tell is not finished, and where. */
export interface DraftGap {
  where: "name" | "triggers" | "checks" | "actions";
  /** Index in its column (a trigger or a check), or the action's path. */
  index: number | null;
  path?: NodePath;
  text: string;
}

const VARIABLE = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** What is not finished in one check (or a check inside a group), or null. */
export function checkGap(c: Condition): string | null {
  switch (c.kind) {
    case "text":
      return c.value ? null : "Type the words to look for.";
    case "amount":
      if (c.min === null && c.max === null) return "Give a lowest amount, a highest, or both.";
      return c.min !== null && c.max !== null && c.min > c.max ? "The lowest amount is above the highest." : null;
    case "field":
      return c.field ? null : "Choose which detail of the event to look at.";
    case "role":
      return c.anyOf.length === 0 && (c.ownRoles?.length ?? 0) === 0 ? "Tick at least one kind of viewer, or pick one of your roles." : null;
    case "timeOfDay":
      if (!CLOCK.test(c.from) || !CLOCK.test(c.to)) return "Give both times on the 24-hour clock, such as 18:30.";
      return c.from === c.to ? "The time it starts and the time it ends must be different." : null;
    case "obsScene":
      return c.scenes.length === 0 || c.scenes.some((s) => !s.trim()) ? "Choose the OBS scene." : null;
    case "all":
    case "any":
    case "not": {
      const group = groupOf(c);
      if (!group || group.items.length === 0) return "Add a check to the group.";
      for (const item of group.items) {
        const inner = checkGap(item);
        if (inner) return inner;
      }
      return null;
    }
    default:
      return null;
  }
}

/** What is plainly not finished in an action's settings, or null. */
function actionGap(node: Extract<ActionNode, { type: "action" }>): string | null {
  const p = node.params;
  const blank = (v: unknown): boolean => typeof v !== "string" || !v.trim();
  switch (node.action) {
    case "obs.switch-scene":
      return blank(p.scene) ? "Choose the OBS scene to switch to." : null;
    case "overlay.widget.show":
      return blank(p.widget) ? "Choose what to show or hide." : null;
    case "twitch.shoutout":
      return p.who === "channel" && blank(p.channel) ? "Type the channel to shout out." : null;
    case "chat.pin":
      return p.message === "new" && blank(p.text) ? "Type the message to send and pin." : null;
    // Decision record 38.
    case "twitch.set-title":
      return blank(p.title) ? "Type the new stream title." : null;
    case "twitch.set-category":
      return blank(p.category) ? "Type the category to change to." : null;
    case "sound.play": {
      const sound = typeof p.sound === "object" && p.sound !== null ? (p.sound as { id?: unknown; asset?: unknown }) : {};
      return blank(sound.id) && blank(sound.asset) ? "Choose the sound to play." : null;
    }
    default:
      return (
        obsActionGap(node) ??
        pollActionGap(node) ??
        readAloudActionGap(node) ??
        musicActionGap(node) ??
        lightsActionGap(node) ??
        webProgramActionGap(node) ??
        discordActionGap(node)
      );
  }
}
const COMMAND = /^!?[A-Za-z0-9_]{1,50}$/;

/** What is plainly not finished. The Core checks the rest (and every action's settings) when it saves. */
export function draftGaps(draft: RuleDraft): DraftGap[] {
  const gaps: DraftGap[] = [];
  if (!draft.name.trim()) gaps.push({ where: "name", index: null, text: "Give the rule a name." });
  if (draft.triggers.length === 0) gaps.push({ where: "triggers", index: null, text: "Add a trigger to say what starts the rule." });
  draft.triggers.forEach((t, i) => {
    if (t.event === "chat.command" && !COMMAND.test(t.command?.name ?? ""))
      gaps.push({ where: "triggers", index: i, text: "Type the command viewers use, such as !hello." });
  });
  if (draft.triggers.filter((t) => t.event === "timer.fired").length > 1)
    gaps.push({ where: "triggers", index: null, text: "A rule can have only one timer." });
  draft.checks.forEach((c, i) => {
    const text = checkGap(c);
    if (text) gaps.push({ where: "checks", index: i, text });
  });
  const walk = (node: ActionNode, path: NodePath): void => {
    if (node.type === "set" && !VARIABLE.test(node.name))
      gaps.push({ where: "actions", index: null, path, text: "A text name starts with a letter and has only letters, digits or _." });
    if (node.type === "first")
      for (const c of node.cases.flatMap((x) => x.when)) {
        const text = checkGap(c);
        if (text) gaps.push({ where: "actions", index: null, path, text });
      }
    if (node.type === "action") {
      const text = actionGap(node);
      if (text) gaps.push({ where: "actions", index: null, path, text });
    }
    for (const inner of innerLists(node, path)) {
      if (inner.list === path) {
        if (node.type === "sequence") node.steps.forEach((s, i) => walk(s, [...path, "steps", i]));
      } else {
        const child = getIn(draft.actions, inner.list) as ActionNode | null | undefined;
        if (child) walk(child, inner.list);
      }
    }
  };
  walk(draft.actions, []);
  if (countNodes(actionsOf(draft)) > RULE_LIMITS.maxActionNodes)
    gaps.push({ where: "actions", index: null, text: `A rule can have at most ${RULE_LIMITS.maxActionNodes} steps.` });
  return gaps;
}

/**
 * Where a message from the Core is about, so it shows next to that part: "This rule is not valid:
 * trigger 1, command name: …" is the first trigger. Null: the top of the editor.
 */
export function problemTarget(message: string): { where: "triggers" | "checks" | "actions" | "name"; index: number | null } | null {
  const place = /^(?:This rule is not valid: )?([^:]+): /.exec(message)?.[1] ?? "";
  const trigger = /^trigger (\d+)/.exec(place);
  if (trigger) return { where: "triggers", index: Number(trigger[1]) - 1 };
  if (place === "triggers") return { where: "triggers", index: null };
  const check = /^check (\d+)/.exec(place);
  if (check) return { where: "checks", index: Number(check[1]) - 1 };
  if (place === "an action") return { where: "actions", index: null };
  if (place === "name") return { where: "name", index: null };
  return null;
}

// ---------- the test (S-17 "Test this rule") ----------

const CURRENCY_SIGNS: Readonly<Record<string, string>> = { "£": "GBP", $: "USD", "€": "EUR" };

/** "£15.00" -> 15 in GBP; "100" -> 100; "" -> nothing; anything else -> an error in plain words. */
export function readSampleAmount(text: string): { ok: true; amount?: number; currency?: string } | { ok: false; error: string } {
  const t = text.trim();
  if (!t) return { ok: true };
  const match = /^([£$€])?\s*(\d{1,7}(?:[.,]\d{1,2})?)\s*([A-Za-z]{3})?$/.exec(t);
  if (!match) return { ok: false, error: "Type an amount such as 15 or £15.00." };
  const amount = Number((match[2] ?? "0").replace(",", "."));
  const currency = match[3]?.toUpperCase() ?? (match[1] ? CURRENCY_SIGNS[match[1]] : undefined);
  return { ok: true, amount, ...(currency ? { currency } : {}) };
}

/** S-17 Duplicate: "Big Ko-fi donation 2", or the next number not taken ("Raid welcome 3"). */
export function copyRuleName(name: string, taken: ReadonlySet<string>): string {
  const match = /^(.*?)\s(\d+)$/.exec(name.trim());
  const stem = (match ? match[1] : name.trim()) || "Rule";
  for (let n = match ? Number(match[2]) + 1 : 2; ; n++) {
    const candidate = `${stem.slice(0, RULE_LIMITS.maxNameLength - String(n).length - 1)} ${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
