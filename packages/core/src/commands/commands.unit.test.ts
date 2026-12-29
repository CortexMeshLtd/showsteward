/**
 * Commands and timed messages end to end with fakes: chat message -> bus -> engine (the real one)
 * -> chat.command -> command rule in the rule store -> reply action -> a fake chat; and the timer
 * runner -> bus -> engine -> timed-message rule -> fake chat. Time is a fake clock and schedule.
 */
import {
  ANIMATION_FEED_EVENTS,
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  eventCatalogue,
  parseAnimationDocument,
  type AnimationDocument,
  type StreamEvent,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ChatSendRequest, ChatSendResult } from "../chat/index.js";
import { createActionRegistry, createEngine, createEventBus, createRuleStats, createRuleStore, rulesArea, ruleStatsArea } from "../engine/index.js";
import { createAnimationAction } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { CommandsError, createCommands } from "./commands.js";
import { channelVariables } from "./channel-info.js";
import { COMMANDS_LIST_ID, sharedCooldownsOf } from "./compile.js";
import { commandsArea, keepLegacyDefinitions, type ChatCommandInput } from "./definitions.js";
import { createCommandWords, type CommandWordsDeps } from "./words.js";

const S = 1000;
const MIN = 60 * S;

async function setup(
  options: {
    legacy?: { commands: unknown[]; timedMessages: unknown[] };
    animationExists?: (id: string) => boolean;
    soundFileExists?: (asset: string) => boolean;
    counters?: CommandWordsDeps["counters"];
    giveaways?: CommandWordsDeps["giveaways"];
    fs?: MemoryFileSystem;
  } = {},
) {
  const time = createFakeTime();
  const settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [rulesArea, commandsArea, ruleStatsArea],
    fs: options.fs ?? createMemoryFileSystem(),
  });
  await settings.open();
  if (options.legacy) await settings.set(commandsArea, { ...settings.get(commandsArea), legacy: options.legacy });
  const store = createRuleStore({ settings, clock: time.clock, logger: silentLogger });
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });

  const sent: string[] = [];
  const own = new Set<string>();
  const chat = {
    send(request: ChatSendRequest): Promise<ChatSendResult> {
      sent.push(request.text);
      return Promise.resolve({ ok: true, from: "broadcaster", messageIds: [`sent-${sent.length}`], fellBack: false });
    },
    preview: (text: string) => ({ ok: true as const, parts: [text], from: "broadcaster" as const }),
    isOwnMessage: (id: string) => own.has(id),
  };

  let n = 0;
  const stats = createRuleStats({
    settings,
    ruleIds: () => store.list().map((r) => r.id),
    clock: time.clock,
    logger: silentLogger,
    setTimer: () => () => undefined,
  });
  const actions = createActionRegistry();
  const engine = createEngine({ bus, rules: store, actions, clock: time.clock, schedule: time.schedule, logger: silentLogger, stats });
  const commands = createCommands({
    settings,
    rules: store,
    engine,
    stats,
    bus,
    chat,
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
    newId: () => `d${++n}`,
    words: createCommandWords({
      rules: () => store.list(),
      ...(options.counters ? { counters: options.counters } : {}),
      ...(options.giveaways ? { giveaways: options.giveaways } : {}),
    }),
    ...(options.animationExists ? { animationExists: options.animationExists } : {}),
    ...(options.soundFileExists ? { soundFileExists: options.soundFileExists } : {}),
  });
  commands.registerActions(actions);
  engine.start();
  engine.setLive(true);
  await commands.start();

  const viewer = (name: string, roles: string[] = []) => ({ id: `id-${name}`, login: name.toLowerCase(), displayName: name, roles });
  let m = 0;
  /** A viewer's chat line. Returns its message id. */
  const say = (who: ReturnType<typeof viewer>, text: string, options: { fromShowSteward?: boolean } = {}): string => {
    const messageId = `m${++m}`;
    const result = bus.publish({
      type: "chat.message",
      source: "twitch",
      payload: { messageId, user: who, text, fromShowSteward: options.fromShowSteward === true },
    });
    if (!result.ok) throw new Error(result.error);
    return messageId;
  };
  const add = (input: ChatCommandInput) => commands.saveCommand(input);
  const settle = () => time.advance(0);
  return { time, bus, commands, engine, sent, own, viewer, say, add, settle, store, actions, settings };
}

