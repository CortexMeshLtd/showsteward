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
  moveStep,
  newAction,
  newDraft,
  newGroup,
  newTrigger,
  problemTarget,
  readSampleAmount,
  newCheck,
  removeStep,
  replaceStep,
  reportPath,
  ruleFromDraft,
  runnable,
  sameAsRule,
  shapeOf,
  stepNumber,
  stepPath,
  stepsAt,
  stopsOnError,
  withStopOnError,
  type RuleDraft,
} from "./rule-form.js";
import { overlayParts } from "./overlay-parts.js";
import {
  ruleDoneRoute,
  noteRuleRoute,
  noteRuleSaved,
  routeForWindow,
  ruleEditorInstance,
  ruleReturnAfter,
  ruleRoute,
  ruleRouteOf,
  templateRoute,
} from "./rule-routes.js";
import {
  actionMenu,
  amountLabel,
  amountUnit,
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
import {
  columnOrder,
  eventWords,
  NEW_TRIGGERS,
  readUsedEntries,
  SERVICE_CHOICES,
  fromChoices,
  PAID_AGAIN_WORDS,
  stepDetail,
  stepVariables,
  triggerDetail,
  triggerGives,
  triggerHelp,
  triggerMenuGroups,
  triggerTitle,
  waitWords,
  variablesFor,
} from "./rule-words.js";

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

  it("notices a change, and a new rule has no id and a trimmed name", () => {
    const draft = draftFromRule(command);
    expect(sameAsRule({ ...draft, enabled: false }, command)).toBe(false);
    expect(sameAsRule({ ...draft, actions: insertStep(draft.actions, [], 2, send("x")) }, command)).toBe(false);
    expect(sameAsRule({ ...draft, name: ` ${draft.name} ` }, command)).toBe(true);
    const fresh = ruleFromDraft({ ...newDraft(), name: "  Raid welcome " });
    expect(fresh).not.toHaveProperty("id");
    expect(fresh).toMatchObject({ name: "Raid welcome", kind: "custom", conditions: [], actions: { type: "sequence", steps: [] } });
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

  it("moves within a list, ignores moves out of range, and removes", () => {
    const tree: ActionNode = { type: "sequence", steps: [send("a"), send("b"), send("c")], stopOnError: true };
    expect(stepsAt(moveStep(tree, [], 0, 2), [])).toEqual([send("b"), send("c"), send("a")]);
    expect(moveStep(tree, [], 0, 3)).toBe(tree);
    expect(moveStep(tree, [], 1, 1)).toBe(tree);
    expect([0, 1, 2].map((i) => stepNumber({ ...tree, steps: [send("a"), { type: "wait", ms: 1 }, send("c")] }, i))).toEqual([1, null, 2]);
    expect(removeStep(tree, [], 1)).toEqual({ type: "sequence", steps: [send("a"), send("c")], stopOnError: true });
  });

  it("works inside groups: together, one of, and first-that-fits lists", () => {
    const group = newGroup("parallel");
    let tree: ActionNode = { type: "sequence", steps: [group], stopOnError: false };
    const lists = innerLists(group, ["steps", 0]);
    expect(lists.map((l) => l.label)).toEqual(["Together 1", "Together 2"]);
    tree = insertStep(tree, lists[0]!.list, 0, send("in a branch"));
    expect(stepsAt(tree, ["steps", 0, "branches", 0])).toEqual([send("in a branch")]);
    expect(stepsAt(tree, ["steps", 0, "branches", 1])).toEqual([]);
    // The rest of the tree is untouched.
    expect(newGroup("parallel")).toEqual(group);

    const first: ActionNode = { type: "first", cases: [{ when: [], action: send("a") }], otherwise: null };
    expect(innerLists(first, []).map((l) => [l.label, l.list])).toEqual([
      ["Case 1", ["cases", 0, "action"]],
      ["Otherwise", ["otherwise"]],
    ]);
    expect(insertStep(first, ["otherwise"], 0, send("b"))).toEqual({ ...first, otherwise: { type: "sequence", steps: [send("b")], stopOnError: false } });
    expect(innerLists(newGroup("random"), [])[1]).toEqual({ list: ["choices", 1, "action"], label: "Choice 2", weight: 1 });
  });

  it("If an action fails: the top sequence's stopOnError, wrapping a lone step only to stop", () => {
    const one = send("a");
    expect(stopsOnError(one)).toBe(false);
    expect(withStopOnError(one, false)).toBe(one);
    expect(withStopOnError(one, true)).toEqual({ type: "sequence", steps: [one], stopOnError: true });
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

  it("reads the test's amount, and names a copy", () => {
    expect(readSampleAmount("£15.00")).toEqual({ ok: true, amount: 15, currency: "GBP" });
    expect(readSampleAmount(" 500 ")).toEqual({ ok: true, amount: 500 });
    expect(readSampleAmount("12,5 eur")).toEqual({ ok: true, amount: 12.5, currency: "EUR" });
    expect(readSampleAmount("")).toEqual({ ok: true });
    expect(readSampleAmount("lots")).toEqual({ ok: false, error: "Type an amount such as 15 or £15.00." });
    expect(copyRuleName("Big Ko-fi donation", new Set())).toBe("Big Ko-fi donation 2");
    expect(copyRuleName("Raid welcome 2", new Set(["Raid welcome 3"]))).toBe("Raid welcome 4");
  });
});

describe("the editor's words", () => {
  it("says the rule in plain words", () => {
    const draft = draftFromRule(
      rule({
        conditions: [
          { kind: "amount", field: "amount", min: 10, max: null, currency: "GBP" },
          { kind: "live", when: "live" },
        ],
        actions: { type: "sequence", steps: [send("Thank you {user}"), { type: "wait", ms: 8000 }], stopOnError: false },
      }),
    );
    const words = plainWords(draft, NO_LABELS);
    expect(words).toMatch(/^In plain words: when a donation arrives, if .+ and .+, .+\.$/);
    expect(plainWords(newDraft(), NO_LABELS)).toBe("Add a trigger to say when this rule runs.");
  });

  it("turns a test run into the mock-up's result lines", () => {
    const draft = draftFromRule(
      rule({
        conditions: [{ kind: "live", when: "live" }],
        actions: { type: "sequence", steps: [send("hi"), { type: "wait", ms: 8000 }, send("bye")], stopOnError: false },
      }),
    );
    const step = (path: string, type: "action" | "wait", startMs: number, endMs: number, extra = {}) => ({
      path,
      type,
      action: type === "wait" ? null : "chat.send",
      startMs,
      endMs,
      status: "done" as const,
      note: null,
      reason: null,
      ...extra,
    });
    const result: RuleTestResult = {
      fired: true,
      reason: null,
      eventType: "donation.received",
      checks: [{ index: 0, pass: true, reason: null }],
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
          step("actions.steps[0]", "action", 0, 500, { note: 'Chat: "hi"' }),
          step("actions.steps[1]", "wait", 500, 8500),
          step("actions.steps[2]", "action", 8500, 8500, { status: "failed", reason: "Not signed in" }),
        ],
      },
    };
    const lines = testLines(result, draft, NO_LABELS, 0);
    expect(lines.map((l) => l.look)).toEqual(["done", "done", "done", "wait", "failed"]);
    expect(lines[0]!.text).toMatch(/^Trigger matched: /);
    expect(lines[1]!.text).toMatch(/^Check passed: /);
    expect(lines[2]!.text).toBe(`1 · Chat: "hi"`);
    expect(lines[3]!.text).toBe("Waited 8 seconds");
    // Waits are not numbered: the step after one is 2, as in the mock-up.
    expect(lines[4]!.text).toMatch(/^2 · .+: Not signed in$/);
  });

  it("offers only the actions the Core has, music among them, and marking a reward needs a reward that can be marked", () => {
    const installed = new Set(["chat.send", "obs.switch-scene", "sound.play", "twitch.shoutout", "twitch.reward-done", "music.control"]);
    const menu = actionMenu(installed, false);
    const offered = menu.flatMap((g) => g.items.filter((i) => !i.unavailable).map((i) => i.action));
    expect(offered).toEqual(["sound.play", "chat.send", "music.control", "obs.switch-scene", "twitch.shoutout"]);
    const later = menu.flatMap((g) => g.items.filter((i) => i.unavailable).map((i) => [i.label, i.unavailable]));
    expect(later).toEqual([["Mark a reward as done", "Only for a rule started by a channel point reward."]]);
    expect(actionMenu(installed, false, null).flatMap((g) => g.items.filter((i) => !i.unavailable).map((i) => i.action))).toContain("twitch.reward-done");
    expect(actionMenu(new Set(["chat.send"]), false).flatMap((g) => g.items.map((i) => i.action))).toEqual(["chat.send"]);
  });

  it("offers showing a chat message on stream only to a rule a chat message starts, and pinning to any", () => {
    const installed = new Set(["chat.highlight.show", "chat.highlight.hide", "chat.pin"]);
    const items = (hasChat: boolean) =>
      actionMenu(installed, false, undefined, hasChat)
        .flatMap((g) => g.items)
        .filter((i) => i.action.startsWith("chat."));
    expect(items(true).map((i) => [i.label, !!i.unavailable])).toEqual([
      ["Show a chat message on stream", false],
      ["Hide the chat highlight", false],
      ["Pin a chat message", false],
    ]);
    expect(items(false).find((i) => i.action === "chat.highlight.show")?.unavailable).toBeTruthy();
  });

  it("names the new checks and actions", () => {
    const words = (c: Condition) => conditionTitle(c);
    expect(words({ kind: "timeOfDay", from: "22:00", to: "02:00" })).toBe("The time is between 22:00 and 02:00");
    expect(words({ kind: "obsScene", scenes: ["Gaming", "Chat"], is: false })).toBe('The OBS scene is not "Gaming" or "Chat"');
    expect(words({ kind: "not", condition: { kind: "any", conditions: [{ kind: "live", when: "live" }] } })).toBe("None of: the stream is live");
    const labels = { ...NO_LABELS, soundName: () => "Airhorn" };
    const act = (action: string, params: Record<string, unknown>): ActionNode => ({ type: "action", action, params });
    expect(stepTitle(act("sound.play", { sound: { source: "library", id: "airhorn" } }), labels)).toBe('Play the sound "Airhorn"');
    expect(stepTitle(act("twitch.shoutout", { who: "viewer" }), labels)).toBe("Shout out the viewer");
    expect(stepTitle(act("twitch.reward-done", { status: "canceled" }), labels)).toBe("Refund the reward");
  });

  it("offers shield mode under Chat safety, on, off or the other way (S-17)", () => {
    const group = actionMenu(new Set(["twitch.shield-mode"]), false).find((g) => g.heading === "Chat safety");
    expect(group?.items.map((i) => [i.label, !!i.unavailable])).toEqual([["Turn shield mode on or off", false]]);
    const act = (to: string): ActionNode => ({ type: "action", action: "twitch.shield-mode", params: { to } });
    expect(["on", "off", "toggle"].map((to) => stepTitle(act(to), NO_LABELS))).toEqual([
      "Turn shield mode on",
      "Turn shield mode off",
      "Turn shield mode on or off",
    ]);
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

describe("rule editor routes and where Done goes", () => {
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

  it("goes back to the alert or command editor it was opened from, otherwise Automation", () => {
    const fromAlert = ruleReturnAfter(null, "#alerts/alert-cheer", "#automation/rule/alert-cheer/add-check");
    expect(fromAlert).toEqual({ forId: "alert-cheer", to: "#alerts/alert-cheer" });
    // Moving within the same rule keeps the way back.
    expect(ruleReturnAfter(fromAlert, "#automation/rule/alert-cheer/add-check", "#automation/rule/alert-cheer")).toEqual(fromAlert);
    expect(ruleReturnAfter(fromAlert, "#automation", "#automation/rule/r2")).toEqual({ forId: "r2", to: "#automation" });
    expect(ruleReturnAfter(fromAlert, "#automation", "#alerts")).toBe(fromAlert);

    noteRuleRoute("#commands/c1", "#automation/rule/new");
    noteRuleSaved("r9");
    expect(ruleDoneRoute("r9")).toBe("#commands/c1");
    expect(ruleDoneRoute("someone-else")).toBe("#automation");
  });

  it("keeps the same editor when a new rule's first save moves the route to its id", () => {
    const open = ruleEditorInstance(null, ruleRouteOf("#automation/rule/new/from-raid-thanks"), 1);
    expect(open?.key).toBe(1);
    // Before the save, the id is someone else's: a fresh editor.
    expect(ruleEditorInstance(open, ruleRouteOf("#automation/rule/r7"), 2)?.key).toBe(2);
    const saved = { ...open!, savedAs: "r7" };
    const after = ruleEditorInstance(saved, ruleRouteOf("#automation/rule/r7"), 2);
    expect(after?.key).toBe(1);
    expect(ruleEditorInstance(after, ruleRouteOf("#automation/rule/r7"), 3)).toBe(after);
    // Another new rule, or "Add a …" on this one, opens a fresh editor.
    expect(ruleEditorInstance(after, ruleRouteOf("#automation/rule/new"), 3)?.key).toBe(3);
    expect(ruleEditorInstance(after, ruleRouteOf("#automation/rule/r7/add-check"), 3)?.key).toBe(3);
    expect(ruleEditorInstance(after, null, 3)).toBeNull();
  });
});

describe("decision record 51: donations in a rule (S-17)", () => {
  it("names the service in words, as its trigger's From and as a check, and offers each payment's own variables and details", () => {
    const from: Trigger = { event: "donation.received", from: "twitch-charity" };
    expect([triggerTitle(from, NO_LABELS), triggerDetail(from, NO_LABELS)]).toEqual(["A Twitch charity donation arrives", null]);
    expect(triggerDetail({ event: "donation.received" }, NO_LABELS)).toBe("From any service");
    expect(SERVICE_CHOICES.map((c) => c.label)).toEqual([
      "Any service",
      "Ko-fi",
      "Tiltify",
      "DonorDrive",
      "Twitch charity",
      "StreamElements",
      "Streamlabs",
      "Patreon",
      "Fourthwall",
    ]);
    // A new check on the service is already one of them, never a word to type.
    const check = newCheck("field", [{ event: "donation.received" }]);
    expect(check).toEqual({ kind: "field", field: "provider", equals: "kofi" });
    expect(conditionTitle(check)).toBe("The donation service is Ko-fi");

    const member: Trigger = { event: "donation.membership" };
    expect(variablesFor([member])).toEqual(expect.arrayContaining(["user", "tier", "joined", "amount", "message", "service"]));
    expect(variablesFor([{ event: "donation.shop_order" }])).toContain("items");
    expect(shapeOf([member])).toMatchObject({ amounts: ["amount"], viewer: false, details: ["tier", "first"] });
    expect(newCheck("amount", [member])).toMatchObject({ field: "amount", currency: "GBP" });
  });
});

describe("decision record 60: viewer points' big wins in a rule (S-17, S-09-wins)", () => {
  it("lists them under Viewer points, with what was won and bet to check and the engine's variables", () => {
    const groups = triggerMenuGroups(["stream.started", "points.big_heist", "points.slots_jackpot"].map((type) => ({ type, label: type })));
    expect(groups.map((g) => [g.heading, g.column, g.events.map((e) => e.type)])).toEqual([
      ["Stream and you", 2, ["stream.started"]],
      ["Viewer points", 2, ["points.slots_jackpot", "points.big_heist"]],
    ]);
    const slots: Trigger = { event: "points.slots_jackpot" };
    const heist: Trigger = { event: "points.big_heist" };
    expect(shapeOf([slots])).toEqual({ amounts: ["won", "bet"], texts: [], viewer: true, details: [] });
    expect(shapeOf([heist]).amounts).toEqual(["won"]);
    const check = newCheck("amount", [heist]);
    expect(check).toEqual({ kind: "amount", field: "won", min: 5000, max: null, currency: null });
    expect(conditionTitle(check, "Coins")).toBe("The number of Coins won is 5,000 or more");
    // The streamer's own name for the game's currency, not always Coins; "points" while it isn't known.
    expect(conditionTitle(check, "Gems")).toBe("The number of Gems won is 5,000 or more");
    expect(conditionTitle({ kind: "amount", field: "bet", min: 50, max: null, currency: null }, "Gems")).toBe("The number of Gems bet is 50 or more");
    expect(conditionTitle(check)).toBe("The number of points won is 5,000 or more");
    expect(conditionTitle({ kind: "not", condition: check }, "Gems")).toBe("Not: the number of Gems won is 5,000 or more");
    expect([amountLabel("won", "gems"), amountLabel("bet"), amountLabel("bits", "Gems")]).toEqual(["Gems won", "Points bet", "Bits"]);
    // Beside the number the name stays as the streamer wrote it.
    expect([amountUnit("won", "Gems"), amountUnit("bet"), amountUnit("bits", "Gems")]).toEqual(["Gems won", "points bet", "bits"]);
    // Each trigger's game has its own currency: one name when they share it, none when they don't.
    const gameCurrency = (game: string): string => (game === "heist" ? "Gems" : "Coins");
    expect(pointsNameOf([heist], { gameCurrency })).toBe("Gems");
    expect(pointsNameOf([slots], { gameCurrency })).toBe("Coins");
    expect(pointsNameOf([slots, heist], { gameCurrency })).toBeUndefined();
    expect(pointsNameOf([slots, heist], { gameCurrency: () => "Gems" })).toBe("Gems");
    expect(pointsNameOf([heist], {})).toBeUndefined();
    const draft = { triggers: [heist], checks: [check], checksMode: "all" as const, actions: { type: "sequence" as const, steps: [], stopOnError: false } };
    expect(plainWords(draft, { ...NO_LABELS, gameCurrency })).toContain("if the number of Gems won is 5,000 or more");
    expect(variablesFor([slots])).toEqual(expect.arrayContaining(["user", "won", "bet", "currency"]));
    expect(variablesFor([heist])).toEqual(expect.arrayContaining(["user", "won", "currency", "crew", "winners"]));
  });
});

describe("decision record 38: the new triggers and Twitch actions (S-17-triggers, S-17-actions)", () => {
  const ev = (...types: string[]) => types.map((type) => ({ type, label: type }));

  it("lays the trigger menu out in the mock-up's columns, with the new triggers in Viewers and Twitch, each New", () => {
    const groups = triggerMenuGroups(
      ev(
        "twitch.follow",
        "twitch.watch_streak",
        "twitch.mod_anniversary",
        "chat.message",
        "twitch.ban",
        "twitch.channel.updated",
        "twitch.goal.end",
        "twitch.shoutout.received",
        "stream.started",
        "obs.something",
      ),
    );
    expect(groups.map((g) => [g.heading, g.column, g.events.map((e) => e.type)])).toEqual([
      ["Viewers", 0, ["twitch.follow", "twitch.watch_streak", "twitch.mod_anniversary"]],
      ["Twitch", 1, ["twitch.shoutout.received", "twitch.channel.updated", "twitch.goal.end"]],
      ["Chat", 2, ["chat.message", "twitch.ban"]],
      ["Stream and you", 2, ["stream.started", "obs.something"]],
    ]);
    expect([...NEW_TRIGGERS].map((e) => eventWords(e, NO_LABELS))).toEqual([
      "Someone shares a watch streak",
      "Someone upgrades a gifted or Prime sub",
      "Someone pays a gifted sub forward",
      "Someone shares a new bits badge",
      "A mod shares their mod anniversary",
      "Another channel shouts you out",
      "The title or category changes",
      "A Twitch goal starts",
      "A Twitch goal moves on",
      "A Twitch goal ends",
      "An ad break is about to start",
      "An ad break ends",
      "Someone joins or renews a membership",
      "Someone buys from your shop",
      "Someone commissions you on Ko-fi",
      "Someone buys gifts for chat on Fourthwall",
      "A member changes tier",
      "A membership ends",
      "A gift draw starts on Fourthwall",
      "A gift draw ends on Fourthwall",
      "The wheel lands",
      "Someone hits the slots jackpot",
      "A heist crew takes home a big win",
      // S-O16.
      "A goal bar reaches its target",
      "Someone uses one of Twitch's own rewards",
      "Someone uses a Power-up",
      // Decision 68.
      "A giveaway opens",
      "Someone enters a giveaway",
      "A giveaway's entries close",
      "A giveaway winner is drawn",
      "A giveaway winner is accepted",
      "A giveaway is cancelled",
      // Decision record 55.
      "The show starts",
      "A part of the show starts",
      "The show ends",
    ]);
    expect(NEW_TRIGGERS.has("twitch.follow")).toBe(false);
    // "New until you have used them once": what is remembered, and nothing when it cannot be read.
    expect([...readUsedEntries('["trigger:twitch.goal.end", 3]')]).toEqual(["trigger:twitch.goal.end"]);
    expect(readUsedEntries("not json").size).toBe(0);
  });

  it("words Watch, Goal and From, gives the mock-up's variables, and keeps the options through the form", () => {
    expect(triggerTitle({ event: "twitch.channel.updated", watch: "category" }, NO_LABELS)).toBe("The category changes");
    expect(triggerTitle({ event: "twitch.channel.updated" }, NO_LABELS)).toBe("The title or category changes");
    expect(triggerDetail({ event: "twitch.goal.progress", goal: "follow" }, NO_LABELS)).toBe("Followers goal");
    expect(triggerDetail({ event: "twitch.goal.begin" }, NO_LABELS)).toBe("Any goal");
    expect(triggerDetail({ event: "twitch.sub.upgraded", upgrade: "prime" }, NO_LABELS)).toBe("From Prime");
    expect(triggerDetail({ event: "twitch.shoutout.received" }, NO_LABELS)).toMatch(/^Any channel\. Gives \{user\} \(the channel\) and \{viewers\}/);
    expect(triggerHelp("twitch.channel.updated")).toBe("On Twitch, by you, a mod, a rule, or Twitch's own site.");
    expect(triggerGives([{ event: "twitch.channel.updated" }])).toEqual(["title", "category", "old_category", "old_title"]);
    expect(variablesFor([{ event: "twitch.goal.end" }])).toEqual(["goal", "current", "target"]);
    expect(variablesFor([{ event: "twitch.sub.upgraded" }])).toEqual(["user", "kind", "tier"]);
    expect(variablesFor([{ event: "twitch.watch_streak" }])).toEqual(["user", "streak", "message"]);
    expect(triggerGives([{ event: "twitch.follow" }])).toBeNull();
    const withOptions = rule({
      triggers: [
        { event: "twitch.channel.updated", watch: "title" },
        { event: "twitch.goal.end", goal: "new_bit" },
        { event: "twitch.sub.upgraded", upgrade: "gift" },
      ],
    });
    expect(ruleFromDraft(draftFromRule(withOptions)).triggers).toEqual(withOptions.triggers);
  });

  it("offers the four Twitch actions as New, words them as the mock-up does, and {clip_url} after a clip", () => {
    const installed = new Set(["twitch.shoutout", "twitch.set-title", "twitch.set-category", "twitch.clip", "twitch.marker", "obs.switch-scene"]);
    const twitch = actionMenu(installed, false).find((g) => g.heading === "Twitch")!;
    expect(twitch.items.map((i) => [i.label, i.isNew === true])).toEqual([
      ["Shout out a channel", false],
      ["Set the stream title", true],
      ["Set the category", true],
      ["Make a clip", true],
      ["Add a stream marker", true],
    ]);
    expect(columnOrder(actionMenu(installed, false)).map((g) => [g.heading, g.column])).toEqual([
      ["Twitch", 0],
      ["OBS", 1],
    ]);
    const act = (action: string, params: Record<string, unknown> = {}): ActionNode => ({ type: "action", action, params });
    expect(stepTitle(act("twitch.set-title", { title: "{args}" }), NO_LABELS)).toBe('Set the stream title to "{args}"');
    expect(stepDetail(act("twitch.set-title", { title: "x" }), NO_LABELS)).toBe("On Twitch · up to 140 characters");
    expect(stepTitle(act("twitch.set-category", { category: "Just Chatting" }), NO_LABELS)).toBe('Set the category to "Just Chatting"');
    expect(stepDetail(act("twitch.clip"), NO_LABELS)).toBe("On Twitch, while you are live · later actions can use {clip_url}");
    expect(stepDetail(act("twitch.marker", { note: "Boss: {args}" }), NO_LABELS)).toBe('Note: "Boss: {args}" · on Twitch, while you are live');
    expect(stepVariables({ type: "sequence", steps: [act("twitch.clip"), act("chat.send", { text: "" })], stopOnError: false })).toEqual(["clip_url"]);
    expect(stepVariables(act("chat.send"))).toEqual([]);
    // A title or category left empty stops the save, and says where.
    const draft = {
      ...newDraft(),
      name: "Boss",
      triggers: [{ event: "manual.fired" }],
      actions: { type: "sequence" as const, steps: [act("twitch.set-title", { title: " " })], stopOnError: false },
    };
    expect(draftGaps(draft).map((g) => g.text)).toEqual(["Type the new stream title."]);
  });
});

describe("rules that run other rules (S-17)", () => {
  it("finds them in nested steps, and the delete question names them", () => {
    const run = (id: string): ActionNode => ({ type: "action", action: "rule.run", params: { rule: id } });
    const chat: ActionNode = { type: "action", action: "chat.send", params: { text: "hi" } };
    const nested: ActionNode = { type: "parallel", branches: [chat, { type: "sequence", steps: [chat, run("boss")], stopOnError: false }] };
    const rules = [
      { id: "boss", name: "Boss", actions: run("boss") },
      { id: "a", name: "Raid night", actions: nested },
      { id: "b", name: "Big cheer", actions: run("boss") },
      { id: "c", name: "Other", actions: run("else") },
    ];
    expect(rulesThatRun("boss", rules)).toEqual(["Raid night", "Big cheer"]);
    expect(deleteRuleWords([])).toMatch(/^The rule and how often it ran are removed/);
    expect(deleteRuleWords(["Raid night"])).toMatch(/^"Raid night" runs it, and that step will stop working\. The rule/);
    expect(runByWords(["A", "B"])).toBe('"A" and "B" run it, and those steps will stop working.');
    expect(runByWords(["A", "B", "C", "D", "E"])).toBe('"A", "B", "C" and 2 more run it, and those steps will stop working.');
    // A rule that is gone is never called by its id.
    expect(stepTitle(run("3f9a-77"), NO_LABELS)).not.toContain("3f9a-77");
  });
});

describe("decision record 48: showing and hiding the overlay, and ad breaks", () => {
  const NONE = { animation: null, scene: null };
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

  it("words the action, and wants to know what to show or hide", () => {
    const labels: RuleLabels = { ...NO_LABELS, widgetName: (id) => (id === "chat" ? "Chat" : undefined), layoutName: () => "Breaks" };
    const act = (params: Record<string, unknown>): ActionNode => ({ type: "action", action: "overlay.widget.show", params });
    const said = (params: Record<string, unknown>) => [stepTitle(act(params), labels), stepDetail(act(params), labels)];
    expect(said({ widget: "*", to: "off" })).toEqual(["Hide the whole overlay", null]);
    expect(said({ widget: "*", to: "off", forMs: 90_000 })).toEqual(["Hide the whole overlay", "For 1 minute 30 seconds, then back"]);
    expect(said({ widget: "chat", to: "on", forMs: 20_000 })).toEqual(["Show Chat", "On every layout that has it, for 20 seconds, then back"]);
    expect(said({ widget: "chat", layout: "brb" })).toEqual(["Show or hide Chat", "On the Breaks layout"]);
    expect(said({ widget: "gone", to: "off" })[0]).toBe("Hide something on the overlay");
    const draft = { ...newDraft(), name: "Ads", triggers: [newTrigger("twitch.ad_break.soon")], actions: newAction("overlay.widget.show", NONE) };
    expect(draftGaps(draft).map((g) => g.text)).toEqual(["Choose what to show or hide."]);
  });

  it("says how long before the ad, and keeps it", () => {
    const soon = newTrigger("twitch.ad_break.soon");
    expect(soon).toEqual({ event: "twitch.ad_break.soon", before: 60 });
    expect(triggerTitle({ ...soon, before: 90 }, NO_LABELS)).toBe("An ad break is 1 minute 30 seconds away");
    expect(plainWords({ triggers: [{ event: "twitch.ad_break.ended" }], checks: [], checksMode: "all", actions: newAction("rule.run", NONE) }, NO_LABELS)).toBe(
      "In plain words: when an ad break ends, run a command or another rule.",
    );
    expect(triggerGives([soon])).toEqual(["ad_left", "ad_in", "ad_length"]);
    expect(triggerGives([{ event: "twitch.ad_break.started" }])).toEqual(["ad_left", "ad_length"]);
    expect([500, 1000, 8040, 90_000].map((ms) => waitWords(ms / 1000))).toEqual(["0.5 seconds", "1 second", "8 seconds", "1 minute 30 seconds"]);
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

  it("shows the steps without the price's group, and the checks without the price's check", () => {
    const r = priced(price);
    const draft = draftFromRule(r);
    expect(draft.price).toEqual(price);
    expect(draft.actions).toEqual({ type: "sequence", steps, stopOnError: false });
    expect(draft.checks).toEqual([cooldown]);
    expect(stepsAt(draft.actions, []).map((s) => s.type)).toEqual(["action", "wait", "action"]);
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
  it("puts memberships and what supporters do in the Supporters group, and names each trigger with its From and Payments", () => {
    const ev = (...types: string[]) => types.map((type) => ({ type, label: type }));
    const groups = triggerMenuGroups(
      ev(
        "donation.received",
        "donation.membership",
        "donation.chat_gift",
        "supporter.membership_changed",
        "supporter.membership_ended",
        "supporter.gift_draw_started",
        "supporter.gift_draw_ended",
      ),
    );
    expect(groups.map((g) => [g.heading, g.events.map((e) => e.type)])).toEqual([
      ["Viewers", ["donation.received", "donation.chat_gift"]],
      [
        "Supporters",
        ["donation.membership", "supporter.membership_changed", "supporter.membership_ended", "supporter.gift_draw_started", "supporter.gift_draw_ended"],
      ],
    ]);
    const title = (t: Trigger): string => triggerTitle(t, NO_LABELS);
    expect(title({ event: "donation.membership", paid: "again" })).toBe(PAID_AGAIN_WORDS);
    expect(title({ event: "donation.membership", paid: "new", from: "patreon" })).toBe("Someone becomes a Patreon member");
    expect(title({ event: "donation.shop_order", from: "fourthwall" })).toBe("Someone buys from your Fourthwall shop");
    expect(title({ event: "supporter.membership_ended", from: "patreon" })).toBe("A Patreon membership ends");
  });

  it("offers only the services that send each trigger, keeping one chosen before", () => {
    const labels = (event: string, current?: Parameters<typeof fromChoices>[1]): string[] | undefined => fromChoices(event, current)?.map((c) => c.label);
    expect(labels("donation.received")).not.toContain("Patreon");
    expect(labels("donation.membership")).toEqual(["Any service", "Ko-fi", "Patreon", "Fourthwall"]);
    expect(labels("donation.shop_order")).toEqual(["Any service", "Ko-fi", "Fourthwall"]);
    expect(labels("supporter.membership_changed")).toEqual(["Any service", "Patreon", "Fourthwall"]);
    expect(labels("donation.shop_order", "tiltify")).toEqual(["Any service", "Ko-fi", "Fourthwall", "Tiltify"]);
    expect(fromChoices("supporter.gift_draw_started")).toBeNull();
  });

  it("gives each new trigger its own variables, and a draw has no viewer", () => {
    expect(variablesFor([{ event: "donation.chat_gift" }])).toEqual(expect.arrayContaining(["user", "count", "item", "amount"]));
    expect(variablesFor([{ event: "supporter.membership_changed" }])).toEqual(expect.arrayContaining(["user", "tier", "change"]));
    expect(variablesFor([{ event: "supporter.gift_draw_ended" }])).toEqual(expect.arrayContaining(["item", "count", "winners"]));
    expect(variablesFor([{ event: "supporter.gift_draw_ended" }])).not.toContain("user");
    expect(triggerHelp("donation.membership", "again")).toMatch(/no alert/);
  });
});

describe("decision record 55: the running order's triggers (S-17, stage 5 of 2026-12-23)", () => {
  const labels: RuleLabels = {
    ...NO_LABELS,
    showName: (id) => (id === "sh-friday1" ? "Friday" : undefined),
    partName: (show, part) => (show === "sh-friday1" && part === "pt-gamepl1" ? "Gameplay" : undefined),
  };

  it("sit under Running order, say which show and part, and give {show} and {part} with no viewer", () => {
    const groups = triggerMenuGroups(["show.ended", "show.started", "show.part_started", "stream.started"].map((type) => ({ type, label: type })));
    expect(groups.map((g) => [g.heading, g.events.map((e) => e.type)])).toEqual([
      ["Stream and you", ["stream.started"]],
      ["Running order", ["show.started", "show.part_started", "show.ended"]],
    ]);
    expect(triggerTitle({ event: "show.started" }, labels)).toBe("The show starts");
    expect(triggerTitle({ event: "show.started", show: "sh-friday1" }, labels)).toBe('The show "Friday" starts');
    expect(triggerTitle({ event: "show.part_started", show: "sh-friday1", part: "pt-gamepl1" }, labels)).toBe('The part "Gameplay" of "Friday" starts');
    expect(triggerTitle({ event: "show.part_started", show: "sh-friday1" }, labels)).toBe('A part of "Friday" starts');
    expect(triggerTitle({ event: "show.ended", show: "sh-friday1" }, labels)).toBe('The show "Friday" ends');
    expect(triggerDetail({ event: "show.part_started" }, labels)).toBe("Any show, any part");
    expect(triggerDetail({ event: "show.part_started", show: "sh-friday1" }, labels)).toBe("Any part");
    expect(triggerDetail({ event: "show.ended", show: "sh-gone001" }, labels)).toMatch(/has been deleted/);
    // Before the shows have come, nothing is said about a deleted one.
    expect(triggerDetail({ event: "show.ended", show: "sh-gone001" }, NO_LABELS)).toBeNull();
    expect(variablesFor([{ event: "show.part_started" }])).toEqual(["show", "part"]);
    expect(variablesFor([{ event: "show.started" }])).toEqual(["show"]);
    expect(triggerGives([{ event: "show.ended" }])).toEqual(["show", "part"]);
    expect(shapeOf([{ event: "show.started" }]).viewer).toBe(false);
    expect(triggerHelp("show.part_started")).toMatch(/can't move the show itself/);
  });
});
