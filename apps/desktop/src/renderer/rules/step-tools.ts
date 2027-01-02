/**
 * What the step list's ⋯ menu, its Add menus and the add menus' search need (decision 62: UX-058,
 * UX-120, UX-122), kept apart from the components so they can be tested without a page:
 *
 *   - the copied step, shared by every step list in the window (a step copied in a command can be
 *     pasted into a rule);
 *   - every step's place in a tree, and finding one step again after the tree changed (the open
 *     step stays open when steps move round it);
 *   - the add menus' filter and their "Recently used" list;
 *   - what each variable a rule's message can use is filled in with, for the Insert chips.
 */
import type { ActionNode } from "@showsteward/protocol";
import type { NodePath } from "./rule-form.js";

// ---------- the copied step ----------

/** A step that was copied with its ⋯ menu, and what its row said then ("Lower the music"). */
export interface CopiedStep {
  node: ActionNode;
  title: string;
}

let copied: CopiedStep | null = null;
const listeners = new Set<() => void>();

/** Keeps its own copy, so later changes to the step it came from do not change what is pasted. */
export function copyStep(node: ActionNode, title: string): void {
  copied = { node: structuredClone(node), title };
  for (const tell of listeners) tell();
}

export const copiedStep = (): CopiedStep | null => copied;

export function onCopiedStep(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** A fresh copy each time, so two pastes are two steps and never the same object. */
export const pasteable = (step: CopiedStep): ActionNode => structuredClone(step.node);

// ---------- places in the tree ----------

/** The step lists inside a step: a group's branches, choices and cases (the same lists GroupLists draws). */
function childLists(node: ActionNode, path: NodePath): NodePath[] {
  switch (node.type) {
    case "parallel":
      return node.branches.map((_, i) => [...path, "branches", i]);
    case "random":
      return node.choices.map((_, i) => [...path, "choices", i, "action"]);
    case "first":
      return [...node.cases.map((_, i): NodePath => [...path, "cases", i, "action"]), ...(node.otherwise ? [[...path, "otherwise"] as NodePath] : [])];
    default:
      return [];
  }
}

function nodeAt(tree: ActionNode, path: NodePath): ActionNode | null {
  let at: unknown = tree;
  for (const part of path) {
    if (at === null || typeof at !== "object") return null;
    at = (at as Record<string | number, unknown>)[part];
  }
  return at && typeof at === "object" ? (at as ActionNode) : null;
}

/** Every step in the tree with its path, outer steps first. A list that is one step on its own is that step. */
export function everyStep(tree: ActionNode): { node: ActionNode; path: NodePath }[] {
  const out: { node: ActionNode; path: NodePath }[] = [];
  const list = (path: NodePath): void => {
    const node = nodeAt(tree, path);
    if (!node) return;
    if (node.type === "sequence") node.steps.forEach((_, i) => step([...path, "steps", i]));
    else step(path);
  };
  const step = (path: NodePath): void => {
    const node = nodeAt(tree, path);
    if (!node) return;
    out.push({ node, path });
    for (const inner of childLists(node, path)) list(inner);
  };
  list([]);
  return out;
}

/**
 * Where `node` (this very object) is in `tree`, or null. A change to the tree copies only what is
 * on the way to the change, so a step that was not changed is the same object afterwards: this finds
 * the open step again after steps were moved, added or removed round it.
 */
export function findStep(tree: ActionNode, node: ActionNode): NodePath | null {
  return everyStep(tree).find((s) => s.node === node)?.path ?? null;
}

/** Whether a step list is still there: the top list always is; a branch goes with its group. */
export function listExists(tree: ActionNode, list: NodePath): boolean {
  return list.length === 0 || nodeAt(tree, list) !== null;
}

/**
 * A name for each step of one list, so an Undo can say which steps one goes back between (shell/put-back.ts): a step has no
 * id of its own, and every change to one makes a new object.
 */
export interface StepNames {
  /**
   * The names of the list's steps as it is drawn, in order. Given every drawing of it: a step that is a new object now, where
   * an old one was, is that one changed. One taken out has its own name again when it is put back.
   */
  follow(steps: readonly ActionNode[]): readonly string[];
}

export function createStepNames(): StepNames {
  const known = new WeakMap<ActionNode, string>();
  let last: readonly string[] = [];
  let made = 0;
  return {
    follow(steps) {
      const names = steps.map((step) => known.get(step));
      steps.forEach((step, i) => {
        if (names[i] !== undefined) return;
        const before = i === 0 ? -1 : last.indexOf(names[i - 1]!);
        const was = i > 0 && before < 0 ? undefined : last[before + 1];
        const name = was !== undefined && !names.includes(was) ? was : `step-${++made}`;
        names[i] = name;
        known.set(step, name);
      });
      last = names as string[];
      return last;
    },
  };
}

// ---------- the add menus' search and recently used ----------

/** The entries a search leaves: those whose words, or whose group's heading, hold what was typed. Case is ignored. */
export function matches(query: string, label: string, heading: string | null): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return label.toLowerCase().includes(q) || (heading ?? "").toLowerCase().includes(q);
}

