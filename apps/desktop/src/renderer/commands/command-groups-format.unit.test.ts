import type { ChatCommandMessage, CommandGroupMessage } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { deleteGroupQuestion, groupDefaults, groupNameProblem, groupSections, heldByGroup } from "./command-groups-format.js";

const group = (id: string, name: string, more: Partial<CommandGroupMessage> = {}): CommandGroupMessage => ({
  id,
  name,
  enabled: true,
  permission: "everyone",
  cooldownSeconds: 0,
  userCooldownSeconds: 0,
  ...more,
});
const command = (name: string, groupId?: string): ChatCommandMessage => ({
  id: name,
  name,
  aliases: [],
  reply: "",
  permission: "everyone",
  cooldownSeconds: 0,
  userCooldownSeconds: 0,
  enabled: true,
  ...(groupId ? { group: groupId } : {}),
});

describe("command groups on S-12", () => {
  it("lists each group A to Z, then the commands in none; leaves out empty groups only while the list is narrowed", () => {
    const groups = [group("g-2", "raid tools"), group("g-1", "Horror"), group("g-3", "Empty")];
    const all = [command("a", "g-2"), command("b"), command("c", "g-1"), command("d", "g-gone")];
    const sections = groupSections(all, all, groups, false);
    expect(sections.map((s) => [s.group?.name ?? null, s.commands.map((c) => c.name)])).toEqual([
      ["Empty", []],
      ["Horror", ["c"]],
      ["raid tools", ["a"]],
      [null, ["b", "d"]],
    ]);
    const narrowed = groupSections([all[0]!], all, groups, true);
    expect(narrowed.map((s) => [s.group?.name ?? null, s.total])).toEqual([["raid tools", 1]]);
    expect(groupSections(all, all, [], false)).toEqual([{ group: null, commands: all, total: 4 }]);
  });

  it("say what a group's commands use, whether one is held off, and check a name", () => {
    expect(groupDefaults({ permission: "moderators", cooldownSeconds: 30, userCooldownSeconds: 120 }).line).toBe("Mods · 30 s, 2 min each");
    expect(groupDefaults({ permission: "everyone", cooldownSeconds: 0, userCooldownSeconds: 0 }).line).toBe("Everyone · no cooldown");
    expect(heldByGroup(command("a", "g-1"), [group("g-1", "Horror", { enabled: false })])).toBe(true);
    expect(heldByGroup(command("a"), [group("g-1", "Horror", { enabled: false })])).toBe(false);
    expect(groupNameProblem("  ", [], null, 40)).toBe("Give the group a name.");
    expect(groupNameProblem("raid TOOLS", [group("g-2", "Raid tools")], null, 40)).toBe("There is already a group called Raid tools.");
    expect(groupNameProblem("Raid tools", [group("g-2", "Raid tools")], "g-2", 40)).toBeNull();
    expect(deleteGroupQuestion({ name: "Raid tools" }, 3)).toEqual({
      title: "Delete the group Raid tools?",
      body: 'Its 3 commands stay, with who can use them and their cooldowns as they are now, in "Not in a group".',
    });
  });
});
