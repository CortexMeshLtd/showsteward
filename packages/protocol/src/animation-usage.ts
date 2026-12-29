/**
 * Who uses an animation, and how well it fits them (mock-ups S-A01 and S-A05 "Used by", S-A10's
 * warning "A follow has no amount or message, so those chips would be left blank there", S-A11's
 * "Now uses" lists and "Amount would not be shown").
 *
 * Alerts, chat commands, channel rewards and timed messages are all rules (decision record 4); a
 * rule plays an animation with an "overlay.animation" action, anywhere in its action tree (an
 * alert's variations are cases of a "first" node). An alert's step names what it is for, not an animation, so what it
 * plays with the theme on stream is asked for (`playing`, decision 92). Pure: give it the rules and, for the fit, the
 * animation's catalogue entry (BUILT_IN_ANIMATIONS, or catalogueEntryFor a document).
 */
import { z } from "zod";
import { ALERT_TYPES } from "./alerts.js";
import { animationTextVariables, COUNTDOWN_VARIABLE } from "./animation.js";
import { takesTitle, type BuiltInAnimation } from "./animation-catalogue.js";
import { AD_BREAK_SOON_EVENT, actionChildren, type ActionNode, type Rule, type RuleKind } from "./rules.js";

/** The Core's action that plays an animation (packages/core/src/overlay/animation.ts). */
export const PLAY_ANIMATION_ACTION = "overlay.animation";

export const ANIMATION_USER_KINDS = ["alert", "command", "reward", "timer", "rule"] as const;
export type AnimationUserKind = (typeof ANIMATION_USER_KINDS)[number];

const WHERE: Readonly<Record<RuleKind, AnimationUserKind>> = { alert: "alert", command: "command", reward: "reward", timer: "timer", custom: "rule" };

/**
 * The variables a chat command's run offers, the same as the Core's COMMAND_PLACEHOLDERS
 * (packages/core/src/commands/definitions.ts); the Core passes its own list where it can.
 */
export const COMMAND_VARIABLES: readonly string[] = [
  "user",
  "login",
  "input",
  "count",
  "game",
  "uptime",
  "args",
  "command",
  "commands",
  "next_stream",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
];

/** What an ad break gives (decision records 48 and 49). */
const AD_VARIABLES: Readonly<Record<string, readonly string[]>> = {
  [AD_BREAK_SOON_EVENT]: [COUNTDOWN_VARIABLE, "ad_in", "ad_length"],
  "twitch.ad_break.started": [COUNTDOWN_VARIABLE, "ad_length"],
  "twitch.ad_break.ended": ["ad_length"],
};

/** Things a viewer expects to see that an animation can leave out (S-A11). */
export const SHOWN_VALUES = ["amount", "message"] as const;
export type ShownValue = (typeof SHOWN_VALUES)[number];
/** {amount} is "bits, subs gifted or money, depending on the alert" (S-10): any of these shows it. */
const AMOUNT_VARIABLES = ["amount", "bits", "count"];

/** One rule playing one animation. */
export interface AnimationUse {
  readonly where: AnimationUserKind;
  /** The rule's id (an alert's id is its rule's). */
  readonly id: string;
  readonly name: string;
  readonly animation: string;
}

/** How an animation would fit a rule. */
export interface AnimationFit {
  /** Variables its words use that the rule's events do not give: shown blank there (S-A10). */
  readonly blank: string[];
  /** What the rule's events give that it does not show (S-A11 "Amount would not be shown"). */
  readonly notShown: ShownValue[];
}

/** An alert, command, reward or other rule, what it plays now, and how the animation asked about would fit it. */
export interface AnimationRuleFit {
  readonly where: AnimationUserKind;
  readonly id: string;
  readonly name: string;
  /** Animations it plays now, in action order (S-A11 "Now uses"); empty for none. */
  readonly uses: string[];
  /** Null when what the rule's events give is not known (a rule on an event without variables listed here). */
  readonly fit: AnimationFit | null;
}

