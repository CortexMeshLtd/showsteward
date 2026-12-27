/**
 * S-O16 (decision record 38): a goal bar that follows the goal set on Twitch. The words for the
 * "On Twitch now" card, the choices, and which goal the bar shows, as the Core picks it
 * (packages/core/src/stream-info/goals.ts). Pure, so it is tested on its own.
 */
import {
  GOAL_BAR_PICKS,
  goalMatches,
  TWITCH_GOAL_CHOICES,
  TWITCH_GOAL_WORDS,
  type GoalBarPick,
  type TwitchGoal,
  type TwitchGoalsState,
  type TwitchGoalType,
} from "@showsteward/protocol";
import { dateLocale } from "../language.js";

type Props = Readonly<Record<string, unknown>>;

/** What a goal bar's settings say it follows. */
export type GoalFollows = "own" | "twitch" | "charity";
export const goalFollows = (props: Props): GoalFollows => (props.follows === "twitch" || props.follows === "charity" ? props.follows : "own");

export function goalPick(props: Props): GoalBarPick {
  return typeof props.pick === "string" && (GOAL_BAR_PICKS as readonly string[]).includes(props.pick) ? (props.pick as GoalBarPick) : "newest";
}

/** S-O16 "Which goal". */
export const GOAL_PICK_CHOICES: readonly { value: GoalBarPick; label: string }[] = [
  { value: "newest", label: "The newest one running" },
  ...TWITCH_GOAL_CHOICES.map((c) => ({ value: c, label: TWITCH_GOAL_WORDS[c] })),
];

const KIND_WORDS: Readonly<Record<TwitchGoalType, string>> = {
  follow: "Follower goal",
  subscription: "Sub goal",
  subscription_count: "Sub goal",
  new_subscription: "New sub goal",
  new_subscription_count: "New sub goal",
  new_bit: "Bits goal",
  new_cheerer: "New cheerer goal",
};

const isSubs = (type: TwitchGoalType): boolean => type.startsWith("subscription") || type.startsWith("new_subscription");

/** "412 of 500", "38 of 50 subs". */
export function goalAmount(goal: Pick<TwitchGoal, "current" | "target" | "type">): string {
  const n = (v: number): string => v.toLocaleString("en-GB");
  return `${n(goal.current)} of ${n(goal.target)}${isSubs(goal.type) ? " subs" : ""}`;
}

/** The card's two lines: 'Follower goal: "Road to 500 followers"' and "412 of 500 · started 2 Dec". */
export function goalCardLines(goal: TwitchGoal): { title: string; detail: string } {
  const kind = KIND_WORDS[goal.type];
  const started = goal.startedAt === null ? "" : ` · started ${new Date(goal.startedAt).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" })}`;
  return { title: goal.description ? `${kind}: "${goal.description}"` : kind, detail: `${goalAmount(goal)}${started}` };
}

/** The goal the bar shows now: the newest running of the kind it picks, as the Core chooses it. */
export function pickedGoal(state: TwitchGoalsState | null, pick: GoalBarPick): TwitchGoal | null {
  if (!state) return null;
  const running = state.goals.filter((g) => pick === "newest" || goalMatches(pick, g.type));
  return running.reduce<TwitchGoal | null>((best, g) => (best === null || (g.startedAt ?? 0) >= (best.startedAt ?? 0) ? g : best), null);
}

/** Which of S-O16's states the Twitch side is in. */
export type TwitchGoalCard = "loading" | "permission" | "none" | "goal";

export function twitchGoalCard(state: TwitchGoalsState | null, goal: TwitchGoal | null): TwitchGoalCard {
  if (!state) return "loading";
  if (!state.permitted) return "permission";
  return goal ? "goal" : "none";
}

/** What the preview says with no goal to draw. The last goal is kept by the Core, so the preview can only say that it shows. */
export function noGoalWords(card: TwitchGoalCard, props: Props): string {
  if (card === "permission") return "Hidden until ShowSteward can read your goals";
  if (card === "loading") return "Asking Twitch about your goals…";
  return props.whenNone === "keep" ? "No goal on Twitch: the last one that ended stays on stream" : "Hidden: no goal on Twitch";
}
