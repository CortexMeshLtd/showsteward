import type { ActionNode, ChatCommandMessage, Rule } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  commandErrorField,
  commandStepProblems,
  sendableSteps,
  commandPrice,
  countdown,
  problemWords,
  visibleRules,
  duration,
  failureText,
  fillReply,
  insertAt,
  minutesText,
  readNumber,
  ruleSummary,
  sameCommandForm,
  stripBang,
  timedErrorField,
  visibleCommands,
  whatItDoes,
} from "./commands-format.js";
import { NO_LABELS, type RuleLabels } from "../rules/rule-words.js";

const bridgeError = (code: string, message: string) => Object.assign(new Error(message), { code });
const cmd = (name: string, extra: Partial<ChatCommandMessage> = {}): ChatCommandMessage => ({
  id: name,
  name,
  aliases: [],
  reply: `reply for ${name}`,
  permission: "everyone",
  cooldownSeconds: 0,
  userCooldownSeconds: 0,
  enabled: true,
  ...extra,
});

describe("following a command changed elsewhere", () => {
  it("compares what the form edits, not when it was saved or whether it is on", () => {
    expect(sameCommandForm(cmd("lurk"), cmd("lurk", { updated: 5, enabled: false }))).toBe(true);
    expect(sameCommandForm(cmd("lurk"), cmd("lurk", { reply: "See you, {user}" }))).toBe(false);
    expect(sameCommandForm(cmd("lurk"), cmd("lurk", { aliases: ["afk"] }))).toBe(false);
    // UX-001: a step added in either editor is a change too.
    expect(sameCommandForm(cmd("lurk"), cmd("lurk", { steps: [{ type: "wait", ms: 1000 }] }))).toBe(false);
    expect(sameCommandForm(cmd("lurk"), cmd("lurk", { extraTriggers: [{ event: "manual.fired" }] }))).toBe(false);
  });
});

describe("Commands list (S-12) wording", () => {
  it("writes a length of time in the largest units that say it exactly", () => {
    expect([30, 60, 119, 120, 300, 330, 3600, 5400].map(duration)).toEqual(["30 s", "60 s", "119 s", "2 min", "5 min", "5 min 30 s", "1 h", "1 h 30 min"]);
  });

  it("says that a command's animation has been deleted", () => {
    expect(whatItDoes({ reply: "", enabled: true, animation: "party-card" }, { name: "Deleted animation", hasSound: false, deleted: true }).text).toBe(
      "An animation that was deleted: edit the command to pick another",
    );
  });

  it("sorts by newest and most used, and filters by what a command does", () => {
    const list = [
      cmd("lurk", { uses: 742 }),
      cmd("hype", { animation: "marquee-cheer", uses: 1204 }),
      cmd("kofi", { uses: 97 }),
      // A sound on its own, made in the rule editor.
      cmd("airhorn", { reply: "", sound: { source: "library", id: "airhorn" }, uses: 12 }),
    ];
    const names = (options: Parameters<typeof visibleCommands>[1]) => visibleCommands(list, options).map((c) => c.name);
    expect(names({ filter: "all", search: "", sort: "newest" })).toEqual(["airhorn", "kofi", "hype", "lurk"]);
    expect(names({ filter: "all", search: "", sort: "used" })).toEqual(["hype", "lurk", "kofi", "airhorn"]);
    expect(names({ filter: "animations", search: "", sort: "name" })).toEqual(["hype"]);
    expect(names({ filter: "replies", search: "", sort: "name" })).toEqual(["kofi", "lurk"]);
    expect(names({ filter: "sounds", search: "", sort: "name" })).toEqual(["airhorn"]);
  });
});

