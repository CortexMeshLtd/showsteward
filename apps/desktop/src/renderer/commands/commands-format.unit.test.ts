import type { ActionNode, ChatCommandMessage, Rule } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  commandErrorField,
  commandStepProblems,
  sendableSteps,
  cooldownCell,
  foldedLine,
  foldedWait,
  alsoStarts,
  commandPrice,
  copyName,
  countdown,
  filterLabel,
  formShaped,
  problemWords,
  ruleFilterCounts,
  sortNote,
  startsOnChoices,
  timersCount,
  timersLine,
  timersOpen,
  visibleRules,
  duration,
  failureText,
  fillReply,
  insertAt,
  minutesText,
  placeholderChips,
  ranText,
  readNumber,
  ruleActions,
  ruleChecks,
  ruleSummary,
  sameCommandForm,
  savedText,
  showingText,
  stripBang,
  testToast,
  timedErrorField,
  timerMessageCell,
  timerNextText,
  timersNote,
  usesLine,
  visibleCommands,
  FILTERS,
  whatItDoes,
  whoCanUse,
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
  it("writes the cells as the mock-up does", () => {
    expect([30, 60, 119, 120, 300, 330, 3600, 5400].map(duration)).toEqual(["30 s", "60 s", "119 s", "2 min", "5 min", "5 min 30 s", "1 h", "1 h 30 min"]);
    expect(cooldownCell({ cooldownSeconds: 30, userCooldownSeconds: 0 })).toBe("30 s");
    expect(cooldownCell({ cooldownSeconds: 0, userCooldownSeconds: 60 })).toBe("60 s each");
    expect(cooldownCell({ cooldownSeconds: 30, userCooldownSeconds: 120 })).toBe("30 s, 2 min each");
    expect(cooldownCell({ cooldownSeconds: 0, userCooldownSeconds: 0 })).toBe("None");
    // Below 1,100 px of page, who and the cooldown fold under "What it does" (UX-015).
    expect(foldedLine("Subs, VIPs", "2 min, 60 s each")).toBe("Subs, VIPs · 2 min, 60 s each");
    expect(foldedLine("Only you", "None")).toBe("Only you · no cooldown");
    expect([foldedWait("2 min"), foldedWait("None")]).toEqual(["Waits 2 min", "No wait"]);
    expect(whoCanUse("moderators")).toEqual({ text: "mods", badge: true });
    expect(whoCanUse("subscribers").text).toBe("Subs, VIPs");
    // Decision record 63: the button and the roles picked beside it; with Everyone the roles add nothing.
    expect(whoCanUse("subscribers", ["Friend", "Artist"])).toEqual({ text: "Subs, Friend, Artist", badge: false });
    expect(whoCanUse("everyone", ["Friend"]).text).toBe("Everyone");
    expect(whatItDoes({ reply: "Thanks for the lurk, {user}.", enabled: true }).text).toBe('Chat reply: "Thanks for the lurk, {user}."');
    // The whole reply: the cell cuts it where its column ends (UX-056).
    expect(whatItDoes({ reply: "x".repeat(80), enabled: false }).text).toBe(`Chat reply: "${"x".repeat(80)}" · switched off`);
    expect(whatItDoes({ reply: "", enabled: true, animation: "marquee-cheer" }, { name: "Marquee · Cheer", hasSound: true })).toEqual({
      kind: "animation",
      text: 'Animation "Marquee · Cheer" with sound',
    });
    expect(whatItDoes({ reply: "", enabled: false, animation: "party-card" }, { name: "Deleted animation", hasSound: false, deleted: true }).text).toBe(
      "An animation that was deleted: edit the command to pick another · switched off",
    );
    expect(whatItDoes({ reply: "Commands: {commands}", enabled: true, builtIn: true }).text).toBe("Chat reply: a list of the commands that are switched on");
    expect(showingText(9, 14)).toBe("Showing 9 of 14. Uses are counted since you installed ShowSteward.");
  });

  it("searches, filters and sorts", () => {
    const list = [
      cmd("lurk", { uses: 742 }),
      cmd("hype", { aliases: ["letsgo"], animation: "marquee-cheer", uses: 1204 }),
      cmd("kofi", { reply: "Tip jar at ko-fi.com", uses: 97 }),
      // A sound on its own, made in the rule editor.
      cmd("airhorn", { reply: "", sound: { source: "library", id: "airhorn" }, uses: 12 }),
    ];
    const names = (options: Parameters<typeof visibleCommands>[1]) => visibleCommands(list, options).map((c) => c.name);
    expect(names({ filter: "all", search: "", sort: "name" })).toEqual(["airhorn", "hype", "kofi", "lurk"]);
    expect(names({ filter: "all", search: "", sort: "newest" })).toEqual(["airhorn", "kofi", "hype", "lurk"]);
    expect(names({ filter: "all", search: "", sort: "used" })).toEqual(["hype", "lurk", "kofi", "airhorn"]);
    expect(names({ filter: "animations", search: "!LETS", sort: "name" })).toEqual(["hype"]);
    expect(names({ filter: "replies", search: "", sort: "name" })).toEqual(["kofi", "lurk"]);
    expect(names({ filter: "all", search: "tip jar", sort: "name" })).toEqual(["kofi"]);
    expect(names({ filter: "sounds", search: "", sort: "name" })).toEqual(["airhorn"]);
    expect(FILTERS.every((f) => f.available)).toBe(true);
    expect(whatItDoes({ reply: "", enabled: false, sound: { source: "library", id: "airhorn" } }, undefined, "Airhorn")).toEqual({
      kind: "sound",
      text: 'Sound "Airhorn" · switched off',
    });
  });

  it("says how a test went, in the Core's words when it did not run", () => {
    expect(testToast("!gg", true, { fired: true, message: "Ran in 0.1 seconds.", report: null })).toMatchObject({ kind: "done", title: "Playing !gg" });
    expect(testToast("!hype", true, { fired: true, message: "Ran.", report: null }, "editor").title).toBe("!hype played on your overlay in OBS");
    expect(testToast("!lurk", false, { fired: true, message: "Ran.", report: null }).title).toBe("Reply shown in Chat");
    expect(testToast("!lurk", false, { fired: false, message: "It would not run: The stream is not live.", report: null })).toEqual({
      kind: "warning",
      title: "!lurk did not run",
      text: "It would not run: The stream is not live.",
    });
  });
});

