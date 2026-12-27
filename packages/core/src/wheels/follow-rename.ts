/**
 * A wheel was renamed (WHEEL4-7; lesson 93): "Spin a wheel" steps that named it by its old name, in
 * rules and in running orders, hold its id from now on. So the step still spins it, and a new wheel
 * given the old name later isn't spun in its place. Only a step that named this very wheel changes:
 * the same match "Spin a wheel" itself makes (its id, or its name with case ignored).
 */
import type { ActionNode, Show } from "@showsteward/protocol";
import type { RuleStore } from "../engine/index.js";
import type { Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { replaceLeaves, showsArea } from "../shows/index.js";

const SPIN = "wheel.spin";

/** The same actions with each step that names the wheel `from` holding `id` instead, or null when none did. */
export function withWheelId(node: ActionNode, from: string, id: string): ActionNode | null {
  const name = from.trim().toLowerCase();
  let any = false;
  const next = replaceLeaves(node, (leaf) => {
    const ref = leaf.params.wheel;
    if (leaf.action !== SPIN || typeof ref !== "string" || ref.trim().toLowerCase() !== name) return leaf;
    any = true;
    return { ...leaf, params: { ...leaf.params, wheel: id } };
  });
  return any ? next : null;
}

export async function followWheelRename(
  deps: { rules: Pick<RuleStore, "list" | "updateMany">; settings: Pick<Settings, "get" | "set">; logger: Logger },
  from: string,
  id: string,
): Promise<void> {
  const changes = deps.rules.list().flatMap((rule) => {
    const actions = withWheelId(rule.actions, from, id);
    return actions ? [{ id: rule.id, actions }] : [];
  });
  const kept = deps.settings.get(showsArea);
  let any = false;
  const shows: Show[] = kept.shows.map((show) => ({
    ...show,
    parts: show.parts.map((part) => ({
      ...part,
      things: part.things.map((thing) => {
        const action = withWheelId(thing.action, from, id);
        if (!action) return thing;
        any = true;
        return { ...thing, action };
      }),
    })),
  }));
  const saved = await Promise.allSettled([
    changes.length > 0 ? deps.rules.updateMany(changes) : null,
    any ? deps.settings.set(showsArea, { ...kept, shows }) : null,
  ]);
  for (const one of saved)
    if (one.status === "rejected") deps.logger.warn("a renamed wheel's steps could not all be moved to its id", { wheel: id, error: String(one.reason) });
}