describe("chat commands", () => {
  it("match the whole first word, any case, by name or other name, and fill in the viewer's name and words", async () => {
    const { add, say, viewer, sent, settle } = await setup();
    await add({ name: "!Discord", aliases: ["dc"], reply: "Join us, {user}: https://discord.example", cooldownSeconds: 0, userCooldownSeconds: 0 });
    await add({ name: "so", reply: "Go and follow {1}! ({args}) asked by {login}", cooldownSeconds: 0, userCooldownSeconds: 0 });
    const ann = viewer("Ann");

    say(ann, "!discord");
    say(ann, "!DISCORD please");
    say(ann, "!dc");
    say(ann, "what is the !discord"); // not at the start
    say(ann, "!discordia"); // a different word
    say(ann, "!so Bob is great");
    say(ann, "!so"); // no words: placeholders become empty, not "{1}"
    await settle();

    expect(sent).toEqual([
      "Join us, Ann: https://discord.example",
      "Join us, Ann: https://discord.example",
      "Join us, Ann: https://discord.example",
      "Go and follow Bob! (Bob is great) asked by ann",
      "Go and follow ! () asked by ann",
    ]);
  });

  it("let only the chosen viewers use them; the broadcaster always can; switched off means silent", async () => {
    const { add, commands, say, viewer, sent, settle } = await setup();
    await add({ name: "mods", reply: "mods only", permission: "moderators", cooldownSeconds: 0, userCooldownSeconds: 0 });
    await add({ name: "subs", reply: "subs and up", permission: "subscribers", cooldownSeconds: 0, userCooldownSeconds: 0 });
    const off = await add({ name: "off", reply: "never", cooldownSeconds: 0, userCooldownSeconds: 0 });
    await commands.setCommandEnabled(off.id, false);

    say(viewer("Ann"), "!mods");
    say(viewer("Mo", ["moderator"]), "!mods");
    say(viewer("Streamer", ["broadcaster"]), "!mods");
    say(viewer("Ann"), "!subs");
    say(viewer("Vee", ["vip"]), "!subs");
    say(viewer("Sue", ["subscriber"]), "!subs");
    say(viewer("Mo", ["moderator"]), "!off");
    await settle();

    expect(sent).toEqual(["mods only", "mods only", "subs and up", "subs and up"]);
  });

  it("keep a cooldown for the command and one for each viewer; moderators skip both", async () => {
    const { add, say, viewer, sent, settle, time } = await setup();
    await add({ name: "hi", reply: "hi {user}", cooldownSeconds: 30, userCooldownSeconds: 60 });
    const [ann, bob, mo] = [viewer("Ann"), viewer("Bob"), viewer("Mo", ["moderator"])];

    say(ann, "!hi"); // 0 s: replies
    await time.advance(5 * S);
    say(bob, "!hi"); // 5 s: command cooldown
    say(mo, "!hi"); // 5 s: a moderator skips it
    await time.advance(30 * S);
    say(bob, "!hi"); // 35 s: replies
    await time.advance(10 * S);
    say(ann, "!hi"); // 45 s: command cooldown (from 35 s)
    await time.advance(25 * S);
    say(ann, "!hi"); // 70 s: command free, and Ann's own 60 s are up
    await time.advance(1 * S);
    say(bob, "!hi"); // 71 s: command cooldown again
    await settle();

    expect(sent).toEqual(["hi Ann", "hi Mo", "hi Bob", "hi Ann"]);
  });

  it("never answer ShowSteward's own messages", async () => {
    const { add, say, viewer, sent, settle, own } = await setup();
    await add({ name: "discord", reply: "Type !discord for the link", cooldownSeconds: 0, userCooldownSeconds: 0 });
    const bot = viewer("StewardBot");

    say(bot, "!discord", { fromShowSteward: true }); // marked by the chat reader
    own.add("m2");
    say(bot, "!discord"); // not marked on the event, but the chat module knows the id
    await settle();

    expect(sent).toEqual([]);
  });

  it("refuse anything that would run a Twitch chat command, when saved and when filled in", async () => {
    const { add, commands, say, viewer, sent, settle } = await setup();
    const refused = async (input: ChatCommandInput) => {
      const err = await add(input).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(CommandsError);
      return (err as Error).message;
    };

    expect(await refused({ name: "ban", reply: "/ban {1}" })).toBe("The reply cannot start with / or . because Twitch would treat it as a chat command.");
    expect(await refused({ name: "me", reply: "  .me waves" })).toBe("The reply cannot start with / or . because Twitch would treat it as a chat command.");
    expect(await refused({ name: "x", reply: "hello {viewer}" })).toMatch(
      /^The reply uses \{viewer\}, which ShowSteward cannot fill in here\. You can use \{user\}/,
    );
    // A counter's value can go in any reply (decision 36).
    expect((await add({ name: "deaths", reply: "Deaths: {counter_deaths}" })).reply).toBe("Deaths: {counter_deaths}");
    expect(await refused({ name: "two words", reply: "hi" })).toBe("The command name must be 1 to 50 letters, digits or _ with no spaces, such as discord.");
    await add({ name: "discord", aliases: ["dc"], reply: "link" });
    expect(await refused({ name: "dc", reply: "clash" })).toBe("!dc is already used by the command !discord.");
    expect(commands.listCommands()).toHaveLength(3); // !deaths, !discord and the built-in !commands

    await add({ name: "echo", reply: "{args}", cooldownSeconds: 0, userCooldownSeconds: 0 });
    say(viewer("Ann"), "!echo /ban Bob");
    say(viewer("Ann"), "!echo .timeout Bob 600");
    say(viewer("Ann"), "!echo hello / there");
    await settle();

    expect(sent).toEqual(["hello / there"]);
  });
});