describe("command editor (S-13)", () => {
  it("reads a name with its ! and numbers with spaces, and writes seconds as minutes", () => {
    expect(stripBang("  !discord ")).toBe("discord");
    expect([120, 30, 90, 100].map(minutesText)).toEqual(["2", "0.5", "1.5", "1.67"]);
    expect(readNumber(" 30 ", "a number of seconds")).toEqual({ ok: true, value: 30 });
    expect(readNumber("", "a number of seconds")).toEqual({ ok: false, error: "Enter a number of seconds." });
  });

  it("puts a placeholder where the cursor is, and the cursor after it", () => {
    expect(insertAt("Hi !", 3, 3, "{user}")).toEqual({ value: "Hi {user}!", caret: 9 });
  });

  it("fills the preview, braces of its own included, and leaves out what it doesn't know", () => {
    expect(fillReply("{user} said {input}{1}. {{braces}} {game}", { user: "tin_can_tom" })).toBe("tin_can_tom said . {braces} {game}");
  });

  it("puts each Core message by the field it is about, in the Core's own words", () => {
    expect(commandErrorField("The command name must be 1 to 50 letters, digits or _ with no spaces, such as discord.")).toBe("name");
    expect(commandErrorField("Each other name must be 1 to 50 letters, digits or _ with no spaces, such as discord.")).toBe("aliases");
    expect(commandErrorField("!discord is already used by the command !socials.", "!Discord")).toBe("name");
    expect(commandErrorField("!dc is already used by the command !socials.", "discord")).toBe("aliases");
    expect(commandErrorField("The reply uses {game}, which ShowSteward cannot fill in here.")).toBe("reply");
    expect(commandErrorField("The cooldown for each viewer must be a whole number from 0 to 86400.")).toBe("userCooldown");
    expect(commandErrorField("The cooldown must be a whole number from 0 to 86400.")).toBe("cooldown");
    expect(commandErrorField("Costs points: that currency has been deleted. Choose another.")).toBe("price");
    expect(commandErrorField("ShowSteward keeps at most 200 commands.")).toBeNull();
    expect(failureText(bridgeError("bad_request", "The reply cannot be empty."), "save")).toBe("The reply cannot be empty.");
    expect(failureText(bridgeError("internal", 'The Core could not complete "commands.save".'), "save")).toMatch(/^Nothing was saved because/);
    expect(failureText(bridgeError("bad_request", "params of commands.save: command.name: Too big"), "save")).toBe(
      "ShowSteward could not read this form. Check each value and try again.",
    );
    expect(failureText(bridgeError("unavailable", "not connected"), "delete")).toMatch(
      /^Nothing was deleted because ShowSteward's background service did not answer/,
    );
  });
});

describe("what a command editor saves while a chat step waits for its words (AUD5-2, lesson 195)", () => {
  const chat = (text: string): ActionNode => ({ type: "action", action: "chat.send", params: { text } });
  const sound: ActionNode = { type: "action", action: "sound.play", params: { sound: { source: "library", id: "chime" } } };
  it("leaves an empty chat step out at every depth, keeping a random choice's and a case's place", () => {
    const steps: ActionNode[] = [
      chat(""),
      { type: "parallel", branches: [sound, chat(" ")] },
      { type: "sequence", steps: [chat("Hi"), { type: "parallel", branches: [chat("")] }], stopOnError: false },
      {
        type: "random",
        choices: [
          { weight: 1, action: chat("") },
          { weight: 2, action: chat("Two") },
        ],
      },
      { type: "first", cases: [{ when: [], action: chat("") }], otherwise: chat("") },
    ];
    const nothing = { type: "sequence", steps: [], stopOnError: false };
    expect(sendableSteps(steps)).toEqual({
      steps: [
        { type: "parallel", branches: [sound] },
        { type: "sequence", steps: [chat("Hi"), { type: "parallel", branches: [] }], stopOnError: false },
        {
          type: "random",
          choices: [
            { weight: 1, action: nothing },
            { weight: 2, action: chat("Two") },
          ],
        },
        { type: "first", cases: [{ when: [], action: nothing }], otherwise: nothing },
      ],
      at: [1, 2, 3, 4],
    });
  });
});

describe("what needs a look in a command's steps (S-13-lights)", () => {
  it("puts the Core's reason on the step the editor shows, skipping the price and what the form doesn't show", () => {
    const problems = [
      { path: "actions.steps[0]", action: "hue.lights", reason: "Connect Philips Hue first, in Integrations." },
      { path: "actions.steps[2].branches[1]", action: "homeAssistant.lights", reason: "Connect Home Assistant first, in Integrations." },
      { path: "actions.steps[5]", action: "hue.lights", reason: "Not shown" },
      { path: "actions", action: "x", reason: "Not a step" },
    ];
    expect(commandStepProblems(problems, [0, 1, 1])).toEqual([
      { path: ["steps", 0], reason: "Connect Philips Hue first, in Integrations." },
      { path: ["steps", 1, "branches", 1], reason: "Connect Home Assistant first, in Integrations." },
    ]);
  });
});

