import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createFakeTime } from "./fake-time.js";
import { createRuleStore, RULE_SET_FORMAT, rulesArea, RULES_AREA_VERSION, type RuleStore } from "./rule-store.js";
import type { RuleInput } from "./rules.js";

const ROOT = "/data/settings";

/** One install: the disk survives restarts, the store does not. */
function install() {
  const fs = createMemoryFileSystem();
  const time = createFakeTime();
  let n = 0;
  async function boot(): Promise<{ store: RuleStore; flush: () => Promise<void> }> {
    const settings = createSettings({ root: ROOT, clock: time.clock, logger: silentLogger, areas: [rulesArea], fs });
    await settings.open();
    return { store: createRuleStore({ settings, clock: time.clock, logger: silentLogger, newId: () => `rule-${++n}` }), flush: () => settings.flush() };
  }
  return { fs, time, boot };
}

/** Rules as a caller might give them: short forms, defaults left out. */
const loose = (rule: object): RuleInput => rule as RuleInput;

const party = loose({
  name: "Party",
  kind: "command",
  triggers: [{ event: "chat.command", command: { name: "!Party", aliases: ["celebrate"] } }],
  conditions: [
    { kind: "role", anyOf: ["everyone"] },
    { kind: "cooldown", per: "user", seconds: 60, key: "commands", bypass: ["moderator"] },
  ],
  actions: { type: "sequence", steps: [{ type: "action", action: "log", params: { message: "{user} started a party" } }] },
  meta: { description: "Party popper and confetti", group: "Trade Bot" },
});

const follow = loose({
  name: "Follow alert",
  kind: "alert",
  triggers: [{ event: "twitch.follow" }],
  actions: { type: "action", action: "log", params: { message: "Thanks for the follow, {user}" } },
});

const fileText = (fs: MemoryFileSystem): string =>
  [...fs.files.entries()]
    .filter(([p]) => p.endsWith("rules.json"))
    .map(([, t]) => t)
    .join("");

describe("rule store: persistence", () => {
  it("keeps rules, their order and their switches across a restart, in normal form", async () => {
    const { boot, time } = install();
    const first = await boot();
    const a = await first.store.add(party);
    expect(a).toMatchObject({
      id: "rule-1",
      enabled: true,
      triggers: [{ event: "chat.command", command: { name: "party", aliases: ["celebrate"] } }],
      whileRunning: "queue",
      alsoPlayAlert: true,
      conditions: [
        { kind: "role", anyOf: ["everyone"], minTier: null, ifFollowerUnknown: "deny" },
        { kind: "cooldown", per: "user", seconds: 60, key: "commands", bypass: ["moderator"] },
      ],
      actions: { type: "sequence", stopOnError: false },
      meta: { description: "Party popper and confetti", group: "Trade Bot", tags: [], createdAt: time.now(), updatedAt: time.now() },
    });
    const b = await first.store.add(follow);
    const c = await first.store.add({ ...follow, name: "Raid alert", triggers: [{ event: "twitch.raid" }] });
    await time.advance(1000);
    await first.store.setEnabled(b.id, false);
    await first.store.update(a.id, { name: "Party time" });
    await first.store.move(c.id, 0);
    await first.flush();

    const second = await boot();
    expect(second.store.list().map((r) => [r.name, r.enabled])).toEqual([
      ["Raid alert", true],
      ["Party time", true],
      ["Follow alert", false],
    ]);
    expect(second.store.get(a.id)?.meta).toMatchObject({ createdAt: a.meta.createdAt, updatedAt: a.meta.createdAt + 1000 });
    expect(second.store.list("alert").map((r) => r.name)).toEqual(["Raid alert", "Follow alert"]);

    await second.store.reorder([b.id, a.id, c.id]);
    await second.store.remove(a.id);
    await second.flush();
    expect((await boot()).store.list().map((r) => r.id)).toEqual([b.id, c.id]);
  });

  it("refuses a change made from an older version of a rule, and tells two changes in one moment apart", async () => {
    const { store } = await install().boot();
    const a = await store.add(party);
    const opened = a.meta.updatedAt;
    // Switched off from the list in the same millisecond: still a newer version.
    const off = await store.setEnabled(a.id, false);
    expect(off.meta.updatedAt).toBeGreaterThan(opened);
    await expect(store.update(a.id, { ...party, enabled: true }, opened)).rejects.toMatchObject({
      code: "changed-since",
      message: "This was changed somewhere else after you opened it, so nothing was saved.",
    });
    expect(store.get(a.id)).toEqual(off);
    const saved = await store.update(a.id, { name: "Party time" }, off.meta.updatedAt);
    expect(saved).toMatchObject({ name: "Party time", enabled: false });
    expect(saved.meta.updatedAt).toBeGreaterThan(off.meta.updatedAt);
  });

  it("refuses an invalid rule or a rule holding a secret, with a plain reason, and changes nothing", async () => {
    const { boot, fs } = install();
    const { store } = await boot();
    await expect(store.add({ ...party, triggers: [{ event: "chat.command", command: { name: "two words", aliases: [] } }] })).rejects.toMatchObject({
      code: "invalid-rule",
      message: "This rule is not valid: trigger 1, command name: must be 1 to 50 letters, digits or _ (without spaces)",
    });
    // Every "any check passes" member is a check of its own on screen.
    const any = loose({
      ...follow,
      conditions: [
        {
          kind: "any",
          conditions: [
            { kind: "live", when: "live" },
            { kind: "cooldown", per: "user", seconds: -5 },
          ],
        },
      ],
    });
    await expect(store.add(any)).rejects.toMatchObject({ message: expect.stringMatching(/^This rule is not valid: check 2, seconds: /) as unknown });
    const step = loose({ ...follow, actions: { type: "sequence", steps: [{ type: "wait", ms: -1 }] } });
    await expect(store.add(step)).rejects.toMatchObject({ message: expect.stringMatching(/^This rule is not valid: an action: /) as unknown });
    const secret = loose({ ...follow, actions: { type: "action", action: "discord.post", params: { webhookToken: "abc123" } } });
    await expect(store.add(secret)).rejects.toMatchObject({ code: "secret-in-rule" });
    await expect(store.setEnabled("nope", true)).rejects.toMatchObject({ code: "not-found" });
    expect(store.list()).toEqual([]);
    expect(fileText(fs)).not.toContain("abc123");
  });
});

