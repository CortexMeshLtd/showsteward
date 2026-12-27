/**
 * Command groups on the Commands list and in the command editor (S-12 and S-13 "Commands in groups",
 * docs/v2/mockups/studio.html #S-12-groups and #S-13-groups). Pure.
 */
import type { ChatCommandMessage, CommandGroupMessage } from "@showsteward/protocol";
import { cooldownCell, whoCanUse } from "./commands-format.js";

/** "3 commands", "1 command". */
export const commandsCount = (n: number): string => `${n} ${n === 1 ? "command" : "commands"}`;

/** What a group's commands use unless they set their own, for its heading row: "Mods · 30 s", "Everyone · no cooldown". */
export function groupDefaults(
  group: Pick<CommandGroupMessage, "permission" | "cooldownSeconds" | "userCooldownSeconds">,
  roleNames: readonly string[] = [],
): {
  who: { text: string; badge: boolean };
  /** Who, as a sentence starts it: "Mods", "Everyone". */
  whoWords: string;
  cooldown: string;
  /** The cooldown in words: "30 s", "no cooldown". */
  cooldownWords: string;
  line: string;
} {
  const who = whoCanUse(group.permission, roleNames);
  const cooldown = cooldownCell(group);
  const words = who.text.charAt(0).toUpperCase() + who.text.slice(1);
  const cooldownWords = cooldown === "None" ? "no cooldown" : cooldown;
  return { who, whoWords: words, cooldown, cooldownWords, line: `${words} · ${cooldownWords}` };
}

/** The group a command is in, when it is one of these. */
export function groupOf(command: Pick<ChatCommandMessage, "group">, groups: readonly CommandGroupMessage[]): CommandGroupMessage | null {
  return command.group ? (groups.find((g) => g.id === command.group) ?? null) : null;
}

/** The command doesn't run because its group is switched off (its own switch is left as it is). */
export const heldByGroup = (command: Pick<ChatCommandMessage, "group">, groups: readonly CommandGroupMessage[]): boolean =>
  groupOf(command, groups)?.enabled === false;

export interface GroupSection {
  /** Null: "Not in a group". */
  group: CommandGroupMessage | null;
  commands: ChatCommandMessage[];
  /** How many commands are in it, whatever the search and filter show. */
  total: number;
}

/**
 * The list in sections: each group A to Z, then "Not in a group". The commands keep the order they were given
 * in (the sort). While a search or a filter narrows the list, a group with none shown is left out; otherwise
 * every group is shown, an empty one too, so a new group can be found. With no groups, one section of all.
 */
export function groupSections(
  shown: readonly ChatCommandMessage[],
  all: readonly ChatCommandMessage[],
  groups: readonly CommandGroupMessage[],
  narrowed: boolean,
): GroupSection[] {
  if (groups.length === 0) return [{ group: null, commands: [...shown], total: all.length }];
  const known = new Set(groups.map((g) => g.id));
  const inGroup = (c: ChatCommandMessage, id: string | null): boolean => (id === null ? !c.group || !known.has(c.group) : c.group === id);
  const sorted = [...groups].sort((a, b) => a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" }));
  const sections = [...sorted, null].map((group) => ({
    group,
    commands: shown.filter((c) => inGroup(c, group?.id ?? null)),
    total: all.filter((c) => inGroup(c, group?.id ?? null)).length,
  }));
  return sections.filter((s) => s.commands.length > 0 || (!narrowed && s.group !== null));
}

/** A new group's name must be given and differ from the others' (ignoring case); the Core says the same. */
export function groupNameProblem(name: string, groups: readonly Pick<CommandGroupMessage, "id" | "name">[], id: string | null, max: number): string | null {
  const clean = name.trim().replace(/\s+/g, " ");
  if (clean === "") return "Give the group a name.";
  if (clean.length > max) return `A group's name can be at most ${max} characters.`;
  const same = groups.find((g) => g.id !== id && g.name.toLowerCase() === clean.toLowerCase());
  return same ? `There is already a group called ${same.name}.` : null;
}

/** The Delete the group question's words (mock-up S-12-groups, "Delete the group"). */
export function deleteGroupQuestion(group: Pick<CommandGroupMessage, "name">, count: number): { title: string; body: string } {
  return {
    title: `Delete the group ${group.name}?`,
    body:
      count === 0
        ? "It has no commands, so nothing else changes."
        : `Its ${commandsCount(count)} ${count === 1 ? "stays" : "stay"}, with who can use ${count === 1 ? "it" : "them"} and ${count === 1 ? "its cooldown" : "their cooldowns"} as they are now, in "Not in a group".`,
  };
}