describe("command editor (S-13)", () => {
  it("reads and writes the boxes as the streamer sees them", () => {
    expect(stripBang("  !discord ")).toBe("discord");
    expect([120, 30, 90, 100].map(minutesText)).toEqual(["2", "0.5", "1.5", "1.67"]);
    expect(readNumber(" 30 ", "a number of seconds")).toEqual({ ok: true, value: 30 });
    expect(readNumber("", "a number of seconds")).toEqual({ ok: false, error: "Enter a number of seconds." });
    expect(readNumber("ten", "a number of seconds")).toEqual({ ok: false, error: "Enter a number of seconds using digits only." });
    expect(copyName("hype", new Set(["hype", "hype2"]))).toBe("hype3");
    expect(copyName("hype2", new Set(["hype", "hype2"]))).toBe("hype3");
    expect(insertAt("Hi !", 3, 3, "{user}")).toEqual({ value: "Hi {user}!", caret: 9 });
    expect(insertAt("Hi ", null, null, "{user}")).toEqual({ value: "Hi {user}", caret: 9 });
    const at = new Date(2026, 11, 17, 20, 43).getTime();
    expect(savedText(at, at + 5_000)).toBe("Saved a moment ago");
    expect(savedText(at, at + 120_000)).toBe("Saved at 20:43");
    expect(usesLine(1204, { by: "tin_can_tom", at }, at + 60_000)).toBe("Used 1,204 times. Last used by tin_can_tom at 20:43.");
    expect(usesLine(1, { by: null, at }, at + 2 * 86_400_000)).toMatch(/^Used once\. Last used on \w+day at 20:43\.$/);
    expect(usesLine(0, null, at)).toBe("Not used yet.");
  });

  it("fills the preview and offers the mock-up's placeholders, marking the ones the Core lacks", () => {
    expect(fillReply("{user} said {input}{1}. {{braces}} {game}", { user: "tin_can_tom" })).toBe("tin_can_tom said . {braces} {game}");
    const chips = placeholderChips(["user", "login", "input", "count", "args", "command", "commands", "1", "2"]);
    expect(chips.map((c) => `${c.token}${c.available ? "" : "?"}`)).toEqual([
      "{user}",
      "{count}",
      "{input}",
      "{game}?",
      "{uptime}?",
      "{login}",
      "{args}",
      "{command}",
      "{commands}",
      "{1}",
    ]);
    expect(
      ruleChecks(
        { permission: "vips", liveOnly: true, cooldownSeconds: 30, userCooldownSeconds: 120 },
        { sharedCooldownSeconds: 5, sharedUserCooldownSeconds: 0 },
      ),
    ).toEqual([
      { title: "Stream is live", detail: null },
      { title: "Who can use it", detail: "VIPs" },
      { title: "Cooldown has passed", detail: "30 s everyone · 2 min each" },
      { title: "Cooldown every command shares", detail: "5 s everyone" },
    ]);
    expect(ruleChecks({ permission: "everyone", cooldownSeconds: 0, userCooldownSeconds: 0 })).toEqual([]);
    expect(ruleActions("Marquee · Cheer", "{user} started the hype.")).toEqual([
      { title: 'Play "Marquee · Cheer"', detail: "Full-screen effects lane" },
      { title: "Reply in chat", detail: "{user} started the hype." },
    ]);
    expect(ruleActions(null, " ")).toEqual([]);
  });

  it("puts each Core message by the field it is about, in the Core's own words", () => {
    expect(commandErrorField("The command name must be 1 to 50 letters, digits or _ with no spaces, such as discord.")).toBe("name");
    expect(commandErrorField("Each other name must be 1 to 50 letters, digits or _ with no spaces, such as discord.")).toBe("aliases");
    expect(commandErrorField("!discord is already used by the command !socials.", "!Discord")).toBe("name");
    expect(commandErrorField("!dc is already used by the command !socials.", "discord")).toBe("aliases");
    expect(commandErrorField("The reply uses {game}, which ShowSteward cannot fill in here.")).toBe("reply");
    expect(commandErrorField("The cooldown for each viewer must be a whole number from 0 to 86400.")).toBe("userCooldown");
    expect(commandErrorField("The cooldown must be a whole number from 0 to 86400.")).toBe("cooldown");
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
  it("describes timers truthfully and places the Core's messages", () => {
    expect(timerMessageCell({ messages: ["one", "two", "three"] })).toEqual({ first: "one", more: "and 2 more, in turn" });
    expect(timerMessageCell({ messages: ["only"] })).toEqual({ first: "only", more: "" });
    expect(timersNote([{ onlyWhenLive: true }])).toMatch(/Timers only run while you are live\.$/);
    expect(timersNote([{ onlyWhenLive: true }, { onlyWhenLive: false }])).toMatch(/unless "Only while I'm live" is switched off for one\.$/);
    expect(timedErrorField("Message 2 cannot be empty.")).toEqual({ field: "messages", index: 1 });
    expect(timedErrorField("How often it posts (in minutes) must be a whole number from 1 to 1440.")).toEqual({ field: "interval", index: null });
    expect(timedErrorField("The chat lines needed between posts must be a whole number from 0 to 1000.")).toEqual({ field: "minChatLines", index: null });
    expect(timedErrorField("The name cannot be empty.")).toEqual({ field: "name", index: null });
  });

  it("counts down to the next post", () => {
    expect([492_000, 1_900_000, 3_723_000, 0, -5_000].map(countdown)).toEqual(["8:12", "31:40", "1:02:03", "0:00", "0:00"]);
    expect(timerNextText({ enabled: true, nextAt: 10_000 + 492_000 }, 10_000)).toBe("in 8:12");
    expect(timerNextText({ enabled: false, nextAt: null }, 0)).toBe("off");
    expect(timerNextText({ enabled: true, nextAt: null }, 0)).toBe("");
  });
});

describe("timers folded (S-16, UX-059)", () => {
  const timers = [
    { name: "Socials", enabled: true, nextAt: 10_000 + 900_000 },
    { name: "Long build reminder", enabled: true, nextAt: 10_000 + 806_000 },
    { name: "Merch", enabled: false, nextAt: 10_000 + 60_000 },
  ];
  it("says how many, how many on and the next one due, and remembers open or folded", () => {
    expect(timersLine(timers, 10_000)).toBe("3 timed messages · 2 on · next: Long build reminder in 13:26");
    expect(timersLine([{ name: "Hydrate", enabled: false, nextAt: null }], 0)).toBe("1 timed message · 0 on");
    expect(timersCount(timers)).toBe("3 · 2 on");
    // Nothing chosen yet: open with up to four, folded with more; a choice wins either way.
    expect([timersOpen(null, 4), timersOpen(null, 12), timersOpen("true", 12), timersOpen("false", 1)]).toEqual([true, false, true, false]);
  });
});

describe("the commands list's step summary (S-12, UX-056)", () => {
  const act = (action: string, params: Record<string, unknown> = {}): ActionNode => ({ type: "action", action, params });
  const wait = (ms: number): ActionNode => ({ type: "wait", ms });
  const labels: RuleLabels = {
    ...NO_LABELS,
    animationName: (id) => (id === "confetti" ? "Confetti burst" : undefined),
    counterName: (ref) => (ref === "hypes_this_stream" ? "Hypes this stream" : undefined),
  };
  // !hype as the audit built it up in the rule editor: fourteen steps and two waits.
  const hype: ActionNode[] = [
    act("music.control", { do: "lower", percent: 20 }),
    act("overlay.animation", { animation: "confetti" }),
    act("chat.command-reply", { text: "{user} started the hype." }),
    act("sound.play", { sound: { source: "library", id: "airhorn" } }),
    act("chat.send", { text: "HYPE!" }),
    wait(3000),
    act("obs.switch-scene", { scene: "BRB" }),
    act("overlay.widget.show", { widget: "*", to: "off" }),
    act("read-aloud", { read: "words", text: "Hype!" }),
    act("counter.add", { counter: "hypes_this_stream" }),
    act("chat.send", { text: "Double Coins" }),
    wait(60_000),
    act("chat.send", { text: "Over" }),
    act("obs.switch-scene", { scene: "Live Scene" }),
    act("overlay.widget.show", { widget: "*", to: "on" }),
    act("music.control", { do: "raise" }),
  ];

  it("counts a built-up command's steps and says what kinds they are, in the rule editor's words", () => {
    const does = whatItDoes(
      { reply: "{user} started the hype.", enabled: true, animation: "confetti", steps: hype },
      { name: "Confetti burst", hasSound: true },
      undefined,
      labels,
    );
    expect(does.kind).toBe("animation");
    expect(does.lead).toBe("14 steps:");
    expect(does.text).toBe(
      '14 steps: "Confetti burst", a sound, 4 chat messages, Read aloud, 2 OBS scenes, music, hide the whole overlay, add 1 to "Hypes this stream", show the whole overlay',
    );
    expect(does.text).not.toMatch(/hype Train|hypes_this_stream/);
  });

  it("keeps the simple form's words for what the form makes, and says a reply and Read aloud come too", () => {
    expect(formShaped([act("overlay.animation"), act("chat.command-reply"), act("read-aloud")])).toBe(true);
    expect(formShaped([act("overlay.animation"), act("sound.play")])).toBe(false);
    expect(formShaped([act("chat.send"), act("chat.send")])).toBe(false);
    expect(formShaped([act("chat.command-reply"), wait(1000)])).toBe(false);
    const gold = whatItDoes(
      {
        reply: "Gold!",
        enabled: true,
        animation: "gold",
        steps: [act("overlay.animation", { animation: "gold" }), act("chat.command-reply", { text: "Gold!" })],
      },
      { name: "Gold rain", hasSound: true },
      undefined,
      labels,
    );
    expect(gold).toEqual({ kind: "animation", text: 'Animation "Gold rain" with sound, and a chat reply' });
    expect(whatItDoes({ reply: "Hi", enabled: true, readAloud: { voice: null, speed: 1, volume: 1, read: "message", text: "" } }).text).toBe(
      'Chat reply: "Hi", and Read aloud',
    );
    // One step the form does not make is named as the rule editor names it.
    expect(whatItDoes({ reply: "", enabled: false, steps: [act("obs.switch-scene", { scene: "BRB" })] }, undefined, undefined, labels)).toEqual({
      kind: "steps",
      text: 'Switch OBS to "BRB" · switched off',
    });
    expect(whatItDoes({ reply: "", enabled: true, steps: [] }, undefined, undefined, labels).text).toBe("Does nothing yet");
  });

  it("filters by price and off with counts, and says when Most used falls back to A to Z", () => {
    const list = [
      cmd("hype", { price: { on: true, amount: 250, currency: "coins", short: "" }, uses: 0 }),
      cmd("lurk", { enabled: false, uses: 0 }),
      cmd("free", { price: { on: false, amount: 50, currency: "coins", short: "" }, uses: 0 }),
    ];
    const label = (value: string): string =>
      filterLabel(
        FILTERS.find((f) => f.value === value)!,
        list,
      );
    expect(["all", "replies", "price", "off"].map(label)).toEqual(["All 3", "Chat replies", "Cost points 1", "Off 1"]);
    expect(visibleCommands(list, { filter: "price", search: "", sort: "name" }).map((c) => c.name)).toEqual(["hype"]);
    expect(visibleCommands(list, { filter: "off", search: "", sort: "name" }).map((c) => c.name)).toEqual(["lurk"]);
    expect(sortNote(list, "used")).toBe("(none yet: A to Z)");
    expect(sortNote(list, "name")).toBe("");
    expect(sortNote([...list, cmd("gg", { uses: 3 })], "used")).toBe("");
  });

  it("reads a price that is no longer first among the steps, for Costs and Cost points", () => {
    const price = { on: true, amount: 250, currency: "coins", short: "" };
    const moved = cmd("hype", { price: null, steps: [act("music.control", { do: "lower" }), act("points.take", price), act("chat.send", { text: "Hype!" })] });
    expect(commandPrice(moved)).toEqual(price);
    expect(commandPrice(cmd("lurk"))).toBeNull();
    expect(visibleCommands([moved, cmd("lurk")], { filter: "price", search: "", sort: "name" }).map((c) => c.name)).toEqual(["hype"]);
  });

  it("says what else starts a command, for the folded line", () => {
    expect(alsoStarts([{ event: "manual.fired" }], labels)).toBe("also by hand");
    expect(alsoStarts([{ event: "twitch.raid" }, { event: "manual.fired" }], labels)).toBe("also when someone raids you and 1 more");
    expect(alsoStarts(undefined, labels)).toBe("");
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

  it("says what a rule does in the rule editor's words, preferring its own description", () => {
    expect(ruleSummary(rule(), labels)).toEqual({
      when: "A donation arrives",
      rest: 'if live, 1 more check · send a chat message, wait 2 seconds, switch OBS to "Live Scene"',
      text: 'A donation arrives · if live, 1 more check · send a chat message, wait 2 seconds, switch OBS to "Live Scene"',
    });
    // UX-060: a raid rule's line starts "Someone raids you"; a Hype Train keeps its capitals.
    const raid = rule({
      triggers: [{ event: "twitch.raid" }],
      conditions: [],
      actions: { type: "sequence", stopOnError: false, steps: [{ type: "action", action: "overlay.animation", params: { animation: "fireworks" } }] },
    });
    expect(ruleSummary(raid, labels).text).toBe('Someone raids you · play "Fireworks"');
    const train = rule({ triggers: [{ event: "twitch.hype_train.begin" }, { event: "twitch.cheer" }], conditions: [] });
    expect(ruleSummary(train, labels).when).toBe("A Hype Train starts, someone cheers");
    expect(ruleSummary(train, labels).text).not.toContain("hype Train");
    expect(ruleSummary(rule({ meta: { description: "Confetti for big tips", group: null, tags: [], createdAt: 0, updatedAt: 0 } }), labels)).toEqual({
      when: "",
      rest: "Confetti for big tips",
      text: "Confetti for big tips",
    });
    expect([ranText(true, 4), ranText(true, 1), ranText(true, 0), ranText(false, 9)]).toEqual(["ran 4 times", "ran once", "not run yet", "off"]);
  });

  it("finds a rule by part of its name or its line, by what starts it and by its state", () => {
    const views = [
      { rule: rule({ id: "a", name: "Big Ko-fi donation" }), problems: [] },
      { rule: rule({ id: "b", name: "Raid welcome with conga", triggers: [{ event: "twitch.raid" }], enabled: false }), problems: [] },
      { rule: rule({ id: "c", name: "From an add-on" }), problems: [{ path: "actions.steps[0]", action: "addon.missing", reason: "No action called" }] },
    ];
    const line = (v: (typeof views)[number]): string => ruleSummary(v.rule, labels).text;
    const ids = (o: Partial<Parameters<typeof visibleRules>[1]>): string[] =>
      visibleRules(views, { filter: "all", startsOn: "", search: "", line, ...o }).map((v) => v.rule.id);
    expect(ids({ search: "conga" })).toEqual(["b"]);
    expect(ids({ search: "live scene" })).toEqual(["a", "b", "c"]);
    expect(ids({ startsOn: "twitch.raid" })).toEqual(["b"]);
    expect(ids({ filter: "off" })).toEqual(["b"]);
    expect(ids({ filter: "look" })).toEqual(["c"]);
    expect(ruleFilterCounts(views)).toEqual({ all: 3, on: 2, off: 1, look: 1 });
    expect(startsOnChoices(views, labels)).toEqual([
      { value: "", label: "anything" },
      { value: "donation.received", label: "A donation arrives" },
      { value: "twitch.raid", label: "Someone raids you" },
    ]);
  });

  it('says what needs a look: "Step 12 is missing"', () => {
    const steps: ActionNode[] = Array.from({ length: 13 }, (_, i): ActionNode =>
      i === 4 ? { type: "wait", ms: 1000 } : { type: "action", action: "chat.send", params: {} },
    );
    const actions: ActionNode = { type: "sequence", stopOnError: false, steps };
    const missing = { path: "actions.steps[12]", reason: 'No action called "addon.thing" is installed in this copy of ShowSteward.' };
    // Waits are not numbered, as in the rule editor.
    expect(problemWords([missing], actions)).toEqual({ text: "Step 12 is missing", title: missing.reason });
    expect(problemWords([{ path: "actions.steps[1]", reason: "Its settings are not valid: x" }, missing], actions).text).toBe(
      "Step 2 needs a look, and 1 more",
    );
    expect(problemWords([], actions).text).toBe("");
  });
});
