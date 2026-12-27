/**
 * What uses an asset, from the rule store: any action anywhere in a rule (an alert's sound, a
 * command's animation sound, a later "play a sound" action) whose params name an asset as
 * `{ asset: "<id>" }`, at any depth. Alerts are rules of kind "alert" (decision record 4), so this
 * covers S-10's "Choose a file…" sounds.
 */
import type { Show } from "@showsteward/protocol";
import type { ActionNode, Rule } from "../engine/index.js";
import type { AssetUseOf, AssetUsageSource } from "./store.js";

const MAX_DEPTH = 12;

const WHERE: Readonly<Record<Rule["kind"], AssetUseOf["where"]>> = {
  alert: "alert",
  command: "command",
  timer: "timer",
  reward: "reward",
  custom: "rule",
};

function assetsInParams(value: unknown, found: Set<string>, depth = 0): void {
  if (depth > MAX_DEPTH || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) assetsInParams(item, found, depth + 1);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === "asset" && typeof child === "string") found.add(child);
    else assetsInParams(child, found, depth + 1);
  }
}

/** The asset ids anywhere in some settings, however deep. */
export function assetsIn(value: unknown): Set<string> {
  const found = new Set<string>();
  assetsInParams(value, found);
  found.delete("");
  return found;
}

function assetsInNode(node: ActionNode, found: Set<string>, depth = 0): void {
  if (depth > MAX_DEPTH) return;
  switch (node.type) {
    case "action":
      assetsInParams(node.params, found);
      return;
    case "sequence":
      for (const step of node.steps) assetsInNode(step, found, depth + 1);
      return;
    case "parallel":
      for (const branch of node.branches) assetsInNode(branch, found, depth + 1);
      return;
    case "random":
      for (const choice of node.choices) assetsInNode(choice.action, found, depth + 1);
      return;
    case "first":
      for (const c of node.cases) assetsInNode(c.action, found, depth + 1);
      if (node.otherwise) assetsInNode(node.otherwise, found, depth + 1);
      return;
    default:
      return;
  }
}

/** A usage source over the rules the store holds now. */
export function ruleAssetUsage(rules: () => readonly Rule[]): AssetUsageSource {
  return () => {
    const uses: AssetUseOf[] = [];
    for (const rule of rules()) {
      const found = new Set<string>();
      assetsInNode(rule.actions, found);
      for (const asset of found) uses.push({ asset, where: WHERE[rule.kind], id: rule.id, name: rule.name });
    }
    return uses;
  };
}

/** A usage source over the running orders: what their parts play or show (S-38). */
export function showAssetUsage(shows: () => readonly Show[]): AssetUsageSource {
  return () =>
    shows().flatMap((show) => {
      const found = new Set<string>();
      for (const part of show.parts) for (const thing of part.things) assetsInNode(thing.action, found);
      return [...found].map((asset): AssetUseOf => ({ asset, where: "show", id: show.id, name: show.name }));
    });
}
