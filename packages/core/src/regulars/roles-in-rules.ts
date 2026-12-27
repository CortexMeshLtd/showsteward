/**
 * The streamer's own roles in commands and rules (decision record 63): which pick a role in Who can use it (S-13)
 * or in the "viewer is a sub, VIP or mod" check (S-17), and taking a deleted role out of them all.
 *
 * - A command keeps its other choices: the five buttons stay as they were (S-46 "Deleting a role").
 * - A check left with nothing picked passes only for the streamer (S-17); at the top of a rule's checks, a
 *   check that was Everyone with roles kept for later goes, as it let everyone through anyway.
 */
import type { Condition, Rule } from "@showsteward/protocol";
import type { RuleStore } from "../engine/index.js";

type Role = Extract<Condition, { kind: "role" }>;

/** Whether a check, or any check inside it, picks the role. */
export function usesRole(c: Condition, roleId: string): boolean {
  switch (c.kind) {
    case "role":
      return c.ownRoles?.includes(roleId) === true;
    case "all":
    case "any":
      return c.conditions.some((x) => usesRole(x, roleId));
    case "not":
      return usesRole(c.condition, roleId);
    default:
      return false;
  }
}

/** The check without the role. `top`: at the top of a rule's checks, where a check that passes everyone can go (null). */
export function withoutRole(c: Condition, roleId: string, top: boolean): Condition | null {
  switch (c.kind) {
    case "role": {
      if (!c.ownRoles?.includes(roleId)) return c;
      const rest = c.ownRoles.filter((r) => r !== roleId);
      const { ownRoles: _gone, ...plain } = c;
      const next: Role = rest.length > 0 ? { ...plain, ownRoles: rest } : plain;
      if (rest.length > 0) return next;
      if (next.anyOf.length === 0) return { ...next, anyOf: ["broadcaster"] };
      if (top && next.anyOf.length === 1 && next.anyOf[0] === "everyone") return null;
      return next;
    }
    case "all":
    case "any":
      return { ...c, conditions: c.conditions.map((x) => withoutRole(x, roleId, false) ?? x) };
    case "not":
      return { ...c, condition: withoutRole(c.condition, roleId, false) ?? c.condition };
    default:
      return c;
  }
}

/** S-46's question: the commands ("!hug") and other rules (by name) that pick the role. */
export function roleUsedBy(rules: readonly Rule[], roleId: string): { commands: string[]; rules: string[] } {
  const commands: string[] = [];
  const others: string[] = [];
  for (const rule of rules) {
    if (!rule.conditions.some((c) => usesRole(c, roleId))) continue;
    const word = rule.kind === "command" ? rule.triggers.find((t) => t.event === "chat.command")?.command?.name : undefined;
    if (word) commands.push(`!${word}`);
    else others.push(rule.name);
  }
  return { commands, rules: others };
}

/** Takes the role out of every rule that picks it, in one save: all change, or none does. */
export async function dropRoleFromRules(store: Pick<RuleStore, "list" | "updateMany">, roleId: string): Promise<void> {
  const changes = store
    .list()
    .filter((rule) => rule.conditions.some((c) => usesRole(c, roleId)))
    .map((rule) => ({ id: rule.id, conditions: rule.conditions.flatMap((c) => withoutRole(c, roleId, true) ?? []) }));
  if (changes.length > 0) await store.updateMany(changes);
}
