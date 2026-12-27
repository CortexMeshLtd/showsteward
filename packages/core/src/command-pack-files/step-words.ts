/**
 * What the steps in a file from somebody else do, in a few words, for the question before it comes in: a command
 * pack's (pack-files.ts), one line for each command, and a set-up file's (app-pages), one list for the whole file.
 */
import { actionStepsOf, needsLook, RUN_PROGRAM_ACTION, type ActionNode } from "@showsteward/protocol";
import { harmlessness, reachOf } from "../assistants/index.js";
import { COMMAND_REPLY_ACTION } from "../commands/index.js";
import { ANIMATION_ACTION_NAME, ANIMATION_HIDE_ACTION_NAME } from "../overlay/index.js";

type ActionStep = Extract<ActionNode, { type: "action" }>;

/** Names for what a step only has an id for. */
export interface StepNames {
  /** An animation's name, or null when it isn't known. */
  animation(id: unknown): string | null;
  /** An action's own name in the rule editor. */
  label(action: string): string | null;
}

export const quoted = (value: unknown, max = 60): string => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return `"${text.length > max ? `${text.slice(0, max - 1)}…` : text}"`;
};

/** "switch OBS to the scene "Ending"", 'say "Thanks {user}" in chat'. */
export function stepWords(step: ActionStep, names: StepNames): string {
  const p = step.params;
  if (step.action === ANIMATION_ACTION_NAME) return `play ${quoted(names.animation(p.animation) ?? "an animation")}`;
  if (step.action === ANIMATION_HIDE_ACTION_NAME) return `hide ${quoted(names.animation(p.animation) ?? "an animation")}`;
  if (step.action === COMMAND_REPLY_ACTION || step.action === "chat.send") return `say ${quoted(p.text)} in chat`;
  if (step.action === RUN_PROGRAM_ACTION) return "run a program, once you have chosen it on this computer";
  if (step.action === "rule.run") return "run another of your rules";
  const reach = reachOf(step.action).does(p);
  if (reach) return reach;
  const label = names.label(step.action) ?? step.action;
  return label.charAt(0).toLowerCase() + label.slice(1);
}

/** Whether a step reaches further than the overlay, sounds, chat and counters. A rule it runs could do anything, so that counts. */
export const reachesFurther = (action: string): boolean => reachOf(action).needs !== "nothing" || action === "rule.run";

/** Where a step goes in a list, the riskiest first. */
export const riskPlace = (action: string): number => (reachOf(action).needs === "always" ? -1 : harmlessness(action));

/** Does nothing until the streamer has looked at it, or has chosen its program here. */
export const waitsForYou = (step: ActionStep): boolean => needsLook(step.params) || step.action === RUN_PROGRAM_ACTION;

/** The most lines a set-up file's list has; what is over that is counted. */
export const FAR_STEPS_SHOWN = 12;

export interface FarSteps {
  /** Each different thing they do beyond the overlay, sounds, chat and counters, once: those that wait first, then the riskiest. */
  readonly does: string[];
  /** How many more there are than `does` has room for. */
  readonly more: number;
  /** How many of the steps do nothing until the streamer has looked at them. */
  readonly waiting: number;
}

/**
 * What all the steps of a set-up do beyond the overlay, sounds, chat and counters. Every kind of step is named before
 * any kind is named twice, so a long run of one can't push another out of sight. Running one of the file's own rules
 * isn't in it: what that rule does is.
 */
export function farSteps(trees: readonly ActionNode[], names: StepNames): FarSteps {
  const steps = trees.flatMap(actionStepsOf).filter((s) => s.action !== "rule.run" && (reachesFurther(s.action) || waitsForYou(s)));
  const place = (s: ActionStep): number => (waitsForYou(s) ? -2 : riskPlace(s.action));
  const kinds = new Set<string>();
  const first: string[] = [];
  const rest: string[] = [];
  for (const step of [...steps].sort((a, b) => place(a) - place(b))) {
    const said = stepWords(step, names);
    (kinds.has(step.action) ? rest : first).push(said.length > 200 ? `${said.slice(0, 199)}…` : said);
    kinds.add(step.action);
  }
  const all = [...new Set([...first, ...rest])];
  return {
    does: all.slice(0, FAR_STEPS_SHOWN).map((w) => w.charAt(0).toUpperCase() + w.slice(1)),
    more: Math.max(0, all.length - FAR_STEPS_SHOWN),
    waiting: steps.filter(waitsForYou).length,
  };
}
