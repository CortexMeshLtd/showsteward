/**
 * The rule editor's methods (S-17) on the real rule store, engine and chat.send action, with every
 * params and result checked against the app contract as the IPC server would.
 */
import { appContract, eventCatalogue, type AppContract, type MethodName } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createChatSendAction, type ChatTestMessage } from "../chat/index.js";
import { createCommandWords } from "../commands/index.js";
import {
  createActionRegistry,
  createEngine,
  createEventBus,
  createRuleStats,
  createRuleStore,
  RULE_SET_FORMAT,
  rulesArea,
  ruleStatsArea,
} from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createRulesHandlers } from "./rules-ipc.js";

async function setup() {
  const clock = { now: () => new Date(Date.UTC(2026, 11, 17, 20)) };
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [rulesArea, ruleStatsArea], fs: createMemoryFileSystem() });
  await settings.open();
  let n = 0;
  const rules = createRuleStore({ settings, clock, logger: silentLogger, newId: () => `rule-${++n}` });
  const stats = createRuleStats({ settings, ruleIds: () => rules.list().map((r) => r.id), clock, logger: silentLogger, setTimer: () => () => undefined });
  const bus = createEventBus({ clock, logger: silentLogger, catalogue: eventCatalogue });
  const actions = createActionRegistry();
  const shown: ChatTestMessage[] = [];
  const chat = {
    send: () => Promise.reject(new Error("a test run must not send")),
    preview: (text: string) => ({ ok: true as const, parts: [text], from: "broadcaster" as const }),
  };
  actions.register(createChatSendAction(chat, { onTestMessage: (m) => void shown.push(m) }));
  const engine = createEngine({ bus, rules, actions, clock, logger: silentLogger, stats });
  const words = createCommandWords({ rules: () => rules.list() });
  const handlers = createRulesHandlers({ rules, engine, actions, stats, words, catalogue: eventCatalogue, clock, newId: () => `sample-${++n}` });
  const call = async <M extends keyof typeof handlers & MethodName<AppContract>>(method: M, params: unknown): Promise<unknown> => {
    const parsed = appContract.parseParams(method, params);
    if (!parsed.ok) throw new Error(`params refused: ${parsed.error}`);
    const result = await (handlers[method] as (p: unknown) => unknown)(parsed.value);
    const checked = appContract.parseResult(method, result);
    if (!checked.ok) throw new Error(`result refused: ${checked.error}`);
    return checked.value;
  };
  return { call, rules, shown, bus, engine };
}

const bigDonation = {
  name: "Big donation",
  kind: "custom",
  triggers: [{ event: "donation.received" }],
  conditions: [{ kind: "amount", field: "amount", min: 10, currency: "GBP" }],
  actions: { type: "action", action: "chat.send", params: { text: "Thank you {user} for the {amount}. You are a star." } },
  alsoPlayAlert: false,
};