describe("timed messages", () => {
  it("post in turn on the interval, only after enough chat since the last post, and not counting ShowSteward's own lines", async () => {
    const { commands, say, viewer, sent, time } = await setup();
    await commands.saveTimedMessage({ name: "Socials", messages: ["Follow on X", "Join the Discord"], intervalMinutes: 10, minChatLines: 2 });
    const ann = viewer("Ann");

    await time.advance(10 * MIN); // quiet: nothing
    say(ann, "hello");
    say(viewer("Bot"), "beep", { fromShowSteward: true }); // does not count
    await time.advance(10 * MIN); // one line: nothing
    expect(sent).toEqual([]);
    say(ann, "still here");
    await time.advance(10 * MIN); // two lines since start: first message
    await time.advance(10 * MIN); // quiet since that post: nothing
    say(ann, "a");
    say(ann, "b");
    await time.advance(10 * MIN); // second message
    await time.advance(1 * MIN);
    say(ann, "c");
    say(ann, "d");
    await time.advance(9 * MIN); // back to the first

    expect(sent).toEqual(["Follow on X", "Join the Discord", "Follow on X"]);
  });

  it("follow changes and stop cleanly", async () => {
    const { commands, say, viewer, sent, time } = await setup();
    const timed = await commands.saveTimedMessage({ name: "Reminder", messages: ["Type !commands"], intervalMinutes: 5, minChatLines: 0 });
    await time.advance(5 * MIN);
    expect(sent).toEqual(["Type !commands"]);

    await commands.setTimedMessageEnabled(timed.id, false);
    await time.advance(20 * MIN);
    expect(sent).toHaveLength(1);

    await commands.setTimedMessageEnabled(timed.id, true);
    await time.advance(5 * MIN);
    expect(sent).toHaveLength(2);
    expect(commands.health().state).toBe("ok");

    commands.stop();
    say(viewer("Ann"), "anyone there?");
    await time.advance(60 * MIN);
    expect(sent).toHaveLength(2);
    expect(commands.health()).toEqual({ state: "degraded", reason: "Timed messages are not running, so none will be posted." });
  });

  it("post at stream start without waiting for chat, only while live by default, look again a minute after a skip, and post now", async () => {
    const { commands, engine, say, viewer, sent, time, store } = await setup();
    const timed = await commands.saveTimedMessage({ name: "Hello", messages: ["Welcome in!"], intervalMinutes: 30, minChatLines: 2 });
    expect(timed).toMatchObject({ onlyWhenLive: true, atStreamStart: true, editable: true, nextAt: time.clock.now().getTime() + 30 * MIN });

    expect(store.get(timed.id)?.kind).toBe("timer");
    engine.setLive(false);
    await time.advance(30 * MIN); // offline: skipped, looked at again in a minute
    expect(commands.getTimedMessage(timed.id)?.nextAt).toBe(time.clock.now().getTime() + MIN);
    engine.setLive(true);
    say(viewer("Ann"), "a");
    say(viewer("Ann"), "b");
    await time.advance(MIN);
    expect(sent).toEqual(["Welcome in!"]);

    await time.advance(MIN);
    expect(await commands.postNow(timed.id)).toEqual({ posted: true, message: "Posted." }); // chat is quiet, but "post now" posts
    expect(sent).toHaveLength(2);
    expect(commands.getTimedMessage(timed.id)?.nextAt).toBe(time.clock.now().getTime() + 30 * MIN);
  });
});

