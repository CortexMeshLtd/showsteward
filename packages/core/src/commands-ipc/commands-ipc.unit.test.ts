/**
 * The Commands screen's methods on the real commands module, rule store and engine (in-memory
 * settings), with every params and result checked against the app contract as the IPC server would.
 */
import { appContract, COMMAND_PERMISSION_LEVELS, COMMANDS_LIMITS, eventCatalogue, type MethodName, type AppContract } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  COMMAND_PERMISSIONS,
  CommandsError,
  createCommands,
  commandsArea,
  MAX_ALIASES,
  MAX_COMMANDS,
  MAX_INTERVAL_MINUTES,
  MAX_MIN_CHAT_LINES,
  MAX_REPLY_LENGTH,
  MAX_ROTATION,
  MAX_TIMED_MESSAGES,
  parseCommand,
} from "../commands/index.js";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea } from "../engine/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createCommandsHandlers, type CommandsHandlerDeps } from "./commands-ipc.js";

async function setup() {
  const clock = { now: () => new Date(1_700_000_000_000) };
  /** Time stands still here: a timed message's 20 minutes never start on the computer's own clock. */
  const schedule = () => () => undefined;
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [commandsArea, rulesArea], fs: createMemoryFileSystem() });
  await settings.open();
  let n = 0;
  const rules = createRuleStore({ settings, clock, logger: silentLogger });
  const bus = createEventBus({ clock, logger: silentLogger, catalogue: eventCatalogue });
  const actions = createActionRegistry();
  const engine = createEngine({ bus, rules, actions, clock, schedule, logger: silentLogger });
  const sent: string[] = [];
  const commands = createCommands({
    settings,
    rules,
    engine,
    bus,
    chat: {
      send: (request) => {
        sent.push(request.text);
        return Promise.resolve({ ok: true, from: "broadcaster", messageIds: [], fellBack: false });
      },
      preview: (text: string) => ({ ok: true as const, parts: [text], from: "broadcaster" as const }),
      isOwnMessage: () => false,
    },
    clock,
    schedule,
    logger: silentLogger,
    newId: () => `d${++n}`,
  });
  commands.registerActions(actions);
  await commands.start();
  // A light the streamer hasn't connected yet: its steps are kept but need a look (S-13-lights).
  actions.register({
    name: "test.lamp",
    label: "Turn on a lamp",
    parse: (p) => p,
    run: () => undefined,
    problem: () => "Connect the lamp first, in Integrations.",
  });
  const handlers = createCommandsHandlers(commands, (steps) => actions.check(steps));
  /** Calls a method as the IPC server does: params parsed by the contract, the result checked by it. */
  const call = async <M extends keyof typeof handlers & MethodName<AppContract>>(method: M, params: unknown): Promise<unknown> => {
    const parsed = appContract.parseParams(method, params);
    if (!parsed.ok) throw new Error(`params refused: ${parsed.error}`);
    const result = await (handlers[method] as (p: unknown) => unknown)(parsed.value);
    const checked = appContract.parseResult(method, result);
    if (!checked.ok) throw new Error(`result refused: ${checked.error}`);
    return checked.value;
  };
  const failure = (run: Promise<unknown>) =>
    run.then(
      () => expect.unreachable("should have failed"),
      (err: unknown) => err,
    );
  return { settings, rules, commands, call, failure, sent };
}