describe("rule store: export and import", () => {
  it("round-trips a rule set unchanged, and can add a set beside existing rules", async () => {
    const { boot, time } = install();
    const { store } = await boot();
    await store.add(party);
    await store.add(follow);
    await store.setEnabled("rule-2", false);
    const exported = store.exportRulesText();
    expect(JSON.parse(exported)).toMatchObject({ format: RULE_SET_FORMAT, schemaVersion: 2, exportedAt: new Date(time.now()).toISOString() });

    const other = await install().boot();
    await expect(other.store.importRules(exported)).resolves.toEqual({ imported: 2, renamedIds: {} });
    expect(other.store.list()).toEqual(store.list());
    expect(other.store.exportRulesText()).toBe(exported);

    // "add" keeps what is there; a clashing id gets a new one.
    await expect(store.importRules(store.exportRulesText(["rule-1"]), { mode: "add" })).resolves.toEqual({ imported: 1, renamedIds: { "rule-1": "rule-3" } });
    expect(store.list().map((r) => [r.id, r.name])).toEqual([
      ["rule-1", "Party"],
      ["rule-2", "Follow alert"],
      ["rule-3", "Party"],
    ]);
  });

  it("a program step leaves and arrives without its program, so it needs a look on the other PC (decision 63)", async () => {
    const { store } = await install().boot();
    const run = {
      type: "action" as const,
      action: "program.run",
      params: { program: "C:\\Tools\\lightshow.exe", args: "--times {count}", startIn: "C:\\Tools" },
    };
    await store.add({ ...follow, actions: { type: "sequence", stopOnError: false, steps: [run] } });
    const exported = store.exportRulesText();
    expect(exported).not.toContain("lightshow.exe");
    expect(exported).toContain("--times {count}");
    // And a set-up file, through the area.
    expect(JSON.stringify(rulesArea.forExport?.({ ...rulesArea.defaults, rules: [...store.list()] }))).not.toContain("lightshow.exe");
    // A file written by hand with a program in it is read without one.
    const handMade = exported.replace(/"program": ?null/, '"program": "C:\\\\Windows\\\\System32\\\\calc.exe"');
    expect(handMade).toContain("calc.exe");
    await store.importRules(handMade, { mode: "add" });
    expect(JSON.stringify(store.list())).not.toContain("calc.exe");
  });

  it("links the copies it adds to each other, not to the rules already there", async () => {
    const { store } = await install().boot();
    await store.add({ ...party, name: "Child" });
    await store.add({
      ...follow,
      name: "Parent",
      conditions: [{ kind: "any", conditions: [{ kind: "cooldown", per: "rule", seconds: 5, key: "rule-1", bypass: [] }] }],
      actions: { type: "sequence", stopOnError: false, steps: [{ type: "action", action: "rule.run", params: { rule: "rule-1", wait: false } }] },
    });
    const { renamedIds } = await store.importRules(store.exportRulesText(), { mode: "add" });
    const copy = store.list().find((r) => r.id === renamedIds["rule-2"]);
    expect(copy?.actions).toMatchObject({ steps: [{ params: { rule: renamedIds["rule-1"], wait: false } }] });
    expect(copy?.conditions).toMatchObject([{ conditions: [{ key: renamedIds["rule-1"] }] }]);
    expect(store.list().find((r) => r.id === "rule-2")?.actions).toMatchObject({ steps: [{ params: { rule: "rule-1" } }] });
  });

  it("rejects malformed and too-new files with a plain reason and leaves the rules alone", async () => {
    const { boot } = install();
    const { store } = await boot();
    await store.add(follow);
    const before = store.exportRulesText();
    const doc = JSON.parse(before) as { schemaVersion: number; rules: { name: unknown; triggers: unknown }[] };
    const variant = (change: (d: typeof doc) => void): string => {
      const copy = JSON.parse(before) as typeof doc;
      change(copy);
      return JSON.stringify(copy);
    };
    const cases: [string, string][] = [
      ["{ not json", "This file is not a ShowSteward rule file (it is not valid JSON)."],
      [JSON.stringify({ format: "something-else", rules: [] }), "This file is not a ShowSteward rule file."],
      [variant((d) => (d.schemaVersion = 3)), "This rule file was made by a newer ShowSteward. Update ShowSteward to import it."],
      [variant((d) => ((d.rules[0] as { name: unknown }).name = "")), "This rule file has a problem in rule 1, name: must not be empty"],
      [
        variant((d) => (d.rules[0]!.triggers = [{ event: "chat.command" }])),
        "This rule file has a problem in rule 1, trigger 1, command: must say which command starts it",
      ],
      [variant((d) => d.rules.push(d.rules[0]!)), 'This rule file has a problem in rule 2, id: "rule-1" is used by another rule'],
    ];
    for (const [text, message] of cases) await expect(store.importRules(text), message).rejects.toMatchObject({ message });
    await expect(store.importRules(" ".repeat(2 * 1024 * 1024 + 1))).rejects.toMatchObject({ code: "import-too-large" });
    expect(store.exportRulesText()).toBe(before);
  });

  it("reads rules saved by an earlier version (one trigger with `also`), on disk and in a rule file", async () => {
    const { boot, fs } = install();
    const first = await boot();
    await first.store.add(follow);
    await first.flush();
    const path = [...fs.files.keys()].find((p) => p.endsWith("rules.json"))!;
    const v1 = { ...follow, id: "old-1", trigger: { event: "twitch.follow", also: ["twitch.raid"] }, triggers: undefined };
    fs.files.set(path, JSON.stringify({ schemaVersion: 1, data: { rules: [v1] } }));
    const second = await boot();
    expect(second.store.get("old-1")).toMatchObject({
      triggers: [{ event: "twitch.follow" }, { event: "twitch.raid" }],
      whileRunning: "parallel",
      alsoPlayAlert: true,
    });

    const file = JSON.stringify({ format: RULE_SET_FORMAT, schemaVersion: 1, exportedAt: "", rules: [{ ...v1, id: "old-2" }] });
    await expect(second.store.importRules(file, { mode: "add" })).resolves.toEqual({ imported: 1, renamedIds: {} });
    expect(second.store.get("old-2")?.triggers).toHaveLength(2);
    await expect(second.store.addMany([{ ...follow, id: "old-2" }])).rejects.toMatchObject({ code: "invalid-rule" });
    // The same rule twice in one batch of changes: the last would win without a word.
    const twice = [
      { id: "old-2", name: "One" },
      { id: "old-2", name: "Two" },
    ];
    await expect(second.store.updateMany(twice)).rejects.toMatchObject({ code: "invalid-rule" });
    expect(second.store.get("old-2")?.name).toBe(follow.name);
  });
});