describe("timed messages at stream start", () => {
  it("post for a new stream, not for the last one back after a drop nor for one found already running", async () => {
    const { commands, engine, bus, sent, time } = await setup();
    await commands.saveTimedMessage({ name: "Hello", messages: ["Welcome in!"], intervalMinutes: 30, minChatLines: 2 });
    engine.setLive(true);
    const start = async (more: object) => {
      bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: 1, ...more } });
      await time.advance(5 * MIN);
      return sent.length;
    };
    expect(await start({ newStream: false })).toBe(0);
    expect(await start({ late: true })).toBe(0);
    expect(await start({})).toBe(1);
  });
});

describe("commands are rules (decision record 4)", () => {
  it("count uses, fill {count} and {input}, offer !commands once, and keep a rule changed in the rule editor editable in its own editor (UX-001)", async () => {
    const { add, commands, say, viewer, sent, settle, store } = await setup();
    const hug = await add({ name: "hug", reply: "{user} hugs {input} (hug number {count})", cooldownSeconds: 0, userCooldownSeconds: 0 });
    say(viewer("Ann"), "!hug Bob");
    say(viewer("Cy"), "!hug everyone");
    say(viewer("Cy"), "!commands");
    await settle();
    expect(sent).toEqual(["Ann hugs Bob (hug number 1)", "Cy hugs everyone (hug number 2)", "Commands: !hug"]);
    expect(commands.getCommand(hug.id)).toMatchObject({ uses: 2, lastUsed: { by: "Cy" }, editable: true });
    expect(commands.getCommand(COMMANDS_LIST_ID)).toMatchObject({ builtIn: true, name: "commands" });

    // Changed in the rule editor: still editable here, and what the rule editor set is kept.
    await store.update(hug.id, { whileRunning: "queue" });
    expect(commands.getCommand(hug.id)?.editable).toBe(true);
    await add({ id: hug.id, name: "hug", reply: "changed" });
    expect(store.get(hug.id)).toMatchObject({ whileRunning: "queue" });
    expect(commands.getCommand(hug.id)).toMatchObject({
      reply: "changed",
      steps: [{ type: "action", action: "chat.command-reply", params: { text: "changed" } }],
    });

    // A command that plays a sound on its own (made in the rule editor) shows that sound, and stays editable.
    await store.update(hug.id, {
      whileRunning: "parallel",
      actions: { type: "action", action: "sound.play", params: { sound: { source: "library", id: "airhorn" }, volume: 0.4 } },
    });
    expect(commands.getCommand(hug.id)).toMatchObject({ animation: null, sound: { source: "library", id: "airhorn" }, soundVolume: 0.4, editable: true });
    expect(commands.getCommand(hug.id)?.steps).toEqual([
      { type: "action", action: "sound.play", params: { sound: { source: "library", id: "airhorn" }, volume: 0.4 } },
    ]);
  });

  it("copy a command from its saved rule, so the copy runs as the first does: one at a time, stop on error, its own name (AUD5-3)", async () => {
    const { add, commands, store } = await setup();
    const hug = await add({ name: "hug", aliases: ["cuddle"], reply: "{user} hugs {input}", cooldownSeconds: 5, userCooldownSeconds: 0 });
    await add({ name: "hug2", reply: "taken" });
    await store.update(hug.id, { whileRunning: "queue", alsoPlayAlert: false, name: "Hugs for everyone" });
    const copy = await commands.duplicateCommand(hug.id);
    expect(copy).toMatchObject({ name: "hug3", aliases: [], reply: "{user} hugs {input}", cooldownSeconds: 5, enabled: true });
    expect(copy.id).not.toBe(hug.id);
    expect(store.get(copy.id)).toMatchObject({ whileRunning: "queue", alsoPlayAlert: false, name: "!hug3" });
    expect(store.get(hug.id)).toMatchObject({ name: "Hugs for everyone" });
    await expect(commands.duplicateCommand("nope")).rejects.toBeInstanceOf(CommandsError);
  });

  it("take a command read back with its steps and only its reply changed as that change: the same steps are no change (UX-001)", async () => {
    const { add, commands } = await setup();
    const wave = await add({ name: "wave", reply: "hello" });
    // Simple: the reply is the change.
    await commands.saveCommand({ ...commands.getCommand(wave.id)!, reply: "hello again" });
    expect(commands.getCommand(wave.id)).toMatchObject({
      reply: "hello again",
      steps: [{ type: "action", action: "chat.command-reply", params: { text: "hello again" } }],
    });
    // Longer: the reply step changes, the rest stays.
    const wait = { type: "wait" as const, ms: 2000 };
    const say = { type: "action" as const, action: "chat.send", params: { text: "and bye" } };
    await commands.saveCommand({ ...commands.getCommand(wave.id)!, steps: [...commands.getCommand(wave.id)!.steps!, wait, say] });
    await commands.saveCommand({ ...commands.getCommand(wave.id)!, reply: "hi" });
    expect(commands.getCommand(wave.id)?.steps).toEqual([{ type: "action", action: "chat.command-reply", params: { text: "hi" } }, wait, say]);
    // New steps sent win over the form fields sent with them; the reply shown is then the first message's words.
    await commands.saveCommand({ ...commands.getCommand(wave.id)!, steps: [say] });
    expect(commands.getCommand(wave.id)).toMatchObject({ reply: "and bye", steps: [say] });
  });

  it("let a switched-off command share a word with one that is on, and refuse to switch it back on (decision record 39)", async () => {
    const { add, commands, say, viewer, sent, settle } = await setup();
    const mine = await add({ name: "clip", reply: "mine" });
    await commands.setCommandEnabled(mine.id, false);
    const theirs = await add({ name: "clip", reply: "theirs" });
    say(viewer("Ann"), "!clip");
    await settle();
    expect(sent).toEqual(["theirs"]);
    await expect(commands.setCommandEnabled(mine.id, true)).rejects.toBeInstanceOf(CommandsError);
    await commands.setCommandEnabled(theirs.id, false);
    await expect(commands.setCommandEnabled(mine.id, true)).resolves.toMatchObject({ enabled: true });
  });

  it("apply the cooldowns every command shares, let mods skip only when allowed, and answer only while live when asked", async () => {
    const { add, commands, engine, say, viewer, sent, settle, time } = await setup();
    await add({ name: "a", reply: "a", cooldownSeconds: 0, userCooldownSeconds: 0 });
    await add({ name: "b", reply: "b", cooldownSeconds: 0, userCooldownSeconds: 0, modsSkipCooldown: false });
    await add({ name: "live", reply: "live", cooldownSeconds: 0, userCooldownSeconds: 0, liveOnly: true });
    expect(await commands.saveSettings({ sharedCooldownSeconds: 15 })).toEqual({ sharedCooldownSeconds: 15, sharedUserCooldownSeconds: 0 });
    const mo = viewer("Mo", ["moderator"]);
    say(viewer("Ann"), "!a");
    say(viewer("Ann"), "!b"); // within 15 s of any command
    say(mo, "!a"); // mods skip it
    say(mo, "!b"); // not on this one
    await time.advance(15 * S);
    engine.setLive(false);
    say(viewer("Ann"), "!live");
    await settle();
    expect(sent).toEqual(["a", "a"]);
    expect(commands.listCommands().every((c) => c.editable)).toBe(true);
  });

  it("refuse a word a counter answers to (CORE-12)", async () => {
    const chat = { enabled: true, command: "deaths" } as never;
    const { add } = await setup({ counters: () => [{ id: "deaths", name: "Deaths", chat }] });
    await expect(add({ name: "rip", aliases: ["deaths"], reply: "x" })).rejects.toThrow('!deaths is already used by the counter "Deaths".');
  });

  it("refuse !join, !giveaway, !raffle and a saved giveaway's word (decision 68)", async () => {
    const { add } = await setup({
      giveaways: () => [
        { id: "giveaways", name: "Giveaways", words: ["join", "giveaway", "raffle"] },
        { id: "gv-key0001", name: "Game key", words: ["key"] },
      ],
    });
    for (const name of ["join", "giveaway", "raffle"])
      await expect(add({ name, reply: "x" })).rejects.toThrow(`!${name} is already used by giveaways and the Coins raffle.`);
    await expect(add({ name: "gift", aliases: ["key"], reply: "x" })).rejects.toThrow('!key is already used by the giveaway "Game key".');
    await expect(add({ name: "hug", reply: "x" })).resolves.toMatchObject({ name: "hug" });
  });

  it("keep the shared cooldowns the same in the settings and in every command's rule (CORE-11)", async () => {
    const fs = createMemoryFileSystem();
    const first = await setup({ fs });
    const a = await first.add({ name: "a", reply: "a" });
    const b = await first.add({ name: "b", reply: "b" });
    const byHand = await first.add({ name: "c", reply: "c" });
    await first.commands.saveSettings({ sharedCooldownSeconds: 10 });
    await first.store.update(byHand.id, { conditions: [] }); // taken off in the rule editor
    const pairs = (s: typeof first) => [a.id, b.id, byHand.id].map((id) => sharedCooldownsOf(s.store.get(id)!).sharedCooldownSeconds);

    // Commands put back from a backup or a set-up file made with other shared cooldowns.
    await first.settings.importProfile(
      JSON.stringify({
        ...first.settings.exportProfile(["commands"]),
        areas: { commands: { schemaVersion: 2, data: { sharedCooldownSeconds: 25, sharedUserCooldownSeconds: 0 } } },
      }),
    );
    await first.settle();
    await first.settings.flush();
    expect(pairs(first)).toEqual([25, 25, 0]);
    expect(first.commands.getCommand(a.id)?.editable).toBe(true);

    // Cut short between the two saves: the next start finishes it.
    first.commands.stop();
    await first.settings.set(commandsArea, { ...first.settings.get(commandsArea), sharedCooldownSeconds: 40, changing: true });
    const next = await setup({ fs });
    expect(pairs(next)).toEqual([40, 40, 0]);
    expect(next.settings.get(commandsArea).changing).toBeUndefined();
  });

  it("move an earlier version's commands and timed messages into the rule store once, keeping their ids", async () => {
    const legacy = keepLegacyDefinitions({
      commands: [{ id: "old-discord", name: "discord", reply: "Join us", enabled: true }],
      timedMessages: [{ id: "old-socials", name: "Socials", messages: ["Follow me"], intervalMinutes: 10, minChatLines: 0, onlyWhenLive: false }],
    }) as { legacy: { commands: unknown[]; timedMessages: unknown[] } };
    const { commands, store } = await setup({ legacy: legacy.legacy });
    expect(store.list().map((r) => `${r.id}:${r.kind}`)).toEqual(["old-discord:command", "old-socials:timer", `${COMMANDS_LIST_ID}:command`]);
    expect(commands.getCommand("old-discord")).toMatchObject({ reply: "Join us", editable: true });
    expect(commands.getTimedMessage("old-socials")).toMatchObject({ atStreamStart: false, onlyWhenLive: false, editable: true });
  });
});

