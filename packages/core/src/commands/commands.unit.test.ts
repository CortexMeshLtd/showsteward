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
import { createCommands } from "./commands.js";
import { COMMANDS_LIST_ID, sharedCooldownsOf } from "./compile.js";
import { commandsArea, keepLegacyDefinitions, type ChatCommandInput } from "./definitions.js";
import { createCommandWords, type CommandWordsDeps } from "./words.js";

const MIN = 60_000;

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

describe("commands are rules (decision record 4)", () => {
  it("copy a command from its saved rule, so the copy runs as the first does: one at a time, and under its own name (AUD5-3)", async () => {
    const { add, commands, store } = await setup();
    const hug = await add({ name: "hug", reply: "{user} hugs {input}" });
    await store.update(hug.id, { whileRunning: "queue", alsoPlayAlert: false, name: "Hugs for everyone" });
    const copy = await commands.duplicateCommand(hug.id);
    expect(store.get(copy.id)).toMatchObject({ whileRunning: "queue", alsoPlayAlert: false, name: "!hug2" });
  });

  it("take a command read back with its steps and only its reply changed as that change: the same steps are no change (UX-001)", async () => {
    const { add, commands } = await setup();
    const reply = (text: string) => ({ type: "action" as const, action: "chat.command-reply", params: { text } });
    const wait = { type: "wait" as const, ms: 2000 };
    const say = { type: "action" as const, action: "chat.send", params: { text: "and bye" } };
    const wave = await add({ name: "wave", steps: [reply("hello"), wait, say] });
    await commands.saveCommand({ ...commands.getCommand(wave.id)!, reply: "hi" });
    expect(commands.getCommand(wave.id)?.steps).toEqual([reply("hi"), wait, say]);
    // New steps sent win over the form fields sent with them; the reply shown is then the first message's words.
    await commands.saveCommand({ ...commands.getCommand(wave.id)!, steps: [say] });
    expect(commands.getCommand(wave.id)).toMatchObject({ reply: "and bye", steps: [say] });
  });

  it("show and keep the sound of a command that only plays a sound, made in the rule editor", async () => {
    const { add, commands, store } = await setup();
    const hug = await add({ name: "hug", reply: "hugs" });
    const horn = { type: "action" as const, action: "sound.play", params: { sound: { source: "library" as const, id: "airhorn" }, volume: 0.4 } };
    await store.update(hug.id, { actions: horn });
    expect(commands.getCommand(hug.id)).toMatchObject({ animation: null, sound: horn.params.sound, soundVolume: 0.4, editable: true, steps: [horn] });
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

describe("chat commands: the streamer's own animations (S-A11)", () => {
  it("refuse an animation that is not there", async () => {
    const { commands } = await setup({ animationExists: () => false });
    await expect(commands.saveCommand({ name: "hype", animation: "not-there" })).rejects.toThrow(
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

describe("the cooldowns every command shares", () => {
  it("let mods skip them only when the command allows it", async () => {
    const { add, commands, say, viewer, sent, settle } = await setup();
    await add({ name: "a", reply: "a", cooldownSeconds: 0, userCooldownSeconds: 0 });
    await add({ name: "b", reply: "b", cooldownSeconds: 0, userCooldownSeconds: 0, modsSkipCooldown: false });
    await commands.saveSettings({ sharedCooldownSeconds: 15 });
    const mo = viewer("Mo", ["moderator"]);
    say(viewer("Ann"), "!a");
    say(viewer("Ann"), "!b"); // within 15 s of any command
    say(mo, "!a"); // mods skip it
    say(mo, "!b"); // not on this one
    await settle();
    expect(sent).toEqual(["a", "a"]);
  });
});

describe("timed messages", () => {
  it("post only while live unless told otherwise", async () => {
    const { commands } = await setup();
    expect(await commands.saveTimedMessage({ name: "Hello", messages: ["Hi"], intervalMinutes: 10 })).toMatchObject({ onlyWhenLive: true });
  });

  it("stop when switched off, and post again once switched back on", async () => {
    const { commands, sent, time } = await setup();
    const timed = await commands.saveTimedMessage({ name: "Reminder", messages: ["Type !commands"], intervalMinutes: 5, minChatLines: 0 });
    await time.advance(5 * MIN);
    expect(sent).toEqual(["Type !commands"]);

    await commands.setTimedMessageEnabled(timed.id, false);
    await time.advance(20 * MIN);
    expect(sent).toHaveLength(1);

    await commands.setTimedMessageEnabled(timed.id, true);
    await time.advance(5 * MIN);
    expect(sent).toHaveLength(2);
  });
});

describe("chat commands: Read aloud (S-13, decision record 40)", () => {
  it("refuse words of my own that are empty or can't be filled in, and a command left with nothing to do", async () => {
    const { add } = await setup();
    const step = { voice: null, speed: 1, volume: 0.8, read: "message" as const, text: "" };
    const tts = await add({ name: "tts", readAloud: step });
    const refused = (readAloud: Parameters<typeof add>[0]["readAloud"]) =>
      expect(add({ id: tts.id, name: "tts", readAloud })).rejects.toMatchObject({ code: "invalid" });
    await refused({ ...step, read: "words", text: "{nope}" });
    await refused({ ...step, read: "words", text: "  " });
    await refused(null);
  });
});
