/**
 * Steps that come from somewhere else need a look (lesson 110; the fifth review, WEB5-1 and HA5-2).
 *
 * A step that reaches outside ShowSteward by itself (a web request to any address, a Home Assistant
 * action, a post to Discord) and came from a set-up file, a rule file or an AI assistant does nothing until the streamer
 * has looked at it on this PC. It carries `needsLook: true` in its params:
 *
 * - `withoutThisComputer` (web-and-programs.ts) marks every step LOOK_FIRST_ACTIONS holds that travels, so a
 *   set-up file, a rule file and an assistant's "Import rules" all bring them held.
 * - The assistants' rule guard marks every such step an assistant adds or changes (`holdChanged`).
 * - The engine runs no step marked so: it fails with NEEDS_LOOK_PROBLEM, which the rule editor and the
 *   rules list show as "needs a look" (core engine/actions.ts). That check is for any action, so a step
 *   held by anything is held everywhere.
 * - The rule editor, a command's steps and a running order's part show NEEDS_LOOK_TITLE and
 *   NEEDS_LOOK_TEXT above the step's fields, with "Use this step", which takes the mark off. Only a
 *   window can do that: it saves the rule with the mark gone.
 *
 * To hold another action this way, add it to LOOK_FIRST_ACTIONS. Nothing else is needed.
 */
import { DISCORD_ACTION } from "./discord.js";
import { HA_ACTION } from "./lights.js";
import { onAnotherComputer } from "./network-path.js";
import type { ActionNode } from "./rules.js";

/** The params key that holds a step until the streamer has looked at it. */
export const NEEDS_LOOK_PARAM = "needsLook";

/**
 * The actions held when they come from somewhere else, and which of their steps. A Web request
 * (decision record 63) is held whatever it sends. A Home Assistant step is held when it can reach
 * beyond the lights: a scene, a script or an action could unlock a door; a lights step comes in as it
 * is (HA5-2). A Discord post is held whatever it says: it reaches everybody in the streamer's server, off
 * stream too, and stays there. Show a file in OBS is held when the file is on another computer, as Windows
 * signs in to whichever one is named. A Run a program step is held another way: it loses its program, and
 * runs only one chosen here. Every other action stays on the overlay, in chat, in OBS or on the streamer's
 * own channel, so it comes in as it is, and the question before an import names it.
 */
export const LOOK_FIRST_ACTIONS: Readonly<Record<string, (params: Readonly<Record<string, unknown>>) => boolean>> = {
  "web.request": () => true,
  // A step with no "what" is a lights step (its default).
  [HA_ACTION]: (params) => params.what !== undefined && params.what !== "lights",
  [DISCORD_ACTION]: () => true,
  "obs.set-file": (params) => typeof params.file === "string" && onAnotherComputer(params.file.trim()),
};

/** Whether this step is one held when it comes from somewhere else. */
const looksFirst = (step: ActionStep): boolean => Object.hasOwn(LOOK_FIRST_ACTIONS, step.action) && LOOK_FIRST_ACTIONS[step.action]!(step.params);

/** Above a held step's fields, and on the button that takes the mark off. */
export const NEEDS_LOOK_TITLE = "This step came from a file or an AI assistant";
export const NEEDS_LOOK_TEXT = "It does nothing until you have checked what it does. Check it below, then use it.";
export const NEEDS_LOOK_USE = "Use this step";

/** What the rule editor, the rules list and Test this rule say about a step that needs a look. */
export const NEEDS_LOOK_PROBLEM =
  "This step came from a file or an AI assistant, so it does nothing until you check it: open it in the rule editor and press Use this step.";

type ActionStep = Extract<ActionNode, { type: "action" }>;

/**
 * Home Assistant's first mark (7b5dd0e5, before the two were one): `confirmed: false` on its step. A
 * step saved with it reads as held, and Use this step takes it off with the new mark.
 */
const OLD_HA_MARK = "confirmed";

/** True for a step held until the streamer has looked at it. */
export const needsLook = (params: Readonly<Record<string, unknown>>): boolean => params[NEEDS_LOOK_PARAM] === true || params[OLD_HA_MARK] === false;

/** The step's params with the mark taken off: "Use this step". */
export function lookedAt(params: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const { [NEEDS_LOOK_PARAM]: _mark, [OLD_HA_MARK]: _old, ...rest } = params;
  return rest;
}

/** The same tree with `change` applied to every action in it. */
export function mapActionSteps(node: ActionNode, change: (step: ActionStep) => ActionNode): ActionNode {
  switch (node.type) {
    case "action":
      return change(node);
    case "sequence":
      return { ...node, steps: node.steps.map((s) => mapActionSteps(s, change)) };
    case "parallel":
      return { ...node, branches: node.branches.map((s) => mapActionSteps(s, change)) };
    case "random":
      return { ...node, choices: node.choices.map((c) => ({ ...c, action: mapActionSteps(c.action, change) })) };
    case "first":
      return {
        ...node,
        cases: node.cases.map((c) => ({ ...c, action: mapActionSteps(c.action, change) })),
        otherwise: node.otherwise ? mapActionSteps(node.otherwise, change) : null,
      };
    default:
      return node;
  }
}

/** Every action in a tree, in order. */
export function actionStepsOf(node: ActionNode): ActionStep[] {
  const out: ActionStep[] = [];
  mapActionSteps(node, (step) => {
    out.push(step);
    return step;
  });
  return out;
}

/** A step held until it is looked at. */
export const holdStep = (step: ActionStep): ActionStep => (needsLook(step.params) ? step : { ...step, params: { ...step.params, [NEEDS_LOOK_PARAM]: true } });

/** Every step LOOK_FIRST_ACTIONS holds in a tree, held: for a tree that came from somewhere else. */
export const holdArriving = (node: ActionNode): ActionNode => mapActionSteps(node, (step) => (looksFirst(step) ? holdStep(step) : step));

/** A step's params without the mark, written the same way whatever their order, to tell whether two steps do the same. */
function sameKey(step: ActionStep): string {
  const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.keys(value)
        .filter((k) => k !== NEEDS_LOOK_PARAM && k !== OLD_HA_MARK)
        .sort()
        .map((k) => [k, sorted((value as Record<string, unknown>)[k])]),
    );
  };
  return `${step.action}\u0000${JSON.stringify(sorted(step.params))}`;
}

/**
 * For an assistant's change to a rule: every step LOOK_FIRST_ACTIONS holds in `next` is held, unless the
 * rule already had the very same step, looked at. So an assistant can leave the streamer's own steps
 * as they are, but can't add one, change one, or take the mark off one.
 */
export function holdChanged(next: ActionNode, before: ActionNode | null): ActionNode {
  const looked = new Set((before ? actionStepsOf(before) : []).filter((s) => looksFirst(s) && !needsLook(s.params)).map(sameKey));
  return mapActionSteps(next, (step) => (looksFirst(step) && !looked.has(sameKey(step)) ? holdStep(step) : step));
}