describe("{game} and {uptime}", () => {
  it("are the category the channel shows now, and the time since it went live", () => {
    const time = createFakeTime();
    let game: string | null = null;
    let since: number | null = null;
    const now = () => channelVariables({ game: () => game, liveSince: () => since, clock: time.clock });
    expect(now()).toEqual({ game: "", uptime: "offline" });
    game = "Minecraft";
    since = time.clock.now().getTime() - (83 * 60 + 5) * S;
    expect(now()).toEqual({ game: "Minecraft", uptime: "1h 23m" });
  });
});

describe("chat commands: the streamer's own animations (S-A11)", () => {
  it("play one of the streamer's own animations, and refuse one that is not there", async () => {
    const { commands } = await setup({ animationExists: (id) => id === "confetti-burst" || id === "marquee-follow" });
    const hype = await commands.saveCommand({ name: "hype", reply: "", animation: "confetti-burst" });
    expect(hype).toMatchObject({ animation: "confetti-burst", editable: true });
    expect(await commands.saveCommand({ id: hype.id, name: "hype", animation: "marquee-follow" })).toMatchObject({ animation: "marquee-follow" });
    await expect(commands.saveCommand({ id: hype.id, name: "hype", animation: "not-there" })).rejects.toThrow(
      'There is no animation called "not-there" in this copy of ShowSteward.',
    );
  });
});