describe("rule store: reward animations move to Full-screen effects", () => {
  it("moves a reward rule's Alerts-lane animation steps to the effects lane once at load, and leaves other rules alone", async () => {
    const { boot, fs } = install();
    const first = await boot();
    await first.store.add(follow);
    await first.flush();
    const path = [...fs.files.keys()].find((p) => p.endsWith("rules.json"))!;
    const play = (lane?: string) => ({ type: "action", action: "overlay.animation", params: { animation: "builtin:confetti", ...(lane ? { lane } : {}) } });
    const reward = loose({
      id: "hydrate",
      name: "Hydrate",
      kind: "reward",
      triggers: [{ event: "twitch.redemption" }],
      actions: { type: "sequence", steps: [play(), play("alerts"), play("ambient")] },
    });
    const alert = loose({ ...follow, id: "follow", actions: play("alerts") });
    fs.files.set(path, JSON.stringify({ schemaVersion: 2, data: { rules: [reward, alert] } }));

    const second = await boot();
    const lanes = (id: string) => JSON.stringify(second.store.get(id)?.actions).match(/"lane":"\w+"/g);
    expect(lanes("hydrate")).toEqual(['"lane":"effects"', '"lane":"effects"', '"lane":"ambient"']);
    expect(lanes("follow")).toEqual(['"lane":"alerts"']);
    await second.flush();
    expect(JSON.parse(fileText(fs))).toMatchObject({ schemaVersion: RULES_AREA_VERSION });
  });
});
