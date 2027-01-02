import {
  pricedActions,
  RULE_TEMPLATES,
  type ActionNode,
  type Condition,
  type PlayerWidget,
  type Rule,
  type RuleTestResult,
  type Trigger,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  copyRuleName,
  draftFromRule,
  draftFromTemplate,
  draftGaps,
  draftPath,
  groupOf,
  insertStep,
  innerLists,
  isMomentCheck,
  makeGroup,
  newDraft,
  newGroup,
  problemTarget,
  readSampleAmount,
  newCheck,
  removeStep,
  replaceStep,
  reportPath,
  ruleFromDraft,
  runnable,
  sameAsRule,
  stepPath,
  stepsAt,
  stopsOnError,
  withStopOnError,
  type RuleDraft,
} from "./rule-form.js";
import { overlayParts } from "./overlay-parts.js";
import { routeForWindow, ruleRoute, ruleRouteOf, templateRoute } from "./rule-routes.js";
import {
  actionMenu,
  conditionTitle,
  deleteRuleWords,
  NO_LABELS,
  plainWords,
  pointsNameOf,
  rulesThatRun,
  runByWords,
  stepTitle,
  testLines,
  type RuleLabels,
} from "./rule-words.js";
import { fromChoices, triggerDetail } from "./rule-words.js";

const meta = { description: "", group: null, tags: [] as string[], createdAt: 1, updatedAt: 2 };
const rule = (extra: Partial<Rule>): Rule => ({
  id: "r1",
  name: "Big Ko-fi donation",
  kind: "custom",
  enabled: true,
  triggers: [{ event: "donation.received" }],
  conditions: [],
  actions: { type: "sequence", steps: [], stopOnError: false },
  whileRunning: "queue",
  alsoPlayAlert: true,
  meta,
  ...extra,
});
const send = (text: string): ActionNode => ({ type: "action", action: "chat.send", params: { text } });
const play = (animation: string): ActionNode => ({
  type: "action",
  action: "overlay.animation",
  params: { animation, lane: "alerts", durationMs: null, variables: {}, lines: { main: "{user}", second: "" }, sound: { source: "animation", volume: 80 } },
});

/** What `rules.save` would store: the draft's rule with the Core's own fields put back. */
const stored = (draft: RuleDraft, before: Rule): Rule => ({ ...before, ...(ruleFromDraft(draft) as Partial<Rule>), meta: { ...before.meta, ...draft.meta } });