/** At most this many in "Recently used". */
export const RECENT_MAX = 5;
const RECENT_KEY = "showsteward.rule-menu.recent";

/** Which add menu: "action", "trigger" or "check" (menu ids start with it: "action-l:", "check-s:…~case0"). */
export const menuKind = (menuId: string): string => menuId.split("-")[0] ?? menuId;

/** The recently chosen entries of each kind of menu, newest first, from what was stored (anything unreadable is none). */
export function readRecent(raw: string | null): Record<string, string[]> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [kind, list] of Object.entries(parsed as Record<string, unknown>))
      if (Array.isArray(list)) out[kind] = list.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX);
    return out;
  } catch {
    return {};
  }
}

/** The list after `label` was chosen: it goes first, once. */
export const withRecent = (list: readonly string[], label: string): string[] => [label, ...list.filter((x) => x !== label)].slice(0, RECENT_MAX);

export function loadRecent(kind: string): string[] {
  try {
    return readRecent(window.localStorage.getItem(RECENT_KEY))[kind] ?? [];
  } catch {
    return [];
  }
}

export function saveRecent(kind: string, label: string): string[] {
  try {
    const all = readRecent(window.localStorage.getItem(RECENT_KEY));
    const next = withRecent(all[kind] ?? [], label);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify({ ...all, [kind]: next }));
    return next;
  } catch {
    // Not kept on this computer: the menu still works, without the list.
    return withRecent([], label);
  }
}

// ---------- a chance's meaning ----------

/** "2 in 3": how often a choice of a random pick is chosen, from its chance and the others'. */
export function chanceWords(weight: number, weights: readonly number[]): string {
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (weight <= 0 || total <= 0) return "never";
  if (weight >= total) return "always";
  return `${weight.toLocaleString("en-GB")} in ${total.toLocaleString("en-GB")}`;
}

// ---------- what a variable is filled in with ----------

const VARIABLE_HELP: Readonly<Record<string, string>> = {
  user: "Who set it off",
  amount: "How much, with its currency sign",
  currency: "The currency of the amount",
  message: "Their message",
  service: "Which service it came from",
  charity: "The charity, for a charity donation",
  tier: "The sub tier",
  joined: "When they joined",
  items: "What was bought",
  bits: "How many bits",
  months: "How many months",
  count: "How many",
  viewers: "How many viewers came",
  reward: "The reward's name",
  cost: "What the reward cost",
  input: "What they typed",
  args: "Whatever they typed after the command",
  "1": "The first word typed after the command",
  "2": "The second word typed after the command",
  result: "Where the wheel landed",
  wheel: "The wheel's name",
  // Decision 68.
  giveaway: "The giveaway's name",
  prize: "The prize",
  place: "Which winner it is: 1 for the first",
  // Decision record 55: the running order's triggers.
  show: "The show's name",
  part: "The part's name",
  summary: "What happened while alerts were held",
  names: "Who it was",
  total: "How many in all",
  streak: "How many streams in a row",
  gifter: "Who gifted first",
  recipient: "Who they gifted to",
  badge: "The bits badge they reached",
  won: "How many points were won",
  bet: "How many points were bet",
  crew: "Who joined the heist",
  winners: "Who came back with points",
  title: "The stream title",
  category: "The category",
  old_title: "The title before",
  old_category: "The category before",
  goal: "The goal's words",
  current: "How far the goal has got",
  target: "What the goal is aiming for",
  ad_left: "Seconds until the ad break",
  ad_in: "When the ad break starts",
  ad_length: "How long the ad break is",
  clip_url: "The link to the clip an earlier step made",
  // Decision record 63.
  reply: "What the web request before it answered",
  next_stream: "When your next stream is, from your Twitch schedule",
};

/** One Insert chip: the token to put in, and what it is filled in with. */
export const variableChip = (name: string): { token: string; help: string } => ({
  token: `{${name}}`,
  help: VARIABLE_HELP[name] ?? "Filled in when it runs",
});
