/**
 * Roles in commands and rules (decision record 63, S-13, S-17, S-46): a command's "Or anyone with" and the rule
 * check's, as the engine judges them, and deleting a role, with the real rule store and the commands' own form.
 */
import type { Condition, StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { commandRuleParts, parseCommand, readCommand } from "../commands/index.js";
import { createRuleStore, evaluateConditions, rulesArea, type RuleInput } from "../engine/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { dropRoleFromRules, roleUsedBy } from "./roles-in-rules.js";

const FRIEND = "r-friend";
const ARTIST = "r-artist";
const NO_SHARED = { sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 };

function typed(login: string, roles: string[] = []): StreamEvent {
  return {
    type: "chat.command",
    source: "twitch",
    payload: { messageId: `m-${login}`, user: { id: `id-${login}`, login, displayName: login, roles }, command: "hug", args: [], argsText: "" },
  } as unknown as StreamEvent;
}

async function store() {
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [rulesArea], fs: createMemoryFileSystem() });
  await settings.open();
  let n = 0;
  return createRuleStore({ settings, clock: time.clock, logger: silentLogger, newId: () => `rule-${++n}` });
}

/** The streamer's roles: mossy_owl has Friend. */
const ownRoles = {
  of: (userId: string): readonly string[] => (userId === "id-mossy_owl" ? [FRIEND] : []),
  name: (id: string): string | null => (id === FRIEND ? "Friend" : id === ARTIST ? "Artist" : null),
};

function judge(conditions: readonly Condition[], event: StreamEvent, roles: typeof ownRoles | null = ownRoles) {
  return evaluateConditions(conditions, {
    event,
    ruleId: "r",
    now: 0,
    state: { live: true, chatTimes: [], cooldowns: new Map(), lastRunAt: null, startedAt: 0, ...(roles ? { ownRoles: roles } : {}) },
  });
}

describe("roles in Who can use it and the rule check", () => {
  it("widen a command's level, never narrow it, and keep their place under Everyone", () => {
    const hug = parseCommand({ id: "hug", name: "hug", reply: "{user} gives {input} a big warm hug.", permission: "subscribers", roles: [FRIEND, ARTIST] });
    const { conditions } = commandRuleParts(hug, NO_SHARED);
    expect(judge(conditions, typed("alexplays", ["subscriber"]))).toMatchObject({ pass: true });
    expect(judge(conditions, typed("mossy_owl"))).toMatchObject({ pass: true });
    expect(judge(conditions, typed("tin_can_tom"))).toEqual({
      pass: false,
      reason: "Only for subscribers, VIPs, moderators, the broadcaster or anyone with Friend or Artist.",
    });
    // Not knowing anybody's roles opens nothing (lesson 31).
    expect(judge(conditions, typed("mossy_owl"), null)).toMatchObject({ pass: false });
    // Everyone with roles kept for later: everyone passes, and the roles come back with another level.
    const everyone = parseCommand({ ...hug, permission: "everyone" });
    const kept = commandRuleParts(everyone, NO_SHARED);
    expect(judge(kept.conditions, typed("tin_can_tom"))).toMatchObject({ pass: true });
    const read = readCommand({ id: "hug", ...kept, meta: { description: "", group: null, tags: [], createdAt: 0, updatedAt: 0 } } as never, NO_SHARED);
    expect(read.command).toMatchObject({ permission: "everyone", roles: [FRIEND, ARTIST] });
    expect(read.simple).toBe(true);
  });

  it("a check with only roles picked passes only for people with them, and the streamer", () => {
    const check: Condition[] = [{ kind: "role", anyOf: [], minTier: null, ifFollowerUnknown: "deny", ownRoles: [FRIEND] }];
    expect(judge(check, typed("mossy_owl"))).toMatchObject({ pass: true });
    expect(judge(check, typed("comedymonkey", ["broadcaster"]))).toMatchObject({ pass: true });
    expect(judge(check, typed("PixelWarden", ["moderator"]))).toEqual({ pass: false, reason: "Only for anyone with Friend." });
  });

  it("deleting a role takes it out of every command and check, and the commands keep their other choices", async () => {
    const rules = await store();
    const hug = parseCommand({ id: "hug", name: "hug", reply: "{user} gives {input} a big warm hug.", permission: "subscribers", roles: [FRIEND] });
    const song = parseCommand({ id: "songrequest", name: "songrequest", reply: "Noted.", permission: "everyone", roles: [FRIEND, ARTIST] });
    await rules.addMany([
      { id: "hug", ...commandRuleParts(hug, NO_SHARED) },
      { id: "songrequest", ...commandRuleParts(song, NO_SHARED) },
      {
        id: "lights",
        name: "Friends' lights",
        kind: "custom",
        triggers: [{ event: "chat.message" }],
        conditions: [{ kind: "role", anyOf: [], minTier: null, ifFollowerUnknown: "deny", ownRoles: [FRIEND] }],
        actions: { type: "sequence", steps: [{ type: "action", action: "log", params: { message: "hi" } }] },
      } as unknown as RuleInput & { id: string },
    ]);
    expect(roleUsedBy(rules.list(), FRIEND)).toEqual({ commands: ["!hug", "!songrequest"], rules: ["Friends' lights"] });
    await dropRoleFromRules(rules, FRIEND);
    expect(roleUsedBy(rules.list(), FRIEND)).toEqual({ commands: [], rules: [] });
    const hugNow = readCommand(rules.get("hug")!, NO_SHARED);
    expect(hugNow.command.permission).toBe("subscribers");
    expect(hugNow.command.roles).toBeUndefined();
    expect(hugNow.simple).toBe(true);
    expect(readCommand(rules.get("songrequest")!, NO_SHARED).command).toMatchObject({ permission: "everyone", roles: [ARTIST] });
    // The check had nothing else picked: now it passes only for the streamer.
    expect(rules.get("lights")!.conditions).toEqual([{ kind: "role", anyOf: ["broadcaster"], minTier: null, ifFollowerUnknown: "deny" }]);
    // Everyone with no roles left: the check goes, as it let everyone through anyway.
    await dropRoleFromRules(rules, ARTIST);
    expect(rules.get("songrequest")!.conditions.filter((c) => c.kind === "role")).toEqual([]);
    expect(readCommand(rules.get("songrequest")!, NO_SHARED)).toMatchObject({ command: { permission: "everyone" }, simple: true });
  });
});