describe("rule <-> form: a rule opened and saved unchanged stays exactly as it was", () => {
  // The shapes the Core's simple editors make (alerts/compile.ts, commands/compile.ts): if the rule
  // editor changed any of them, the alert or command editor could no longer edit it.
  const alertRule = rule({
    id: "alert-cheer",
    kind: "alert",
    triggers: [{ event: "twitch.cheer" }],
    actions: play("marquee-cheer"),
    whileRunning: "parallel",
    meta: { ...meta, group: "Alerts", tags: ["alert", "alert:cheer"] },
  });
  const variations = rule({
    kind: "alert",
    actions: {
      type: "first",
      cases: [{ when: [{ kind: "amount", field: "bits", min: 1000, max: null, currency: null }], action: play("big") }],
      otherwise: play("small"),
    },
  });
  const subs = rule({ kind: "alert", triggers: [{ event: "twitch.sub" }], conditions: [{ kind: "field", field: "isGift", equals: false }] });
  const command = rule({
    kind: "command",
    triggers: [{ event: "chat.command", command: { name: "hype", aliases: ["hyp"] } }],
    conditions: [{ kind: "cooldown", per: "rule", seconds: 30, key: null, bypass: [] }],
    actions: {
      type: "sequence",
      steps: [
        { type: "action", action: "overlay.animation", params: { animation: "confetti", lane: "effects", wait: false } },
        { type: "action", action: "chat.command-reply", params: { text: "Hype!" } },
      ],
      stopOnError: false,
    },
  });
  const timer = rule({
    kind: "command",
    triggers: [{ event: "timer.fired", timer: { intervalSeconds: 600, atStreamStart: true, startDelaySeconds: 0 } }],
    conditions: [
      {
        kind: "any",
        conditions: [
          { kind: "field", field: "atStreamStart", equals: true },
          { kind: "chatActivity", minMessages: 5, withinMinutes: 10 },
        ],
      },
    ],
    actions: { type: "action", action: "chat.next-message", params: { messages: ["a", "b"] } },
  });
  const nested = rule({
    conditions: [
      { kind: "not", condition: { kind: "live", when: "live" } },
      { kind: "all", conditions: [] },
    ],
    actions: {
      type: "sequence",
      stopOnError: true,
      steps: [
        { type: "parallel", branches: [send("a"), { type: "sequence", steps: [{ type: "wait", ms: 500 }, send("b")], stopOnError: false }] },
        {
          type: "random",
          choices: [
            { weight: 2, action: send("c") },
            { weight: 1, action: { type: "set", name: "x", template: "{user}" } },
          ],
        },
      ],
    },
  });

  it.each([
    ["an alert (one animation, no sequence)", alertRule],
    ["an alert with variations (first)", variations],
    ["a sub alert with its check", subs],
    ["a command", command],
    ["a timed message (one any check)", timer],
    ["a custom rule with groups and nested checks", nested],
  ])("%s", (_, r) => {
    const draft = draftFromRule(r);
    expect(sameAsRule(draft, r)).toBe(true);
    const sent = ruleFromDraft(draft);
    expect(sent).toMatchObject({
      id: r.id,
      triggers: r.triggers,
      conditions: r.conditions,
      actions: r.actions,
      whileRunning: r.whileRunning,
      alsoPlayAlert: r.alsoPlayAlert,
    });
    expect(sent.meta).toEqual({ description: r.meta.description, group: r.meta.group, tags: r.meta.tags });
    expect(draftFromRule(stored(draft, r))).toEqual(draft);
  });

  it("takes switching a rule off for a change that is not saved yet", () => {
    const draft = draftFromRule(command);
    expect(sameAsRule(draft, command)).toBe(true);
    expect(sameAsRule({ ...draft, enabled: false }, command)).toBe(false);
  });

  it("shows one any check as its own list, and saves the choice back", () => {
    const draft = draftFromRule(timer);
    expect(draft.checksMode).toBe("any");
    expect(draft.checks.map((c) => c.kind)).toEqual(["field", "chatActivity"]);
    expect(ruleFromDraft({ ...draft, checksMode: "all" }).conditions).toEqual(draft.checks);
    // An empty "any" stays a check of its own (it never passes), not an empty list.
    const empty = draftFromRule(rule({ conditions: [{ kind: "any", conditions: [] }] }));
    expect(empty.checksMode).toBe("all");
    expect(ruleFromDraft(empty).conditions).toEqual([{ kind: "any", conditions: [] }]);
  });
});

describe("the action tree: adding, moving and removing steps anywhere", () => {
  it("a lone step becomes a sequence when a second one is added, and keeps its place", () => {
    const one = play("marquee-cheer");
    const two = insertStep(one, [], 1, send("hi"));
    expect(two).toEqual({ type: "sequence", steps: [one, send("hi")], stopOnError: false });
    expect(stepsAt(one, [])).toEqual([one]);
    expect(stepPath(one, [], 0)).toEqual([]);
    expect(replaceStep(one, [], 0, send("x"))).toEqual(send("x"));
  });

  it("adds a first step to Otherwise, and names each list of a group", () => {
    const first: ActionNode = { type: "first", cases: [{ when: [], action: send("a") }], otherwise: null };
    expect(innerLists(first, []).map((l) => [l.label, l.list])).toEqual([
      ["Case 1", ["cases", 0, "action"]],
      ["Otherwise", ["otherwise"]],
    ]);
    expect(insertStep(first, ["otherwise"], 0, send("b"))).toEqual({ ...first, otherwise: { type: "sequence", steps: [send("b")], stopOnError: false } });
    expect(innerLists(newGroup("random"), [])[1]).toEqual({ list: ["choices", 1, "action"], label: "Choice 2", weight: 1 });
  });

  it("reads the Core's run-report paths", () => {
    expect(reportPath("actions.steps[1].branches[0]")).toEqual(["steps", 1, "branches", 0]);
    expect(reportPath("actions")).toEqual([]);
    expect(reportPath("actions.cases[2].action")).toEqual(["cases", 2, "action"]);
  });
});

