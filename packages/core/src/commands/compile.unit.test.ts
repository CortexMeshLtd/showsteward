/**
 * compile.ts with a command's whole list of steps (UX-001): a command is read as its settings, its
 * own steps and what else its rule has, and built again from them without losing its price (decision
 * record 60), its built-in checks, its other names, its cooldowns, or anything the rule editor added.
 */
import { describe, expect, it } from "vitest";
import { commandStepsOf, POINTS_TAKE_ACTION, pricedActions, type CommandPrice } from "@showsteward/protocol";
import type { ActionNode, Condition, Rule } from "../engine/index.js";
import { commandRuleParts, formSteps, patchSteps, readCommand, SHARED_COOLDOWN_KEY } from "./compile.js";
import { parseCommand, type ChatCommand } from "./definitions.js";

const shared = { sharedCooldownSeconds: 3, sharedUserCooldownSeconds: 0 };
const price: CommandPrice = { on: true, amount: 250, currency: "coins", short: "{user}, !hype costs {price} {currency}." };

const say = (text: string): ActionNode => ({ type: "action", action: "chat.send", params: { text } });
const reply = (text: string): ActionNode => ({ type: "action", action: "chat.command-reply", params: { text } });
const wait = (ms: number): ActionNode => ({ type: "wait", ms });
const scene = (name: string): ActionNode => ({ type: "action", action: "obs.switch-scene", params: { scene: name } });
const animation: ActionNode = {
  type: "action",
  action: "overlay.animation",
  params: { animation: "confetti-burst", lane: "effects", sound: { source: "animation", volume: 1 }, wait: false },
};

const base: ChatCommand = {
  id: "hype",
  name: "hype",
  aliases: ["hypetrain", "letsgo"],
  reply: "",
  permission: "subscribers",
  cooldownSeconds: 30,
  userCooldownSeconds: 120,
  enabled: true,
  animation: null,
  sound: { source: "animation" },
  soundVolume: 1,
  modsSkipCooldown: true,
  liveOnly: true,
  readAloud: null,
  price,
};

/** A whole rule, as the store keeps it. */
function ruleOf(parts: ReturnType<typeof commandRuleParts>, tags: string[] = []): Rule {
  return { id: "hype", ...parts, meta: { createdAt: 1, updatedAt: 2, description: "", group: null, tags } } as Rule;
}

const fourteen: ActionNode[] = [
  { type: "action", action: "music.control", params: { do: "lower", percent: 20, seconds: 0.5 } },
  animation,
  reply("{user} started the hype. That's {count} times now."),
  { type: "action", action: "sound.play", params: { sound: { source: "library", id: "soft-chime" }, volume: 0.8 } },
  say("HYPE! {user} just set off the hype horn."),
  wait(3000),
  scene("BRB"),
  { type: "action", action: "overlay.widget.show", params: { widget: "*", to: "off" } },
  { type: "action", action: "read-aloud", params: { voice: null, speed: 1, volume: 1, read: "message", text: "", minAmount: null } },
  { type: "action", action: "counter.add", params: { counter: "hypes" } },
  say("Double Coins are on."),
  wait(60_000),
  say("Double Coins are over."),
  scene("Live Scene"),
];