describe("timers (S-16)", () => {
  it("puts each of the Core's messages by the box it is about", () => {
    expect(timedErrorField("Message 2 cannot be empty.")).toEqual({ field: "messages", index: 1 });
    expect(timedErrorField("How often it posts (in minutes) must be a whole number from 1 to 1440.")).toEqual({ field: "interval", index: null });
    expect(timedErrorField("The chat lines needed between posts must be a whole number from 0 to 1000.")).toEqual({ field: "minChatLines", index: null });
    expect(timedErrorField("The name cannot be empty.")).toEqual({ field: "name", index: null });
  });

  it("counts down to the next post, hours included, and never below nothing", () => {
    expect([492_000, 3_723_000, 0, -5_000].map(countdown)).toEqual(["8:12", "1:02:03", "0:00", "0:00"]);
  });
});

describe("the commands list's step summary (S-12, UX-056)", () => {
  const act = (action: string, params: Record<string, unknown> = {}): ActionNode => ({ type: "action", action, params });

  it("reads a price that is no longer first among the steps, for Costs and Cost points", () => {
    const price = { on: true, amount: 250, currency: "coins", short: "" };
    const moved = cmd("hype", { price: null, steps: [act("music.control", { do: "lower" }), act("points.take", price), act("chat.send", { text: "Hype!" })] });
    expect(commandPrice(moved)).toEqual(price);
    expect(commandPrice(cmd("lurk"))).toBeNull();
    expect(visibleCommands([moved, cmd("lurk")], { filter: "price", search: "", sort: "name" }).map((c) => c.name)).toEqual(["hype"]);
  });
});

describe("your rules (S-16)", () => {
  const labels: RuleLabels = {
    ...NO_LABELS,
    events: new Map([
      ["donation.received", "Donation received"],
      ["twitch.hype_train.begin", "hype Train started"],
    ]),
    actions: new Map([["chat.send", "Send a chat message"]]),
    animationName: (id) => (id === "fireworks" ? "Fireworks" : undefined),
  };
  const rule = (extra: Partial<Rule> = {}): Rule => ({
    id: "r1",
    name: "Big Ko-fi donation",
    kind: "custom",
    enabled: true,
    triggers: [{ event: "donation.received" }],
    conditions: [
      { kind: "live", when: "live" },
      { kind: "amount", field: "amount", min: 10, max: null, currency: "GBP" },
    ],
    actions: {
      type: "sequence",
      stopOnError: false,
      steps: [
        { type: "action", action: "chat.send", params: { text: "Thanks!" } },
        { type: "wait", ms: 2000 },
        { type: "action", action: "obs.switch-scene", params: { scene: "Live Scene" } },
      ],
    },
    whileRunning: "queue",
    alsoPlayAlert: true,
    meta: { description: "", group: null, tags: [], createdAt: 0, updatedAt: 0 },
    ...extra,
  });

  it("finds a rule by its line, by what starts it and by being off", () => {
    const views = [
      { rule: rule({ id: "a", name: "Big Ko-fi donation" }), problems: [] },
      { rule: rule({ id: "b", name: "Raid welcome with conga", triggers: [{ event: "twitch.raid" }], enabled: false }), problems: [] },
    ];
    const line = (v: (typeof views)[number]): string => ruleSummary(v.rule, labels).text;
    const ids = (o: Partial<Parameters<typeof visibleRules>[1]>): string[] =>
      visibleRules(views, { filter: "all", startsOn: "", search: "", line, ...o }).map((v) => v.rule.id);
    expect(ids({ search: "live scene" })).toEqual(["a", "b"]);
    expect(ids({ startsOn: "twitch.raid" })).toEqual(["b"]);
    expect(ids({ filter: "off" })).toEqual(["b"]);
  });

  it("numbers the step that needs a look as the rule editor does, waits left out", () => {
    const steps: ActionNode[] = Array.from({ length: 13 }, (_, i): ActionNode =>
      i === 4 ? { type: "wait", ms: 1000 } : { type: "action", action: "chat.send", params: {} },
    );
    const actions: ActionNode = { type: "sequence", stopOnError: false, steps };
    const missing = { path: "actions.steps[12]", reason: 'No action called "addon.thing" is installed in this copy of ShowSteward.' };
    expect(problemWords([missing], actions)).toEqual({ text: "Step 12 is missing", title: missing.reason });
    expect(problemWords([{ path: "actions.steps[1]", reason: "Its settings are not valid: x" }, missing], actions).text).toBe(
      "Step 2 needs a look, and 1 more",
    );
  });
});