describe("commands methods", () => {
  it("add, replace, switch off and remove commands and timed messages, keeping what a window did not send", async () => {
    const t = await setup();
    const added = await t.call("commands.save", {
      command: { name: " !Discord ", aliases: ["dc"], reply: "Join us, {user}: discord.gg/x", permission: "subscribers" },
    });
    expect(added).toEqual({
      id: "d1",
      name: "discord",
      aliases: ["dc"],
      reply: "Join us, {user}: discord.gg/x",
      permission: "subscribers",
      cooldownSeconds: 10,
      userCooldownSeconds: 30,
      enabled: true,
      animation: null,
      sound: { source: "animation" },
      soundVolume: 1,
      modsSkipCooldown: true,
      liveOnly: false,
      readAloud: null,
      price: null,
      steps: [{ type: "action", action: "chat.command-reply", params: { text: "Join us, {user}: discord.gg/x" } }],
      extraTriggers: [],
      extraChecks: [],
      uses: 0,
      lastUsed: null,
      editable: true,
      builtIn: false,
      updated: expect.any(Number) as unknown,
    });

    const off = (await t.call("commands.setEnabled", { id: "d1", enabled: false })) as { updated: number };
    // An editor that opened it before it was switched off can't write over that (UIB-9).
    const stale = t.call("commands.save", { command: { id: "d1", name: "discord", enabled: true }, readAt: (added as { updated: number }).updated });
    await expect(stale).rejects.toMatchObject({ code: "bad_request", message: "This was changed somewhere else after you opened it, so nothing was saved." });
    expect(await t.call("commands.save", { command: { id: "d1", name: "discord" }, readAt: off.updated })).toMatchObject({ enabled: false });
    const replaced = await t.call("commands.save", { command: { id: "d1", name: "discord", reply: "New words", cooldownSeconds: 0 } });
    expect(replaced).toMatchObject({ id: "d1", aliases: ["dc"], reply: "New words", cooldownSeconds: 0, enabled: false });

    const timed = await t.call("timedMessages.save", {
      timedMessage: { name: "Socials", messages: ["Follow along: {commands}", "Second"], intervalMinutes: 20 },
    });
    expect(timed).toMatchObject({
      id: "d2",
      name: "Socials",
      enabled: true,
      messages: ["Follow along: {commands}", "Second"],
      intervalMinutes: 20,
      minChatLines: 5,
      onlyWhenLive: true,
      atStreamStart: true,
      editable: true,
    });
    expect(await t.call("timedMessages.postNow", { id: "d2" })).toEqual({ posted: true, message: "Posted." });
    expect(t.sent).toEqual(["Follow along: !commands"]); // !discord is switched off
    expect(await t.call("timedMessages.setEnabled", { id: "d2", enabled: false })).toMatchObject({ enabled: false, nextAt: null });
    expect(await t.call("commands.saveSettings", { settings: { sharedCooldownSeconds: 15 } })).toEqual({
      sharedCooldownSeconds: 15,
      sharedUserCooldownSeconds: 0,
    });

    const list = (await t.call("commands.list", {})) as {
      commands: unknown[];
      timedMessages: unknown[];
      placeholders: { command: string[]; timedMessage: string[] };
      settings: unknown;
    };
    expect(list.commands).toHaveLength(2); // and the built-in !commands
    expect(list.timedMessages).toHaveLength(1);
    expect(list.placeholders.command).toEqual(expect.arrayContaining(["user", "input", "count", "game", "uptime"]));
    expect(list.placeholders.timedMessage).toEqual([
      "commands",
      "game",
      "uptime",
      "song",
      "song_artist",
      "top_cheerer",
      "top_gifter",
      "top_donation",
      "next_stream",
    ]);
    expect(list.settings).toEqual({ sharedCooldownSeconds: 15, sharedUserCooldownSeconds: 0 });

    expect(await t.call("commands.remove", { id: "d1" })).toBeNull();
    expect(await t.call("timedMessages.remove", { id: "d2" })).toBeNull();
    expect(t.rules.list().map((r) => r.kind)).toEqual(["command"]);
  });

  it("answer a broken rule or a missing item as bad_request in the module's own words, and a failed save as internal", async () => {
    const t = await setup();
    const empty = await t.failure(t.call("commands.save", { command: { name: "hi", reply: "   " } }));
    expect(empty).toBeInstanceOf(IpcMethodError);
    expect(empty).toMatchObject({ code: "bad_request", message: "The reply cannot be empty." });

    // Too long for the module but within the contract's room: the streamer reads the module's sentence.
    const long = await t.failure(t.call("commands.save", { command: { name: "hi", reply: "x".repeat(MAX_REPLY_LENGTH + 1) } }));
    expect(long).toMatchObject({ code: "bad_request", message: `The reply must be at most ${MAX_REPLY_LENGTH} characters.` });

    await t.call("commands.save", { command: { name: "discord", reply: "hi" } });
    const clash = await t.failure(t.call("commands.save", { command: { name: "dc", aliases: ["discord"], reply: "hi" } }));
    expect(clash).toMatchObject({ code: "bad_request", message: "!discord is already used by the command !discord." });
    expect(await t.failure(t.call("timedMessages.remove", { id: "gone" }))).toMatchObject({
      code: "bad_request",
      message: "That timed message no longer exists.",
    });

    const throwing = (error: Error): CommandsHandlerDeps => ({ ...t.commands, removeCommand: () => Promise.reject(error) });
    const readOnly = createCommandsHandlers(throwing(new CommandsError("read-only", "Update ShowSteward to edit them.")));
    await expect(readOnly["commands.remove"]({ id: "d1" })).rejects.toMatchObject({ code: "bad_request", message: "Update ShowSteward to edit them." });
    const writeFailed = createCommandsHandlers(throwing(new CommandsError("write-failed", "ShowSteward could not save your commands.")));
    await expect(writeFailed["commands.remove"]({ id: "d1" })).rejects.toMatchObject({
      code: "internal",
      message: "ShowSteward could not save your commands.",
    });
    // Anything else is left for the IPC server to log and answer generically.
    const other = new Error("disk on fire");
    await expect(createCommandsHandlers(throwing(other))["commands.remove"]({ id: "d1" })).rejects.toBe(other);
  });

  it("send what needs a look in a command's steps with it, in the Core's words (S-13-lights)", async () => {
    const t = await setup();
    const lamp = { type: "action", action: "test.lamp", params: {} };
    const saved = await t.call("commands.save", {
      command: { name: "lamp", steps: [{ type: "action", action: "chat.command-reply", params: { text: "On it" } }, lamp] },
    });
    const look = [{ path: "actions.steps[1]", action: "test.lamp", reason: "Connect the lamp first, in Integrations." }];
    expect(saved).toMatchObject({ problems: look });
    expect(await t.call("commands.setEnabled", { id: "d1", enabled: false })).toMatchObject({ problems: look });
    expect(((await t.call("commands.list", {})) as { commands: unknown[] }).commands).toContainEqual(expect.objectContaining({ id: "d1", problems: look }));
    // Nothing to look at: no problems field at all.
    expect(
      await t.call("commands.save", {
        command: { id: "d1", name: "lamp", steps: [{ type: "action", action: "chat.command-reply", params: { text: "Off" } }] },
      }),
    ).not.toHaveProperty("problems");
  });

  it("keep the protocol's copy of the module's limits, permissions and placeholders in step", async () => {
    const t = await setup();
    expect(COMMANDS_LIMITS).toMatchObject({
      maxCommands: MAX_COMMANDS,
      maxAliases: MAX_ALIASES,
      maxTimedMessages: MAX_TIMED_MESSAGES,
      maxRotation: MAX_ROTATION,
      maxReplyLength: MAX_REPLY_LENGTH,
      maxIntervalMinutes: MAX_INTERVAL_MINUTES,
      maxMinChatLines: MAX_MIN_CHAT_LINES,
    });
    // The module does not export its cooldown limit: check the edge with its parser.
    const max = COMMANDS_LIMITS.maxCooldownSeconds;
    expect(parseCommand({ id: "a", name: "a", reply: "a", cooldownSeconds: max }).cooldownSeconds).toBe(max);
    expect(() => parseCommand({ id: "a", name: "a", reply: "a", cooldownSeconds: max + 1 })).toThrow(`from 0 to ${max}.`);
    expect([...COMMAND_PERMISSION_LEVELS]).toEqual([...COMMAND_PERMISSIONS]);
    expect(await t.call("commands.list", {})).toMatchObject({ limits: { maxReplyLength: MAX_REPLY_LENGTH, maxRotation: MAX_ROTATION } });
  });

  it("make, switch off and delete command groups through the contract, listed with the commands", async () => {
    const t = await setup();
    const a = (await t.call("commands.save", { command: { name: "a", reply: "A" } })) as { id: string };
    const group = (await t.call("commands.saveGroup", {
      group: { name: " Raid  tools ", permission: "moderators", cooldownSeconds: 30 },
      commands: [a.id],
    })) as {
      id: string;
    };
    expect(group).toMatchObject({ name: "Raid tools", enabled: true, permission: "moderators", cooldownSeconds: 30, userCooldownSeconds: 0 });
    expect(await t.call("commands.setGroupEnabled", { id: group.id, enabled: false })).toMatchObject({ enabled: false });
    const list = (await t.call("commands.list", {})) as { groups: unknown[]; commands: { id: string; group?: string; permission: string }[] };
    expect(list.groups).toHaveLength(1);
    expect(list.commands.find((c) => c.id === a.id)).toMatchObject({ group: group.id, groupWho: true, permission: "moderators" });
    expect(await t.failure(t.call("commands.saveGroup", { group: { name: "" } }))).toMatchObject({ code: "bad_request", message: "Give the group a name." });
    expect(await t.call("commands.removeGroup", { id: group.id })).toBeNull();
    expect(((await t.call("commands.list", {})) as { groups: unknown[] }).groups).toEqual([]);
  });
});
