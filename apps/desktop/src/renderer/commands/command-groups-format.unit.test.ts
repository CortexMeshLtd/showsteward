import type { ChatCommandMessage, CommandGroupMessage } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { groupNameProblem, groupSections } from "./command-groups-format.js";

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

  it("a group can keep its own name when it is changed", () => {
    const groups = [group("g-2", "Raid tools")];
    expect(groupNameProblem("Raid tools", groups, "g-2", 40)).toBeNull();
    expect(groupNameProblem("raid TOOLS", groups, null, 40)).toBe("There is already a group called Raid tools.");
  });
});
