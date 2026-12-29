/** The steps of a rule that play one animation: found, and taken out when it is deleted. */
import type { ActionNode } from "@showsteward/protocol";
import { ANIMATION_ACTION_NAME } from "../overlay/index.js";

const isPlay = (node: ActionNode, id: string): boolean => node.type === "action" && node.action === ANIMATION_ACTION_NAME && node.params.animation === id;

/** Whether a tree plays the animation anywhere. */
export function playsAnimation(node: ActionNode, id: string): boolean {
  if (isPlay(node, id)) return true;
  switch (node.type) {
    case "sequence":
      return node.steps.some((s) => playsAnimation(s, id));
    case "parallel":
      return node.branches.some((b) => playsAnimation(b, id));
    case "random":
      return node.choices.some((c) => playsAnimation(c.action, id));
    case "first":
      return node.cases.some((c) => playsAnimation(c.action, id)) || (node.otherwise !== null && playsAnimation(node.otherwise, id));
    default:
      return false;
  }
}

const EMPTY: ActionNode = { type: "sequence", steps: [], stopOnError: false };

/** The tree without the steps that play this animation; null when nothing is left of a node. Everything else stays as it is. */
export function withoutAnimation(node: ActionNode, id: string): ActionNode | null {
  if (isPlay(node, id)) return null;
  switch (node.type) {
    case "sequence":
      return { ...node, steps: node.steps.map((s) => withoutAnimation(s, id)).filter((s): s is ActionNode => s !== null) };
    case "parallel":
      return { ...node, branches: node.branches.map((b) => withoutAnimation(b, id)).filter((b): b is ActionNode => b !== null) };
    case "random": {
      const choices = node.choices.flatMap((c) => {
        const action = withoutAnimation(c.action, id);
        return action ? [{ ...c, action }] : [];
      });
      return choices.length > 0 ? { ...node, choices } : null;
    }
    case "first":
      // A case keeps its place (its conditions still decide that nothing else runs), now doing nothing.
      return {
        ...node,
        cases: node.cases.map((c) => ({ ...c, action: withoutAnimation(c.action, id) ?? EMPTY })),
        otherwise: node.otherwise ? withoutAnimation(node.otherwise, id) : null,
      };
    default:
      return node;
  }
}

/** The first animation a tree still plays, if any. */
export function firstPlay(node: ActionNode): string | null {
  if (node.type === "action") return node.action === ANIMATION_ACTION_NAME && typeof node.params.animation === "string" ? node.params.animation : null;
  const children =
    node.type === "sequence"
      ? node.steps
      : node.type === "parallel"
        ? node.branches
        : node.type === "random"
          ? node.choices.map((c) => c.action)
          : node.type === "first"
            ? [...(node.otherwise ? [node.otherwise] : []), ...node.cases.map((c) => c.action)]
            : [];
  for (const child of children) {
    const found = firstPlay(child);
    if (found) return found;
  }
  return null;
}