describe("what stops a save, and where the Core's words go", () => {
  it("lists what is plainly not finished, in order", () => {
    expect(draftGaps(newDraft()).map((g) => g.where)).toEqual(["name", "triggers"]);
    const draft: RuleDraft = {
      ...newDraft(),
      name: "x",
      triggers: [{ event: "chat.command", command: { name: "", aliases: [] } }],
      checks: [
        { kind: "text", field: "message", mode: "contains", value: "", caseSensitive: false },
        { kind: "amount", field: "amount", min: 20, max: 10, currency: "GBP" },
        { kind: "role", anyOf: [], minTier: null, ifFollowerUnknown: "deny" },
      ],
      actions: { type: "sequence", steps: [{ type: "parallel", branches: [{ type: "set", name: "1bad", template: "" }] }], stopOnError: false },
    };
    expect(draftGaps(draft).map((g) => [g.where, g.index, g.path ?? null])).toEqual([
      ["triggers", 0, null],
      ["checks", 0, null],
      ["checks", 1, null],
      ["checks", 2, null],
      ["actions", null, ["steps", 0, "branches", 0]],
    ]);
  });

  it("puts a Core message next to the part it is about", () => {
    expect(problemTarget("This rule is not valid: trigger 2, command name: too long")).toEqual({ where: "triggers", index: 1 });
    expect(problemTarget("This rule is not valid: check 3, min: must be 0 or more")).toEqual({ where: "checks", index: 2 });
    expect(problemTarget("This rule is not valid: an action: too long")).toEqual({ where: "actions", index: null });
    expect(problemTarget("This rule is not valid: name: Give the rule a name")).toEqual({ where: "name", index: null });
    expect(problemTarget("The rule store is busy")).toBeNull();
  });

  it("reads the test's amount, and counts on from a copy's number", () => {
    expect(readSampleAmount("£15.00")).toEqual({ ok: true, amount: 15, currency: "GBP" });
    expect(readSampleAmount(" 500 ")).toEqual({ ok: true, amount: 500 });
    expect(readSampleAmount("12,5 eur")).toEqual({ ok: true, amount: 12.5, currency: "EUR" });
    expect(readSampleAmount("")).toEqual({ ok: true });
    expect(readSampleAmount("lots")).toEqual({ ok: false, error: "Type an amount such as 15 or £15.00." });
    expect(copyRuleName("Raid welcome 2", new Set(["Raid welcome 3"]))).toBe("Raid welcome 4");
  });
});

describe("the editor's words", () => {
  it("never says the opposite of what a check or a step does", () => {
    const act = (action: string, params: Record<string, unknown>): ActionNode => ({ type: "action", action, params });
    const check = (c: Condition): string => conditionTitle(c);
    const does = (node: ActionNode): string => stepTitle(node, NO_LABELS);
    expect(check({ kind: "obsScene", scenes: ["Gaming", "Chat"], is: false })).toBe('The OBS scene is not "Gaming" or "Chat"');
    expect(check({ kind: "not", condition: { kind: "any", conditions: [{ kind: "live", when: "live" }] } })).toBe("None of: the stream is live");
    expect(check({ kind: "timeOfDay", from: "22:00", to: "02:00" })).toBe("The time is between 22:00 and 02:00");
    expect(does(act("twitch.reward-done", { status: "canceled" }))).toBe("Refund the reward");
    expect(does(act("twitch.shield-mode", { to: "off" }))).toBe("Turn shield mode off");
    const live = draftFromRule(rule({ conditions: [{ kind: "live", when: "live" }], actions: send("hi") }));
    expect(plainWords(live, NO_LABELS)).toContain(", if the stream is live, ");
  });

  it("offers a step for shield mode", () => {
    expect(actionMenu(new Set(["twitch.shield-mode"]), false).flatMap((g) => g.items.map((i) => i.action))).toEqual(["twitch.shield-mode"]);
  });

  it("numbers a failed step of a test as the editor does, waits left out", () => {
    const draft = draftFromRule(rule({ actions: { type: "sequence", steps: [send("hi"), { type: "wait", ms: 8000 }, send("bye")], stopOnError: false } }));
    const step = (path: string, type: "action" | "wait", extra = {}) => ({
      path,
      type,
      action: type === "wait" ? null : "chat.send",
      startMs: 0,
      endMs: type === "wait" ? 8000 : 0,
      status: "done" as const,
      note: null,
      reason: null,
      ...extra,
    });
    const result: RuleTestResult = {
      fired: true,
      reason: null,
      eventType: "donation.received",
      checks: [],
      message: "Ran in 8.5 seconds",
      report: {
        runId: "x",
        test: true,
        status: "completed-with-failures",
        failures: [],
        actionsRun: 3,
        startedAt: 0,
        endedAt: 8500,
        steps: [
          step("actions.steps[0]", "action", { note: 'Chat: "hi"' }),
          step("actions.steps[1]", "wait"),
          step("actions.steps[2]", "action", { status: "failed", reason: "Not signed in" }),
        ],
      },
    };
    const lines = testLines(result, draft, NO_LABELS, 0).slice(1);
    expect(lines.map((l) => l.look)).toEqual(["done", "wait", "failed"]);
    expect(lines[1]!.text).toBe("Waited 8 seconds");
    expect(lines[2]!.text).toMatch(/^2 · .+: Not signed in$/);
  });

  it("offers showing a chat message on stream only to a rule a chat message starts", () => {
    const shown = (hasChat: boolean) =>
      actionMenu(new Set(["chat.highlight.show"]), false, undefined, hasChat)
        .flatMap((g) => g.items)
        .find((i) => i.action === "chat.highlight.show")?.unavailable;
    expect(shown(true)).toBeFalsy();
    expect(shown(false)).toBeTruthy();
  });
});

