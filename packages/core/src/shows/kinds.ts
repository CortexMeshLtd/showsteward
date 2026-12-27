/**
 * What of a part is done again when the streamer comes Back to it, and what is not (S-38 "Sent once
 * each show, also if you come Back here").
 *
 * Every action the rule engine has is in this list, and a test says so for a new one:
 * - "again": putting it right again is the point of going Back (the scene, the music), or it only
 *   shows or plays something.
 * - "once": it can't be taken back, or doing it twice makes something wrong (a chat message, a poll, a count).
 * - "rule": as what the rule it runs does.
 */
import type { ActionFailure, ActionNode, Rule } from "../engine/index.js";

type Kind = "again" | "once" | "rule";
export type ActionLeaf = Extract<ActionNode, { type: "action" }>;

export const ACTION_AGAIN: Readonly<Record<string, Kind>> = {
  log: "again",
  "rule.run": "rule",
  "overlay.animation": "again",
  "overlay.animation.hide": "again",
  "overlay.countdown.start": "again",
  "overlay.emote-wall": "again",
  "overlay.widget.show": "again",
  "sound.play": "again",
  "read-aloud": "again",
  "read-aloud.skip": "again",
  "chat.send": "once",
  "chat.command-reply": "once",
  "chat.next-message": "once",
  "chat.pin": "once",
  "chat.highlight.show": "again",
  "chat.highlight.hide": "again",
  "counter.add": "once",
  "counter.subtract": "once",
  "counter.set": "once",
  "counter.reset": "once",
  "counter.show": "again",
  // Each spin lands somewhere new.
  "wheel.spin": "once",
  // Decision 68: a giveaway or a raffle runs once; a second draw would pick another winner.
  "giveaway.run": "once",
  "giveaway.close": "once",
  "giveaway.draw": "once",
  "raffle.start": "once",
  // A command's price (decision record 60): never taken twice.
  "points.take": "once",
  "obs.switch-scene": "again",
  "obs.set-source-visible": "again",
  "obs.set-muted": "again",
  "obs.set-filter": "again",
  "obs.set-text": "again",
  "obs.set-file": "again",
  "obs.media": "again",
  "obs.set-volume": "again",
  // It asks first, and does nothing when OBS is already so.
  "obs.recording": "again",
  "obs.chapter": "once",
  // Saves a new video file each time.
  "obs.replay": "once",
  "alerts.hold": "again",
  "alerts.release": "again",
  "alerts.mute-sounds": "again",
  "alerts.sound-volume": "again",
  "music.control": "again",
  "music.play": "again",
  "twitch.set-title": "again",
  "twitch.set-category": "again",
  "twitch.clip": "once",
  "twitch.marker": "once",
  "twitch.shoutout": "once",
  "raid.welcome": "once",
  "twitch.poll.start": "once",
  "twitch.poll.end": "once",
  "twitch.prediction.start": "once",
  "twitch.prediction.lock": "once",
  "twitch.prediction.resolve": "once",
  "twitch.shield-mode": "again",
  "twitch.reward-done": "once",
  // The lights are set to how the part wants them.
  "hue.lights": "again",
  // A Home Assistant action can be anything (a script, a lock), so it is never done twice.
  "home-assistant.run": "once",
  // Refused inside a part (actions.ts).
  "show.start": "again",
  "show.next": "again",
  "show.back": "again",
  "show.end": "again",
  // Decision record 63: another site or program may count or keep what it is sent.
  "web.request": "once",
  "program.run": "once",
  // Decision record 34: a post can't be taken back.
  "discord.post": "once",
};

/** The actions of a tree that run something, with where each is, as the engine's reports name it. */
export function leavesOf(node: ActionNode, path = "actions"): { path: string; node: ActionLeaf }[] {
  switch (node.type) {
    case "action":
      return [{ path, node }];
    case "sequence":
      return node.steps.flatMap((s, i) => leavesOf(s, `${path}.steps[${i}]`));
    case "parallel":
      return node.branches.flatMap((s, i) => leavesOf(s, `${path}.branches[${i}]`));
    case "random":
      return node.choices.flatMap((c, i) => leavesOf(c.action, `${path}.choices[${i}].action`));
    case "first":
      return [
        ...node.cases.flatMap((c, i) => leavesOf(c.action, `${path}.cases[${i}].action`)),
        ...(node.otherwise ? leavesOf(node.otherwise, `${path}.otherwise`) : []),
      ];
    default:
      return [];
  }
}