describe("chat commands: a different sound (S-13 Sound)", () => {
  // One of the streamer's own animations with a sound of its own, counted as "Alert sounds" and set to "Play anyway".
  const parsed = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "my-hype",
    name: "My hype",
    stage: { width: 1920, height: 1080 },
    durationMs: 3000,
    kind: "html",
    html: '<p>HYPE</p><ss-sound asset="my-horn.mp3" bus="alerts" when-muted="play"></ss-sound>',
    css: "",
  });
  if (!parsed.ok) throw new Error(parsed.error);
  const mine: AnimationDocument = parsed.value;

  it("keeps the choice in the rule, and the play request carries it instead of the animation's own sound, counted as the sound it replaced", async () => {
    const files = new Set(["my-horn.mp3", "boing.ogg"]);
    const t = await setup({ animationExists: (id) => id === mine.id || id === "hype-burst", soundFileExists: (asset) => files.has(asset) });
    const published: StreamEvent[] = [];
    t.actions.register(
      createAnimationAction({
        publish: (e) => void published.push(e),
        newId: () => `play-${published.length + 1}`,
        now: () => 0,
        userAnimations: (id) => (id === mine.id ? mine : undefined),
        soundFiles: (asset) => (files.has(asset) ? { asset, name: asset } : undefined),
      }),
    );
    const playOf = async (command: string) => {
      published.length = 0;
      t.say(t.viewer("Rookwood"), command);
      await t.settle();
      const play = published.find((e) => e.type === ANIMATION_FEED_EVENTS.play)?.payload as
        { document: AnimationDocument | null; silent?: boolean; sound: unknown } | undefined;
      if (!play) throw new Error("nothing was played");
      return play;
    };

    // A new command plays the animation's own sound.
    const hype = await t.add({ name: "hype", reply: "", animation: mine.id, cooldownSeconds: 0, userCooldownSeconds: 0 });
    expect(hype).toMatchObject({ sound: { source: "animation" }, soundVolume: 1, editable: true });
    let play = await playOf("!hype");
    expect(play).toMatchObject({ document: mine, sound: null });

    // One of ShowSteward's own sounds: the page is told to leave the animation's own out, and the new sound counts as it did.
    expect(await t.add({ id: hype.id, name: "hype", sound: { source: "library", id: "soft-chime" }, soundVolume: 0.5 })).toMatchObject({
      sound: { source: "library", id: "soft-chime" },
      soundVolume: 0.5,
      editable: true,
    });
    play = await playOf("!hype");
    expect(play).toMatchObject({ document: mine, silent: true });
    expect(play.sound).toEqual({ asset: "soft-chime.ogg", volume: 0.5, bus: "alerts", whenMuted: "play" });

    // One of the streamer's files; then No sound, which is silent.
    await t.add({ id: hype.id, name: "hype", sound: { source: "file", asset: "boing.ogg" } });
    expect((await playOf("!hype")).sound).toMatchObject({ asset: "boing.ogg", volume: 0.5 });
    await t.add({ id: hype.id, name: "hype", sound: { source: "none" } });
    play = await playOf("!hype");
    expect(play).toMatchObject({ silent: true, sound: null });

    // A built-in's HTML has no sound in it: a chosen sound counts as the command's lane, Effect sounds.
    await t.add({ id: hype.id, name: "hype", animation: "hype-burst", sound: { source: "library", id: "whoosh" }, soundVolume: 1 });
    expect((await playOf("!hype")).sound).toEqual({ asset: "whoosh.ogg", volume: 1 });

    // A step from the rule editor or an assistant that says nothing of its sound: the form says what is heard.
    const unset = (animation: string) =>
      t.add({
        id: hype.id,
        name: "hype",
        steps: [{ type: "action", action: "overlay.animation", params: { animation, lane: "effects", sound: null, wait: false } }],
      });
    expect((await unset(mine.id)).sound).toEqual({ source: "animation" });
    play = await playOf("!hype");
    expect(play).toMatchObject({ document: mine, sound: null });
    expect(play.silent).toBeUndefined();
    expect((await unset("hype-burst")).sound).toEqual({ source: "none" });
    expect((await playOf("!hype")).sound).toBeNull();

    // A plain id is one of ShowSteward's own (the form's first version); files must still be there.
    expect(await t.add({ id: hype.id, name: "hype", sound: "airhorn" })).toMatchObject({ sound: { source: "library", id: "airhorn" } });
    await expect(t.add({ id: hype.id, name: "hype", sound: { source: "file", asset: "gone.ogg" } })).rejects.toThrow(
      "That sound file is no longer in your media library. Choose another sound, or No sound.",
    );
    await expect(t.add({ id: hype.id, name: "hype", soundVolume: 2 })).rejects.toThrow("The volume must be from 0% to 100%.");
  });
});