describe("a command saved from its whole list of steps (UX-001)", () => {
  it("keeps every step in order, inside the price, with the price's check last and the built-in checks first", () => {
    const parts = commandRuleParts({ ...base, steps: fourteen }, shared);
    expect(parts.actions).toEqual(pricedActions(price, fourteen));
    const top = parts.actions as Extract<ActionNode, { type: "sequence" }>;
    expect(top.steps[0]).toMatchObject({ type: "action", action: POINTS_TAKE_ACTION, params: price });
    expect(commandStepsOf(parts.actions)).toEqual({ price, steps: fourteen, stopOnError: false });
    // Live, "typed something" (a Read aloud step reads what they typed), who, own cooldowns, shared, then the price.
    expect(parts.conditions.map((c) => c.kind)).toEqual(["live", "text", "role", "cooldown", "cooldown", "cooldown", "points"]);
    expect(parts.conditions.at(-1)).toEqual({ kind: "points", currency: "coins", amount: 250, short: price.short });
    expect(parts.triggers).toEqual([{ event: "chat.command", command: { name: "hype", aliases: ["hypetrain", "letsgo"] } }]);
  });

  it("reads all 14 steps back, with the price on and the amount, and builds the same rule again", () => {
    const rule = ruleOf(commandRuleParts({ ...base, steps: fourteen }, shared));
    const view = readCommand(rule, shared);
    expect(view.editable).toBe(true);
    expect(view.simple).toBe(false);
    expect(view.command.steps).toEqual(fourteen);
    expect(view.command.price).toEqual(price);
    expect(view.command).toMatchObject({
      aliases: ["hypetrain", "letsgo"],
      permission: "subscribers",
      cooldownSeconds: 30,
      userCooldownSeconds: 120,
      liveOnly: true,
    });
    expect(view.command.extraChecks).toEqual([]);
    // The old form's fields, read from the steps (for lists and older callers).
    expect(view.command).toMatchObject({ animation: "confetti-burst", reply: "{user} started the hype. That's {count} times now." });
    const again = commandRuleParts(view.command, shared);
    expect(again.actions).toEqual(rule.actions);
    expect(again.conditions).toEqual(rule.conditions);
  });

  it("keeps triggers and checks the rule editor added, and its Running settings and name", () => {
    const made = commandRuleParts({ ...base, steps: fourteen }, shared);
    const extraChecks: Condition[] = [
      { kind: "timeOfDay", from: "18:00", to: "23:30" },
      { kind: "obsScene", scenes: ["Live Scene"], is: true },
    ];
    const rule = ruleOf({
      ...made,
      name: "Hype horn",
      triggers: [...made.triggers, { event: "manual.fired" }],
      conditions: [...made.conditions.slice(0, -1), ...extraChecks, made.conditions.at(-1) as Condition],
      whileRunning: "queue",
    });
    const view = readCommand(rule, shared);
    expect(view.editable).toBe(true);
    expect(view.command.extraTriggers).toEqual([{ event: "manual.fired" }]);
    expect(view.command.extraChecks).toEqual(extraChecks);
    expect(view.command.kept).toEqual({ whileRunning: "queue", alsoPlayAlert: true, ruleName: "Hype horn", stopOnError: false });
    // Saved again from its own editor with one more message: nothing else changes.
    const steps = [...fourteen, say("One more")];
    const again = commandRuleParts({ ...view.command, steps }, shared);
    expect(again).toMatchObject({ name: "Hype horn", whileRunning: "queue", triggers: rule.triggers, conditions: rule.conditions });
    expect(commandStepsOf(again.actions).steps).toEqual(steps);
  });

  it("finds a price an older rule editor moved among the steps, and opens the group it ran out", () => {
    const made = commandRuleParts({ ...base, steps: [reply("hi"), say("there")] }, shared);
    const top = made.actions as Extract<ActionNode, { type: "sequence" }>;
    const music: ActionNode = { type: "action", action: "music.control", params: { do: "lower", percent: 20, seconds: 0.5 } };
    const rule = ruleOf({ ...made, actions: { ...top, steps: [music, ...top.steps, scene("BRB")] } });
    const view = readCommand(rule, shared);
    expect(view.command.price).toEqual(price);
    expect(view.command.steps).toEqual([music, reply("hi"), say("there"), scene("BRB")]);
    expect(view.command.extraChecks).toEqual([]);
  });

  it("keeps a check of who can use it that the settings can't make, rather than dropping it", () => {
    const made = commandRuleParts({ ...base, permission: "everyone", steps: [reply("hi")] }, shared);
    const odd: Condition = { kind: "role", anyOf: ["vip"], minTier: null, ifFollowerUnknown: "deny" };
    const view = readCommand(ruleOf({ ...made, conditions: [odd, ...made.conditions] }), shared);
    expect(view.command.permission).toBe("everyone");
    expect(view.command.extraChecks).toEqual([odd]);
  });

  it("builds a command with only the old form's steps exactly as before, so an older ShowSteward still reads it as its form", () => {
    const simple: ChatCommand = { ...base, animation: "confetti-burst", reply: "Hype!", price: null };
    const old = commandRuleParts(simple, shared);
    expect(old.actions).toEqual({ type: "sequence", steps: formSteps(simple), stopOnError: false });
    const view = readCommand(ruleOf(old), shared);
    expect(view.simple).toBe(true);
    // Saved from the new editor with the same steps, the rule is the same.
    expect(commandRuleParts({ ...view.command, steps: view.command.steps }, shared)).toEqual(old);
  });

  it("a price switched off keeps its step, which takes nothing, and adds no check", () => {
    const off = { ...price, on: false };
    const parts = commandRuleParts({ ...base, price: off, steps: [reply("hi")] }, shared);
    expect(parts.conditions.some((c) => c.kind === "points")).toBe(false);
    expect(commandStepsOf(parts.actions)).toEqual({ price: off, steps: [reply("hi")], stopOnError: false });
    expect(readCommand(ruleOf(parts), shared).command.price).toEqual(off);
  });

  it("keeps the steps' own 'if a step fails, stop'", () => {
    const parts = commandRuleParts(
      { ...base, steps: [reply("a"), say("b")], kept: { whileRunning: "parallel", alsoPlayAlert: true, ruleName: null, stopOnError: true } },
      shared,
    );
    const view = readCommand(ruleOf(parts), shared);
    expect(view.command.kept?.stopOnError).toBe(true);
    expect(commandRuleParts(view.command, shared).actions).toEqual(parts.actions);
  });

  it("keeps a cooldown the settings can't say as it is: mods not skipping one of two, or a bypass list of its own (AUD5-1)", () => {
    const parts = commandRuleParts(base, { sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 });
    const conditions = parts.conditions.map((c): Condition => {
      if (c.kind !== "cooldown") return c;
      return c.per === "user" ? { ...c, bypass: [] } : { ...c, bypass: ["broadcaster", "moderator", "vip"] };
    });
    const view = readCommand(ruleOf({ ...parts, conditions }), { sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 });
    // The per-viewer one (no bypass) is read; the per-command one with VIPs too is kept as a check of its own.
    expect(view.command).toMatchObject({ cooldownSeconds: 0, userCooldownSeconds: 120, modsSkipCooldown: false });
    expect(view.command.extraChecks).toContainEqual(
      expect.objectContaining({ kind: "cooldown", per: "rule", seconds: 30, bypass: ["broadcaster", "moderator", "vip"] }),
    );
    const again = commandRuleParts(view.command, { sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 });
    const cooldowns = again.conditions.filter((c) => c.kind === "cooldown");
    expect(cooldowns).toHaveLength(2);
    expect(cooldowns).toEqual(expect.arrayContaining(conditions.filter((c) => c.kind === "cooldown")));

    // Mods skip the per-command one but not the per-viewer one: the second is kept as it is, not changed back.
    const mixed = parts.conditions.map((c): Condition => (c.kind === "cooldown" && c.per === "user" ? { ...c, bypass: [] } : c));
    const read = readCommand(ruleOf({ ...parts, conditions: mixed }), { sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 });
    expect(read.command).toMatchObject({ cooldownSeconds: 30, userCooldownSeconds: 0, modsSkipCooldown: true });
    const rebuilt = commandRuleParts(read.command, { sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 }).conditions.filter((c) => c.kind === "cooldown");
    expect(rebuilt).toEqual(expect.arrayContaining(mixed.filter((c) => c.kind === "cooldown")));
    expect(rebuilt).toHaveLength(2);
  });

  it("keeps the shared cooldowns out of the extra checks, so they follow the settings", () => {
    const parts = commandRuleParts({ ...base, steps: [reply("hi")] }, shared);
    expect(parts.conditions.filter((c) => c.kind === "cooldown" && c.key === SHARED_COOLDOWN_KEY)).toHaveLength(1);
    const view = readCommand(ruleOf(parts), shared);
    expect(view.command.extraChecks).toEqual([]);
    const wider = commandRuleParts(view.command, { sharedCooldownSeconds: 9, sharedUserCooldownSeconds: 0 });
    expect(wider.conditions).toContainEqual(expect.objectContaining({ kind: "cooldown", key: SHARED_COOLDOWN_KEY, seconds: 9 }));
  });
});