/** New words a play gives an animation's main and second line (an alert's S-10 lines), and its big line (a membership's tier). */
export interface PlayLines {
  readonly main?: string | null | undefined;
  readonly second?: string | null | undefined;
  readonly title?: string | null | undefined;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Every "overlay.animation" action's params in a tree, in order. */
function animationActions(node: ActionNode, depth = 0): Record<string, unknown>[] {
  if (depth > 32) return [];
  if (node.type === "action") return node.action === PLAY_ANIMATION_ACTION ? [node.params] : [];
  return actionChildren(node).flatMap((child) => animationActions(child, depth + 1));
}

/** The animation a step's params play now, for this rule: what they name, or for an alert's what its theme has for it. */
export type PlayingNow = (rule: Rule, params: Record<string, unknown>) => string | null;
const asNamed: PlayingNow = (_rule, params) => (typeof params.animation === "string" ? params.animation : null);

/** Every rule that plays an animation, once per animation it plays. */
export function animationUses(rules: readonly Rule[], playing: PlayingNow = asNamed): AnimationUse[] {
  const uses: AnimationUse[] = [];
  for (const rule of rules) {
    const seen = new Set<string>();
    for (const params of animationActions(rule.actions)) {
      const animation = playing(rule, params);
      if (animation === null || seen.has(animation)) continue;
      seen.add(animation);
      uses.push({ where: WHERE[rule.kind], id: rule.id, name: rule.name, animation });
    }
  }
  return uses;
}

/**
 * The variables a rule's events give its actions, or null when not known. An alert: its type's
 * (S-10's chips; tagged "alert:<type>", else its first trigger). Other rules: the union over their
 * triggers, for events an alert type plays on and chat commands.
 */
export function offeredVariables(rule: Pick<Rule, "kind" | "triggers" | "meta">, commandVariables: readonly string[] = COMMAND_VARIABLES): string[] | null {
  if (rule.kind === "alert") {
    const tag = rule.meta.tags.find((t) => t.startsWith("alert:"));
    const type = ALERT_TYPES.find((t) => `alert:${t.key}` === tag) ?? ALERT_TYPES.find((t) => t.events.includes(rule.triggers[0]?.event ?? ""));
    if (type) return [...type.variables];
  }
  const names = new Set<string>();
  for (const trigger of rule.triggers) {
    if (trigger.event === "chat.command") {
      for (const v of commandVariables) names.add(v);
      continue;
    }
    const given = AD_VARIABLES[trigger.event] ?? ALERT_TYPES.find((t) => t.events.includes(trigger.event))?.variables;
    if (!given) return null;
    for (const v of given) names.add(v);
  }
  return names.size > 0 ? [...names] : null;
}

/**
 * The variables a play of this animation shows: its words', with the lines a play replaces taken
 * out and the play's new lines put in. A variable in a replaced line that also appears in the big
 * line or the other line stays.
 */
export function shownVariables(entry: Pick<BuiltInAnimation, "variables" | "lines" | "title">, lines: PlayLines = {}): string[] {
  const shown = new Set(entry.variables);
  const title = lines.title && takesTitle(entry) ? lines.title : entry.title;
  if (title !== entry.title) {
    const stays = animationTextVariables(`${entry.lines.main?.text ?? ""}${entry.lines.second?.text ?? ""}`);
    for (const v of animationTextVariables(entry.title)) if (!stays.includes(v)) shown.delete(v);
    for (const v of animationTextVariables(title)) shown.add(v);
  }
  const keep = (texts: (string | undefined)[]) => new Set(texts.flatMap((t) => (t ? animationTextVariables(t) : [])));
  const replace = (slot: "main" | "second", other: "main" | "second") => {
    const words = lines[slot];
    const line = entry.lines[slot];
    if (words === null || words === undefined || !line) return;
    const stays = keep([title, lines[other] ?? entry.lines[other]?.text]);
    for (const v of animationTextVariables(line.text)) if (!stays.has(v)) shown.delete(v);
    for (const v of animationTextVariables(words)) shown.add(v);
  };
  replace("main", "second");
  replace("second", "main");
  return [...shown];
}

/**
 * How an animation showing `shown` fits a rule offering `offered` (plus the rule's own named
 * variables, `extra`): what would be blank (S-A10) and what would not be shown (S-A11).
 */
export function animationFit(shown: readonly string[], offered: readonly string[], extra: readonly string[] = []): AnimationFit {
  const has = new Set([...offered, ...extra]);
  const blank = shown.filter((v) => !has.has(v));
  const notShown: ShownValue[] = [];
  if (offered.includes("amount") && !AMOUNT_VARIABLES.some((v) => has.has(v) && shown.includes(v))) notShown.push("amount");
  if (offered.includes("message") && !shown.includes("message")) notShown.push("message");
  return { blank, notShown };
}

/**
 * S-A11 for one animation: every rule that is an alert, command or reward, or plays an animation,
 * with what it plays now and how this animation would fit it (with the rule's own lines and
 * variables). Without an entry the fits are null.
 */
export function animationRuleFits(
  rules: readonly Rule[],
  entry: Pick<BuiltInAnimation, "variables" | "lines" | "title"> | null,
  commandVariables?: readonly string[],
  playing: PlayingNow = asNamed,
): AnimationRuleFit[] {
  const fits: AnimationRuleFit[] = [];
  for (const rule of rules) {
    const actions = animationActions(rule.actions);
    if (actions.length === 0 && rule.kind !== "alert" && rule.kind !== "command" && rule.kind !== "reward") continue;
    const uses = [...new Set(actions.map((params) => playing(rule, params)).filter((a): a is string => a !== null))];
    const offered = offeredVariables(rule, commandVariables);
    let fit: AnimationFit | null = null;
    if (entry && offered) {
      const params = actions[0] ?? {};
      const lines = isObj(params.lines) ? params.lines : {};
      const text = (v: unknown) => (typeof v === "string" ? v : null);
      const extra = isObj(params.variables) ? Object.keys(params.variables) : [];
      const title = text(lines.title);
      const shown = shownVariables(entry, { main: text(lines.main), second: text(lines.second), title });
      fit = animationFit(shown, offered, extra);
      // A membership's big line is its tier on purpose (O-22), so the money is not missing.
      if (title !== null) fit = { ...fit, notShown: fit.notShown.filter((v) => v !== "amount") };
    }
    fits.push({ where: WHERE[rule.kind], id: rule.id, name: rule.name, uses, fit });
  }
  return fits;
}

// ---- The contract method's shapes ----

const useSchema = z.object({
  where: z.enum(ANIMATION_USER_KINDS),
  id: z.string().max(64),
  name: z.string().max(200),
  animation: z.string().max(64),
});

/** `rules.animationUsage` params: with an animation, the fits are worked out for it. */
export const animationUsageParamsSchema = z.object({ animation: z.string().max(64).optional() });

/**
 * `rules.animationUsage`: every rule that plays an animation (filter by animation for "Used by"),
 * and, when an animation is given, every alert, command and reward with what it plays now and how
 * that animation would fit it (S-A10's and S-A11's warnings). `known` is false when the animation
 * given is not one ShowSteward has (the fits are then null).
 */
export const animationUsageSchema = z.object({
  uses: z.array(useSchema).max(5000),
  fits: z
    .array(
      z.object({
        where: z.enum(ANIMATION_USER_KINDS),
        id: z.string().max(64),
        name: z.string().max(200),
        uses: z.array(z.string().max(64)).max(100),
        fit: z.object({ blank: z.array(z.string().max(32)).max(64), notShown: z.array(z.enum(SHOWN_VALUES)).max(SHOWN_VALUES.length) }).nullable(),
      }),
    )
    .max(5000),
  known: z.boolean(),
});
export type AnimationUsage = z.output<typeof animationUsageSchema>;

/** The whole answer for `rules.animationUsage`. */
export function animationUsage(
  rules: readonly Rule[],
  animation: string | undefined,
  entry: BuiltInAnimation | undefined,
  commandVariables?: readonly string[],
  playing?: PlayingNow,
): AnimationUsage {
  return {
    uses: animationUses(rules, playing),
    fits: animation === undefined ? [] : animationRuleFits(rules, entry ?? null, commandVariables, playing),
    known: animation === undefined || entry !== undefined,
  };
}
