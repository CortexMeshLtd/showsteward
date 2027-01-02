/**
 * The streamer's own roles in commands (decision record 63): who passes, and what deleting a role leaves. The rest is in
 * tests/features.
 */
import type { StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { commandRuleParts, parseCommand, readCommand } from "../commands/index.js";
import { createRuleStore, evaluateConditions, rulesArea } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { dropRoleFromRules } from "./roles-in-rules.js";

const NO_SHARED = { sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 };
/** !hug for subscribers, or anyone with Friend or Artist. */
const command = (id: string) =>
  commandRuleParts(parseCommand({ id, name: id, reply: "Hello.", permission: "subscribers", roles: ["r-friend", "r-artist"] }), NO_SHARED);

describe("a command for subscribers or anyone with a role", () => {
  const passes = (rule: ReturnType<typeof command>, roles: string[] | null) =>
    evaluateConditions(rule.conditions, {
      event: { type: "chat.command", payload: { user: { id: "1", login: "mossy_owl", displayName: "mossy_owl", roles: [] } } } as unknown as StreamEvent,
      ruleId: "r",
      now: 0,
      state: {
        live: true,
        chatTimes: [],
        cooldowns: new Map(),
        lastRunAt: null,
        startedAt: 0,
        ...(roles ? { ownRoles: { of: () => roles, name: (id: string) => id } } : {}),
      },
    }).pass;

  it("is for anyone with one of the roles, and for nobody more when nobody's roles are known", () => {
    expect([["r-friend"], ["r-artist"], [], null].map((roles) => passes(command("hug"), roles))).toEqual([true, true, false, false]);
  });

  it("loses only the role that is deleted, and so does every other command", async () => {
    const settings = createSettings({
      root: "/s",
      clock: createFakeTime().clock,
      logger: silentLogger,
      areas: [rulesArea],
      fs: createMemoryFileSystem(),
    });
    await settings.open();
    const rules = createRuleStore({ settings, clock: createFakeTime().clock, logger: silentLogger });
    await rules.addMany(["hug", "wave"].map((id) => ({ id, ...command(id) })));
    await dropRoleFromRules(rules, "r-friend");
    expect(["hug", "wave"].map((id) => readCommand(rules.get(id)!, NO_SHARED).command)).toEqual([
      expect.objectContaining({ permission: "subscribers", roles: ["r-artist"] }),
      expect.objectContaining({ permission: "subscribers", roles: ["r-artist"] }),
    ]);
  });
});