describe("nested checks, variations and templates", () => {
  const live: Condition = { kind: "live", when: "live" };
  const big: Condition = { kind: "amount", field: "bits", min: 1000, max: null, currency: null };

  it("reads every group as all, any or none of a list, and writes each back as the Core keeps it", () => {
    for (const c of [
      { kind: "all", conditions: [live, big] },
      { kind: "any", conditions: [big] },
      { kind: "not", condition: live },
      { kind: "not", condition: { kind: "any", conditions: [live, big] } },
    ] as Condition[]) {
      const g = groupOf(c)!;
      expect(makeGroup(g.mode, g.items)).toEqual(c);
    }
    expect(makeGroup("none", [live, big])).toEqual({ kind: "not", condition: { kind: "any", conditions: [live, big] } });
    expect(groupOf(live)).toBeNull();
    // A variation is chosen from the event alone: moment checks, even inside a group, are not for it.
    expect([live, big, { kind: "all", conditions: [big, { kind: "obsScene", scenes: ["x"], is: true }] }].map((c) => isMomentCheck(c as Condition))).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("finds what is not finished in the new checks, inside groups, in variations and in actions", () => {
    const draft: RuleDraft = {
      ...newDraft(),
      name: "x",
      triggers: [{ event: "twitch.cheer" }],
      checks: [
        { kind: "timeOfDay", from: "18:00", to: "18:00" },
        { kind: "obsScene", scenes: [], is: true },
        { kind: "any", conditions: [] },
        { kind: "not", condition: { kind: "any", conditions: [{ kind: "text", field: "message", mode: "contains", value: "", caseSensitive: false }] } },
      ],
      actions: {
        type: "sequence",
        stopOnError: false,
        steps: [
          { type: "first", cases: [{ when: [{ kind: "amount", field: "bits", min: null, max: null, currency: null }], action: send("a") }], otherwise: null },
          { type: "action", action: "obs.switch-scene", params: { scene: "" } },
        ],
      },
    };
    expect(draftGaps(draft).map((g) => g.text)).toEqual([
      "The time it starts and the time it ends must be different.",
      "Choose the OBS scene.",
      "Add a check to the group.",
      "Type the words to look for.",
      "Give a lowest amount, a highest, or both.",
      "Choose the OBS scene to switch to.",
    ]);
  });

  it("opens each template as a new rule named after it, with only its blanks left to finish", () => {
    const gaps = RULE_TEMPLATES.map((t) => {
      const draft = draftFromTemplate(t);
      expect(draft).toMatchObject({ id: null, name: t.label, kind: "custom", triggers: t.triggers, actions: t.actions });
      return draftGaps(draft).map((g) => g.text);
    });
    expect(gaps).toEqual([[], [], [], [], ["Choose the OBS scene to switch to."], [], []]);
    expect(ruleRouteOf(templateRoute("raid-shoutout"))).toEqual({ id: null, add: null, template: "raid-shoutout" });
    expect(ruleRouteOf("#automation/rule/new/from-../x")).toEqual({ id: null, add: null });
  });
});

describe("rule editor routes", () => {
  it("reads and writes the routes", () => {
    expect(ruleRouteOf("#automation/rule/new")).toEqual({ id: null, add: null });
    expect(ruleRouteOf("#automation/rule/alert-cheer/add-check")).toEqual({ id: "alert-cheer", add: "check" });
    expect(ruleRouteOf("#automation/rule/x/add-nonsense")).toEqual({ id: "x", add: null });
    expect(ruleRouteOf("#automation")).toBeNull();
    expect(ruleRoute("a b", "action")).toBe("#automation/rule/a%20b/add-action");
    expect(ruleRouteOf(ruleRoute("a b"))).toEqual({ id: "a b", add: null });
    expect(routeForWindow("#automation/rule/r1/add-trigger")).toBe("#automation/rule/r1/add-trigger");
    expect(routeForWindow("#automation/rule/a%20b")).toBe("#automation");
  });
});

describe("decision record 51: donations in a rule (S-17)", () => {
  it("starts a check on a donation's service as one of the services, never a word to type", () => {
    const check = newCheck("field", [{ event: "donation.received" }]);
    expect(check).toEqual({ kind: "field", field: "provider", equals: "kofi" });
    expect(conditionTitle(check)).toBe("The donation service is Ko-fi");
  });
});

describe("decision record 60: viewer points' big wins in a rule (S-17, S-09-wins)", () => {
  it("uses the game's own currency, one name when the triggers share it and none when they don't", () => {
    const slots: Trigger = { event: "points.slots_jackpot" };
    const heist: Trigger = { event: "points.big_heist" };
    const gameCurrency = (game: string): string => (game === "heist" ? "Gems" : "Coins");
    expect(pointsNameOf([slots], { gameCurrency })).toBe("Coins");
    expect(pointsNameOf([slots, heist], { gameCurrency })).toBeUndefined();
    expect(pointsNameOf([slots, heist], { gameCurrency: () => "Gems" })).toBe("Gems");
    expect(pointsNameOf([heist], {})).toBeUndefined();
  });
});

describe("rules that run other rules (S-17)", () => {
  it("finds them in nested steps, never the rule itself, and names at most three", () => {
    const run = (id: string): ActionNode => ({ type: "action", action: "rule.run", params: { rule: id } });
    const nested: ActionNode = { type: "parallel", branches: [send("hi"), { type: "sequence", steps: [send("hi"), run("boss")], stopOnError: false }] };
    const rules = [
      { id: "boss", name: "Boss", actions: run("boss") },
      { id: "a", name: "Raid night", actions: nested },
      { id: "c", name: "Other", actions: run("else") },
    ];
    expect(rulesThatRun("boss", rules)).toEqual(["Raid night"]);
    expect(runByWords(["A", "B", "C", "D", "E"])).toBe('"A", "B", "C" and 2 more run it, and those steps will stop working.');
    expect(deleteRuleWords(["Raid night"])).toMatch(/^"Raid night" runs it, and that step will stop working\. /);
  });
});

describe("decision record 48: showing and hiding the overlay, and ad breaks", () => {
  const w = (id: string, type: string, props: Record<string, unknown> = {}): PlayerWidget => ({
    id,
    type,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    layer: 0,
    visible: true,
    props,
  });

  it("lists each thing on the overlay once, and tells two with the same name apart", () => {
    const { parts } = overlayParts([
      {
        id: "main",
        name: "Main",
        widgets: [w("fx", "animation-stage", { lane: "effects" }), w("al", "animation-stage"), w("chat", "chat"), w("i1", "image"), w("i2", "image")],
      },
      { id: "brb", name: "Breaks", widgets: [w("chat", "chat"), w("i3", "image"), w("t", "text-label", { text: "Back soon" })] },
    ]);
    expect(parts.map((p) => [p.label, p.layouts.length, p.alerts])).toEqual([
      ["Alerts", 1, true],
      ["Chat", 2, false],
      ["Effects", 1, false],
      ["Image (Breaks)", 1, false],
      ["Image 1 (Main)", 1, false],
      ["Image 2 (Main)", 1, false],
      ["Text: Back soon", 1, false],
    ]);
  });

  it("offers commands first to run, and never the rule itself", () => {
    const rules = [
      { id: "a", name: "Raid night", kind: "custom" as const },
      { id: "b", name: "!hide", kind: "command" as const },
      { id: "me", name: "Ads", kind: "custom" as const },
    ];
    expect(runnable(rules, "me").map((r) => r.name)).toEqual(["!hide", "Raid night"]);
  });
});

describe("a command's price in the rule editor (UX-001 CMD-11): one locked row, the steps as the top list", () => {
  const price = { on: true, amount: 250, currency: "coins", short: "{user}, !hype costs {price} {currency}. You have {balance}." };
  const pointsCheck: Condition = { kind: "points", currency: "coins", amount: 250, short: price.short };
  const cooldown: Condition = { kind: "cooldown", per: "rule", seconds: 30, key: null, bypass: [] };
  const steps = [send("Hype!"), { type: "wait", ms: 2000 } as ActionNode, play("confetti")];
  /** As the Core's commandRuleParts builds it: the price taken first, the steps after it, the points check last. */
  const priced = (p: typeof price, own: ActionNode[] = steps, conditions: Condition[] = [cooldown, ...(p.on ? [pointsCheck] : [])]): Rule =>
    rule({
      id: "cmd-hype",
      name: "!hype",
      kind: "command",
      triggers: [{ event: "chat.command", command: { name: "hype", aliases: [] } }],
      conditions,
      actions: pricedActions(p, own),
      whileRunning: "parallel",
    });

  it("saves unchanged exactly as it was, and wraps a change again with the check last", () => {
    const r = priced(price);
    const draft = draftFromRule(r);
    expect(sameAsRule(draft, r)).toBe(true);
    expect(stored(draft, r)).toEqual(r);
    const more = {
      ...draft,
      actions: insertStep(draft.actions, [], 0, send("First!")),
      checks: [...draft.checks, { kind: "live", when: "live" } as Condition],
    };
    const sent = ruleFromDraft(more) as Pick<Rule, "actions" | "conditions">;
    expect(sent.actions).toEqual(pricedActions(price, [send("First!"), ...steps]));
    expect(sent.conditions).toEqual([cooldown, { kind: "live", when: "live" }, pointsCheck]);
    expect(sameAsRule(more, r)).toBe(false);
    // Read back, it is the same form again.
    const back = draftFromRule(stored(more, r));
    expect(back.actions).toEqual(more.actions);
    expect(back.checks).toEqual(more.checks);
  });

  it("can't be half removed: taking every step and check away keeps the price and its check", () => {
    const draft = draftFromRule(priced(price));
    const bare = { ...draft, actions: removeStep(removeStep(removeStep(draft.actions, [], 0), [], 0), [], 0), checks: [] };
    const sent = ruleFromDraft(bare) as Pick<Rule, "actions" | "conditions">;
    expect(sent.actions).toEqual(pricedActions(price, []));
    expect(sent.conditions).toEqual([pointsCheck]);
  });

  it("puts the price's check beside 'any check passes', not inside it", () => {
    const live: Condition = { kind: "live", when: "live" };
    const r = priced(price, steps, [{ kind: "any", conditions: [cooldown, live] }, pointsCheck]);
    const draft = draftFromRule(r);
    expect(draft.checksMode).toBe("any");
    expect(draft.checks).toEqual([cooldown, live]);
    expect(sameAsRule(draft, r)).toBe(true);
  });

  it("a price switched off keeps its step, which takes nothing, and has no check", () => {
    const off = { ...price, on: false };
    const r = priced(off);
    expect(r.conditions).toEqual([cooldown]);
    const draft = draftFromRule(r);
    expect(draft.price).toEqual(off);
    expect(draft.actions).toEqual({ type: "sequence", steps, stopOnError: false });
    expect(sameAsRule(draft, r)).toBe(true);
    expect(stored(draft, r)).toEqual(r);
    // A points check of its own (not the price's) stays one of the checks.
    const own: Condition = { ...pointsCheck, amount: 10 };
    const withOwn = draftFromRule(priced(off, steps, [cooldown, own]));
    expect(withOwn.checks).toEqual([cooldown, own]);
  });

  it("a command with no price, and any other rule, are shown as they are", () => {
    const plain = rule({ kind: "command", actions: pricedActions(null, steps), conditions: [cooldown] });
    const draft = draftFromRule(plain);
    expect(draft.price).toBeNull();
    expect(draft.actions).toBe(plain.actions);
    expect(sameAsRule(draft, plain)).toBe(true);
    // A custom rule that happens to take points first is not a command's price.
    const custom = rule({ kind: "custom", actions: pricedActions(price, steps), conditions: [pointsCheck] });
    expect(draftFromRule(custom).checks).toEqual([pointsCheck]);
    expect(draftFromRule(custom).actions).toBe(custom.actions);
  });

  it("keeps Stop the rule on the command's own steps", () => {
    const draft = draftFromRule(priced(price));
    const stop = { ...draft, actions: withStopOnError(draft.actions, true) };
    const sent = ruleFromDraft(stop) as Pick<Rule, "actions">;
    expect(sent.actions).toEqual({
      ...pricedActions(price, steps),
      steps: [(pricedActions(price, steps) as { steps: ActionNode[] }).steps[0], { type: "sequence", steps, stopOnError: true }],
    });
    expect(stopsOnError(draftFromRule({ ...priced(price), actions: sent.actions }).actions)).toBe(true);
  });

  it("finds a report's place in the form: the price is its row, the steps one level up", () => {
    const r = priced(price);
    expect(draftPath(r, ["steps", 0])).toBeNull();
    expect(draftPath(r, ["steps", 1, "steps", 2])).toEqual(["steps", 2]);
    expect(draftPath(r, ["steps", 1, "steps", 0, "branches", 1])).toEqual(["steps", 0, "branches", 1]);
    expect(draftPath(r, [])).toEqual([]);
    // Steps an older editor put beside the price's group.
    const beside = {
      ...r,
      actions: {
        type: "sequence",
        stopOnError: true,
        steps: [...(r.actions as { steps: ActionNode[] }).steps.slice(0, 1), send("a"), send("b")],
      } as ActionNode,
    };
    expect(draftFromRule(beside).actions).toEqual({ type: "sequence", steps: [send("a"), send("b")], stopOnError: false });
    expect(draftPath(beside, ["steps", 2])).toEqual(["steps", 1]);
    // No price: the same place.
    const plain = rule({ kind: "command", actions: pricedActions(null, steps) });
    expect(draftPath(plain, ["steps", 1])).toEqual(["steps", 1]);
  });
});

describe("decision record 65: Patreon and Fourthwall in a rule (S-17-triggers Supporters)", () => {
  it("offers only the services that send each trigger, keeping one chosen before", () => {
    const labels = (event: string, current?: Parameters<typeof fromChoices>[1]): string[] | undefined => fromChoices(event, current)?.map((c) => c.label);
    expect(labels("donation.received")).not.toContain("Patreon");
    expect(labels("donation.shop_order")).toEqual(["Any service", "Ko-fi", "Fourthwall", "Buy Me a Coffee"]);
    expect(labels("donation.shop_order", "tiltify")).toEqual(["Any service", "Ko-fi", "Fourthwall", "Buy Me a Coffee", "Tiltify"]);
  });
});

describe("decision record 55: the running order's triggers (S-17, stage 5 of 2026-12-23)", () => {
  const labels: RuleLabels = {
    ...NO_LABELS,
    showName: (id) => (id === "sh-friday1" ? "Friday" : undefined),
    partName: (show, part) => (show === "sh-friday1" && part === "pt-gamepl1" ? "Gameplay" : undefined),
  };

  it("says a trigger's show has been deleted, but not before the shows are known", () => {
    expect(triggerDetail({ event: "show.ended", show: "sh-gone001" }, labels)).toMatch(/has been deleted/);
    expect(triggerDetail({ event: "show.ended", show: "sh-gone001" }, NO_LABELS)).toBeNull();
  });
});