describe("chat commands: Read aloud (S-13, decision record 40)", () => {
  it("read what the viewer typed after the reply, do nothing for a bare !tts, keep the form editable, and check words of my own", async () => {
    const { add, actions, commands, say, viewer, sent, settle } = await setup();
    const read: { input: string; params: Record<string, unknown> }[] = [];
    actions.register<Record<string, unknown>>({
      name: "read-aloud",
      label: "Read aloud",
      parse: (p) => p,
      run: (params, ctx) => void read.push({ input: ctx.variables.input ?? "", params }),
    });
    const step = { voice: null, speed: 1, volume: 0.8, read: "message" as const, text: "" };
    const tts = await add({ name: "tts", cooldownSeconds: 20, userCooldownSeconds: 0, readAloud: step });
    expect(tts).toMatchObject({ reply: "", readAloud: step, editable: true });

    say(viewer("Ann"), "!tts");
    await settle();
    expect(read).toEqual([]);
    // The bare !tts started no cooldown.
    say(viewer("Ann"), "!tts that creeper had a plan");
    say(viewer("Bob"), "!tts me too");
    await settle();
    expect(read.map((r) => r.input)).toEqual(["that creeper had a plan"]);
    expect(read[0]?.params).toMatchObject({ volume: 0.8, read: "message", minAmount: null });
    expect(sent).toEqual([]);

    const words = await add({ id: tts.id, name: "tts", readAloud: { ...step, read: "words", text: " {user} says: {input} " } });
    expect(words).toMatchObject({ readAloud: { read: "words", text: "{user} says: {input}" }, editable: true });
    await expect(add({ id: tts.id, name: "tts", readAloud: { ...step, read: "words", text: "{nope}" } })).rejects.toMatchObject({ code: "invalid" });
    await expect(add({ id: tts.id, name: "tts", readAloud: { ...step, read: "words", text: "  " } })).rejects.toMatchObject({ code: "invalid" });
    // Taking Read aloud away needs a reply again.
    await expect(add({ id: tts.id, name: "tts", readAloud: null })).rejects.toMatchObject({ code: "invalid" });
    expect(commands.getCommand(tts.id)?.readAloud?.read).toBe("words");
  });
});
