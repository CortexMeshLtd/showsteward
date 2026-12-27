/**
 * What a show does to the stream, read before it runs: every step in it, and what its first part leaves the title,
 * the category or a microphone at. The "Go live?" question (shows.ts) and the pre-show check both ask here.
 *
 * A rule that a part runs is followed. One with conditions, or switched off, may do nothing, so it is never counted on.
 */
import { actionChildren, type ActionNode, type Rule, type Show } from "@showsteward/protocol";

export type RuleOf = (id: string) => (Pick<Rule, "actions"> & Partial<Pick<Rule, "enabled" | "conditions">>) | undefined;

export interface Step {
  action: string;
  params: Record<string, unknown>;
}

/** The rule a step runs; undefined: none, switched off, or one that is already running. */
function ruleOf(step: Step, rule: RuleOf, above: readonly string[]): { id: string; runs: NonNullable<ReturnType<RuleOf>> } | undefined {
  const id = step.params.rule;
  if (step.action !== "rule.run" || typeof id !== "string" || above.includes(id)) return undefined;
  const runs = rule(id);
  return runs && runs.enabled !== false ? { id, runs } : undefined;
}

function stepsIn(node: ActionNode, rule: RuleOf, above: readonly string[]): Step[] {
  if (node.type !== "action") return actionChildren(node).flatMap((child) => stepsIn(child, rule, above));
  const target = ruleOf(node, rule, above);
  return target ? stepsIn(target.runs.actions, rule, [...above, target.id]) : [{ action: node.action, params: node.params }];
}

/** Every action in a show, those that are only done sometimes too. */
export const stepsOf = (show: Pick<Show, "parts"> | null | undefined, rule: RuleOf): Step[] =>
  (show?.parts ?? []).flatMap((part) => part.things.flatMap((thing) => stepsIn(thing.action, rule, [])));

/** What a step sets; undefined: it sets something else. */
type Read<T> = (step: Step) => T | undefined;

/** All that it can leave it at, whichever way it goes; null: it may leave it as it is. */
function left<T>(node: ActionNode, read: Read<T>, rule: RuleOf, above: readonly string[]): T[] | null {
  const of = (child: ActionNode): T[] | null => left(child, read, rule, above);
  const whichever = (nodes: ActionNode[]): T[] | null => {
    const all = nodes.map(of);
    return all.length > 0 && all.every((one) => one !== null) ? all.flat() : null;
  };
  switch (node.type) {
    case "action": {
      const target = ruleOf(node, rule, above);
      if (target) return target.runs.conditions?.length ? null : left(target.runs.actions, read, rule, [...above, target.id]);
      const value = read(node);
      return value === undefined ? null : [value];
    }
    case "sequence":
    case "parallel":
      return (
        actionChildren(node)
          .map(of)
          .findLast((one) => one !== null) ?? null
      );
    case "random":
      return whichever(actionChildren(node));
    case "first":
      return node.otherwise ? whichever(actionChildren(node)) : null;
    default:
      return null;
  }
}

/** Words that are only known when they are used, such as "Day {counter.days}". */
export const hasVariable = (text: string): boolean => /[{}]/.test(text);

const words = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined);
const title: Read<string> = ({ action, params }) => (action === "twitch.set-title" ? words(params.title) : undefined);
const category: Read<string> = ({ action, params }) => (action === "twitch.set-category" || action === "twitch.set-title" ? words(params.category) : undefined);

export interface FirstPart {
  name: string;
  /** The scene it switches to first; null: none, or one only known when it starts. */
  scene: string | null;
  /** What it can leave them at, with variables as they are written; null: it may leave them as they are. */
  titles: string[] | null;
  categories: string[] | null;
  /** The same for anything else a step sets. */
  leaves<T>(read: Read<T>): T[] | null;
}

export function firstPart(show: Pick<Show, "parts"> | null | undefined, rule: RuleOf): FirstPart | null {
  const part = show?.parts[0];
  if (!part) return null;
  const all: ActionNode = { type: "sequence", steps: part.things.map((thing) => thing.action), stopOnError: false };
  const leaves = <T>(read: Read<T>): T[] | null => left(all, read, rule, []);
  const scene = stepsIn(all, rule, []).find((step) => step.action === "obs.switch-scene")?.params.scene;
  return {
    name: part.name,
    scene: typeof scene !== "string" || scene === "" || hasVariable(scene) ? null : scene,
    titles: leaves(title),
    categories: leaves(category),
    leaves,
  };
}

/** The one thing they all say; null when they differ, or it is only known later. */
export const fixedWords = (values: readonly string[] | null): string | null =>
  values !== null && new Set(values).size === 1 && !hasVariable(values[0]!) ? values[0]! : null;
