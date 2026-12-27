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
  it("save, list, switch off, move, export and import rules, with their run counts and action problems", async () => {
    const { call } = await setup();
    const saved = (await call("rules.save", { rule: bigDonation })) as {
      rule: { id: string; whileRunning: string };
      stats: { runs: number };
      problems: unknown[];
    };
    expect(saved).toMatchObject({ rule: { id: "rule-1", whileRunning: "queue", alsoPlayAlert: false }, stats: { runs: 0, lastRunAt: null }, problems: [] });
    await call("rules.save", { rule: { name: "Scene", triggers: [{ event: "twitch.raid" }], actions: { type: "action", action: "obs.scene", params: {} } } });
    expect(await call("rules.get", { id: "rule-2" })).toMatchObject({
      problems: [{ action: "obs.scene", reason: 'No action called "obs.scene" is installed in this copy of ShowSteward.' }],
    });
    const [opened] = ((await call("rules.list", {})) as { rules: { rule: { meta: { updatedAt: number } } }[] }).rules;
    await call("rules.save", { rule: { ...saved.rule, whileRunning: "ignore" }, readAt: opened!.rule.meta.updatedAt });
    await expect(call("rules.save", { rule: { ...saved.rule, whileRunning: "parallel" }, readAt: opened!.rule.meta.updatedAt })).rejects.toMatchObject({
      code: "bad_request",
      message: "This was changed somewhere else after you opened it, so nothing was saved.",
    });
    await call("rules.setEnabled", { id: "rule-1", enabled: false });
    await call("rules.move", { id: "rule-2", toIndex: 0 });
    const list = (await call("rules.list", {})) as { rules: { rule: { id: string; enabled: boolean; whileRunning: string } }[] };
    expect(list.rules.map((v) => [v.rule.id, v.rule.enabled, v.rule.whileRunning])).toEqual([
      ["rule-2", true, "queue"],
      ["rule-1", false, "ignore"],
    ]);

    const exported = (await call("rules.export", { ids: ["rule-1"] })) as { text: string; count: number };
    expect(exported.count).toBe(1);
    expect(await call("rules.import", { text: exported.text, mode: "add" })).toEqual({ imported: 1, renamedIds: { "rule-1": "rule-3" } });
    await expect(call("rules.save", { rule: { name: "", triggers: [] } })).rejects.toMatchObject({
      code: "bad_request",
      message: expect.stringMatching(/^This rule is not valid: /) as unknown,
    });
    expect(await call("rules.remove", { id: "rule-3" })).toBeNull();
    expect(await call("rules.catalogue", {})).toMatchObject({ actions: [{ name: "chat.send" }, { name: "rule.run" }], limits: { maxTriggers: 8 } });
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
    await expect
      .poll(() => ended)
      .toMatchObject([{ report: { failures: [{ action: "overlay.alert", reason: expect.stringContaining("No action called") as unknown }] } }]);
    expect(shown).toEqual([]);
    expect(rules.get("starter-follow")?.actions).toEqual(step);
  });

  it("refuses a command word that is already in use, when a rule is saved and when it is switched on (CORE-12)", async () => {
    const { call } = await setup();
    const rule = (name: string, command: string, enabled = true) => ({
      name,
      enabled,
      triggers: [{ event: "chat.command", command: { name: command, aliases: [] } }],
      actions: { type: "action", action: "chat.send", params: { text: "hi" } },
    });
    await call("rules.save", { rule: rule("One", "!Hype") });
    await expect(call("rules.save", { rule: rule("Two", "hype") })).rejects.toThrow('!hype is already used by the rule "One".');
    await call("rules.save", { rule: rule("Two", "hype", false) });
    await expect(call("rules.setEnabled", { id: "rule-2", enabled: true })).rejects.toThrow('!hype is already used by the rule "One".');
    // Added from a file (an undo brings a deleted rule back this way), it is checked the same.
    const one = (await call("rules.export", { ids: ["rule-1"] })) as { text: string };
    await expect(call("rules.import", { text: one.text, mode: "add" })).rejects.toThrow('!hype is already used by the rule "One".');
    // Its own word is no clash with itself.
    expect(await call("rules.save", { rule: { ...rule("One", "hype"), id: "rule-1" } })).toMatchObject({ rule: { id: "rule-1" } });
  });

  it("tests a rule with sample data, checks first, and sends nothing to Twitch", async () => {
    const { call, shown } = await setup();
    await call("rules.save", { rule: bigDonation });
    const ran = await call("rules.test", { id: "rule-1", sample: { user: "DeeDeeBricks", amount: 15, live: true } });
    expect(ran).toMatchObject({
      fired: true,
      eventType: "donation.received",
      checks: [{ index: 0, pass: true, reason: null }],
      report: {
        test: true,
        status: "completed",
        steps: [
          { action: "chat.send", status: "done", note: 'Test run: shown in the chat log only: "Thank you DeeDeeBricks for the £15.00. You are a star."' },
        ],
      },
      message: "Ran in 0.0 seconds.",
    });
    expect(shown).toHaveLength(1);

    expect(await call("rules.test", { id: "rule-1", sample: { amount: 5 } })).toMatchObject({
      fired: false,
      checks: [{ index: 0, pass: false }],
      report: null,
      message: expect.stringMatching(/^It would not run: .*below the minimum of 10\.$/) as unknown,
    });
    expect(shown).toHaveLength(1);

    // Switched off, it says so before any check (as a command whose group is off does; gap fixes 2026-12-22).
    await call("rules.setEnabled", { id: "rule-1", enabled: false });
    expect(await call("rules.test", { id: "rule-1", sample: { amount: 5 } })).toMatchObject({
      fired: false,
      checks: [],
      message: "It would not run: Turned off.",
    });
  });

  it("Run now (D-22) plays a command by hand as the streamer's own press, and refuses one that is off", async () => {
    const { call, bus, engine } = await setup();
    engine.start();
    await call("rules.save", {
      rule: {
        name: "Hype",
        kind: "command",
        triggers: [{ event: "chat.command", command: { name: "hype", aliases: [] } }],
        actions: { type: "action", action: "log.write", params: {} },
      },
    });
    expect(await call("rules.runNow", { id: "rule-1" })).toEqual({ ok: true, message: "Playing !hype" });
    expect(
      bus.recent().map((r) => [r.event.type, (r.event.payload as { ruleId?: string; from?: string }).ruleId, (r.event.payload as { from?: string }).from]),
    ).toEqual([["manual.fired", "rule-1", "dashboard"]]);
    await call("rules.setEnabled", { id: "rule-1", enabled: false });
    expect(await call("rules.runNow", { id: "rule-1" })).toEqual({ ok: false, message: "!hype is switched off. Switch it on to run it." });
    await expect(call("rules.runNow", { id: "rule-9" })).rejects.toMatchObject({ code: "bad_request", message: "That rule no longer exists." });
    engine.stop();
  });
});