/** Puts something else in the place of some of a tree's actions: null leaves one out. Everything keeps its place, so paths stay the same. */
export function replaceLeaves(node: ActionNode, change: (leaf: ActionLeaf, path: string) => ActionNode | null, path = "actions"): ActionNode {
  const nothing: ActionNode = { type: "sequence", steps: [], stopOnError: false };
  switch (node.type) {
    case "action":
      return change(node, path) ?? nothing;
    case "sequence":
      return { ...node, steps: node.steps.map((s, i) => replaceLeaves(s, change, `${path}.steps[${i}]`)) };
    case "parallel":
      return { ...node, branches: node.branches.map((s, i) => replaceLeaves(s, change, `${path}.branches[${i}]`)) };
    case "random":
      return { ...node, choices: node.choices.map((c, i) => ({ ...c, action: replaceLeaves(c.action, change, `${path}.choices[${i}].action`) })) };
    case "first":
      return {
        ...node,
        cases: node.cases.map((c, i) => ({ ...c, action: replaceLeaves(c.action, change, `${path}.cases[${i}].action`) })),
        ...(node.otherwise ? { otherwise: replaceLeaves(node.otherwise, change, `${path}.otherwise`) } : {}),
      };
    default:
      return node;
  }
}

const isPlain = (node: ActionNode, action: string): node is ActionLeaf => node.type === "action" && node.action === action;

/** S-38 "Title and category change together in one go on Twitch": the two steps as one change, in the title's place. */
export function joinTitleAndCategory(node: ActionNode): ActionNode {
  const join = (steps: readonly ActionNode[]): ActionNode[] => {
    const inner = steps.map(joinTitleAndCategory);
    const title = inner.findIndex((s) => isPlain(s, "twitch.set-title"));
    const category = inner.findIndex((s) => isPlain(s, "twitch.set-category"));
    if (title === -1 || category === -1) return inner;
    const both = {
      ...(inner[title] as ActionLeaf),
      params: { ...(inner[title] as ActionLeaf).params, category: (inner[category] as ActionLeaf).params.category },
    };
    const nothing: ActionNode = { type: "sequence", steps: [], stopOnError: false };
    return inner.map((s, i) => (i === title ? both : i === category ? nothing : s));
  };
  if (node.type === "sequence") return { ...node, steps: join(node.steps) };
  if (node.type === "parallel") return { ...node, branches: join(node.branches) };
  return node;
}

type FindRule = (id: string) => Pick<Rule, "actions"> | undefined;

/** Whether an action is one of these, or runs a rule with one of these in it, however deep. */
function reaches(leaf: ActionLeaf, rule: FindRule, is: (leaf: ActionLeaf) => boolean, seen: ReadonlySet<string> = new Set()): boolean {
  if (ACTION_AGAIN[leaf.action] !== "rule") return is(leaf);
  const id = leaf.params.rule;
  if (typeof id !== "string" || seen.has(id)) return false;
  const runs = rule(id);
  return runs !== undefined && leavesOf(runs.actions).some(({ node }) => reaches(node, rule, is, new Set([...seen, id])));
}

/** An action this list doesn't have is, to be safe. Excluding is for the track that played then, not for the one playing now. */
const isOnce = ({ action, params }: ActionLeaf): boolean => params.do === "exclude" || (ACTION_AGAIN[action] ?? "once") === "once";

/** Whether an action is done once each show. */
export const doneOnce = (leaf: ActionLeaf, rule: FindRule): boolean => reaches(leaf, rule, isOnce);

/** "Try this part": chat, Twitch and counts are only listed; everything else is done for real. */
export const onlyListed = (leaf: ActionLeaf, rule: FindRule): boolean =>
  reaches(leaf, rule, (node) => node.action.startsWith("twitch.") || node.action.startsWith("show.") || isOnce(node));

/**
 * Whether something that can't be taken back happened, or may have, although this failed: it got no
 * clear answer, or it is a rule and more of it was done than what failed in it.
 */
export function mayHaveGone(failure: ActionFailure): boolean {
  if (failure.unsure) return true;
  const { run } = failure;
  return (
    run !== undefined &&
    run.steps.some((s) => s.action !== null && ACTION_AGAIN[s.action] !== "again" && !run.failures.some((f) => f.path === s.path && !mayHaveGone(f)))
  );
}