describe("rules methods (S-17)", () => {
  it("says why a rule can't be saved, and shows a step ShowSteward hasn't got as a problem", async () => {
    const { call } = await setup();
    await expect(call("rules.save", { rule: { name: "", triggers: [] } })).rejects.toMatchObject({
      code: "bad_request",
      message: expect.stringMatching(/^This rule is not valid: /) as unknown,
    });
    const scene = { name: "Scene", triggers: [{ event: "twitch.raid" }], actions: { type: "action", action: "obs.scene", params: {} } };
    expect(await call("rules.save", { rule: scene })).toMatchObject({
      problems: [{ action: "obs.scene", reason: 'No action called "obs.scene" is installed in this copy of ShowSteward.' }],
    });
  });

  it("keeps a rule whose step ShowSteward no longer has as it is, says so, and never runs the step (decision 72)", async () => {
    const { call, rules, bus, engine, shown } = await setup();
    engine.start();
    const step = { type: "action", action: "overlay.alert", params: { kind: "follow", title: "{user}", durationMs: 6000 } };
    const old = { id: "starter-follow", name: "Follower alert", kind: "alert", triggers: [{ event: "twitch.follow" }], actions: step };
    await rules.importRules(JSON.stringify({ format: RULE_SET_FORMAT, schemaVersion: 1, exportedAt: "", rules: [old, { ...bigDonation, id: "mine" }] }));
    expect(await call("rules.list", {})).toMatchObject({
      rules: [
        {
          rule: { ...old, enabled: true },
          problems: [{ action: "overlay.alert", reason: 'No action called "overlay.alert" is installed in this copy of ShowSteward.' }],
        },
        { rule: { id: "mine" }, problems: [] },
      ],
    });
    const ended: unknown[] = [];
    engine.subscribe((a) => void (a.type === "finished" && ended.push(a)));
    bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: { id: "1", login: "sam", displayName: "Sam" } } });
    await engine.settled();
    expect(ended).toMatchObject([{ report: { failures: [{ action: "overlay.alert", reason: expect.stringContaining("No action called") as unknown }] } }]);
    expect(shown).toEqual([]);
    expect(rules.get("starter-follow")?.actions).toEqual(step);
  });

  it("refuses a rule that comes back from a file with a command word taken since, but not a rule's own word", async () => {
    const { call } = await setup();
    const rule = { name: "One", triggers: [{ event: "chat.command", command: { name: "!Hype", aliases: [] } }], actions: bigDonation.actions };
    await call("rules.save", { rule });
    // An undo brings a deleted rule back this way.
    const one = (await call("rules.export", { ids: ["rule-1"] })) as { text: string };
    await expect(call("rules.import", { text: one.text, mode: "add" })).rejects.toThrow('!hype is already used by the rule "One".');
    expect(await call("rules.save", { rule: { ...rule, id: "rule-1" } })).toMatchObject({ rule: { id: "rule-1" } });
  });

  it("refuses a command word another rule answers to, when a rule is saved and when it is switched on (CORE-12)", async () => {
    const { call } = await setup();
    const rule = (name: string, enabled: boolean) => ({
      name,
      enabled,
      triggers: [{ event: "chat.command", command: { name: "hype", aliases: [] } }],
      actions: bigDonation.actions,
    });
    await call("rules.save", { rule: rule("One", true) });
    await expect(call("rules.save", { rule: rule("Two", true) })).rejects.toThrow('!hype is already used by the rule "One".');
    await call("rules.save", { rule: rule("Two", false) });
    await expect(call("rules.setEnabled", { id: "rule-2", enabled: true })).rejects.toThrow('!hype is already used by the rule "One".');
  });

  it("doesn't save over what was changed somewhere else after the rule was opened", async () => {
    const { call, rules } = await setup();
    await call("rules.save", { rule: bigDonation });
    const readAt = rules.get("rule-1")!.meta.updatedAt;
    await call("rules.save", { rule: { ...bigDonation, id: "rule-1", name: "Bigger" }, readAt });
    await expect(call("rules.save", { rule: { ...bigDonation, id: "rule-1", name: "Smaller" }, readAt })).rejects.toMatchObject({
      message: "This was changed somewhere else after you opened it, so nothing was saved.",
    });
    expect(rules.get("rule-1")?.name).toBe("Bigger");
  });

  it("a test that a check stops says which, and that it would not run", async () => {
    const { call, shown } = await setup();
    await call("rules.save", { rule: bigDonation });
    expect(await call("rules.test", { id: "rule-1", sample: { amount: 5 } })).toMatchObject({
      fired: false,
      checks: [{ index: 0, pass: false }],
      message: expect.stringMatching(/^It would not run: .*below the minimum of 10\.$/) as unknown,
    });
    expect(shown).toEqual([]);
  });

  it("a test of a rule that is off says so before any check", async () => {
    const { call, shown } = await setup();
    await call("rules.save", { rule: { ...bigDonation, enabled: false } });
    expect(await call("rules.test", { id: "rule-1", sample: { amount: 5 } })).toMatchObject({
      fired: false,
      checks: [],
      message: "It would not run: Turned off.",
    });
    expect(shown).toEqual([]);
  });

  it("Run now refuses a command that is off, or that has gone", async () => {
    const { call } = await setup();
    const command = { name: "Hype", kind: "command", enabled: false, triggers: [{ event: "chat.command", command: { name: "hype", aliases: [] } }] };
    await call("rules.save", { rule: { ...command, actions: { type: "action", action: "log.write", params: {} } } });
    expect(await call("rules.runNow", { id: "rule-1" })).toEqual({ ok: false, message: "!hype is switched off. Switch it on to run it." });
    await expect(call("rules.runNow", { id: "rule-9" })).rejects.toMatchObject({ code: "bad_request", message: "That rule no longer exists." });
  });
});