describe("a save from the old form's fields over a longer list (patchSteps)", () => {
  it("changes the first step of each kind, takes one away, and adds a missing one at the end", () => {
    const steps = [animation, reply("one"), say("two")];
    const changed = patchSteps(steps, { animation: "fireworks", reply: "ONE" }, base);
    expect(changed[0]).toMatchObject({ params: { animation: "fireworks" } });
    expect(changed[1]).toEqual(reply("ONE"));
    expect(changed[2]).toEqual(say("two"));
    expect(patchSteps(steps, { animation: null }, base)).toEqual([reply("one"), say("two")]);
    const read = { voice: null, speed: 1, volume: 1, read: "words" as const, text: "Hi" };
    expect(patchSteps(steps, { readAloud: read }, base).at(-1)).toEqual({ type: "action", action: "read-aloud", params: { ...read, minAmount: null } });
  });
});

describe("a command's chat steps are checked as its reply was (parseCommand)", () => {
  const input = (steps: ActionNode[]) => ({ id: "hype", name: "hype", steps });
  it("refuses a message Twitch would run as a chat command, an empty one, or one too long, naming the step", () => {
    expect(() => parseCommand(input([animation, { type: "sequence", steps: [wait(1000), say("/me hypes")], stopOnError: false }]))).toThrow(
      "Step 2, the chat message cannot start with / or . because Twitch would treat it as a chat command.",
    );
    expect(() => parseCommand(input([reply("  ")]))).toThrow("Step 1, Reply in chat: write what it says, or remove the step.");
    expect(() => parseCommand(input([reply("x".repeat(501))]))).toThrow("Step 1, Reply in chat must be at most 500 characters.");
    expect(() => parseCommand(input([]))).toThrow("A command needs at least one step");
  });
  it("takes any words in a step, since a step from the rule editor may use its other triggers' words", () => {
    expect(parseCommand(input([reply("Thanks {user}, {amount} bits!")])).steps).toEqual([reply("Thanks {user}, {amount} bits!")]);
  });
});
