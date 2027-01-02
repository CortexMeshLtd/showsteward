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
import { createCommandsHandlers } from "./commands-ipc.js";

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
  const commands = createCommands({
    settings,
    rules,
    engine,
    bus,
    chat: {
      send: () => Promise.resolve({ ok: true, from: "broadcaster", messageIds: [], fellBack: false }),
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
  return { settings, commands, call, failure };
}

describe("commands methods", () => {
  it("answer a broken rule as bad_request in the module's own words, a failed save as internal, and leave the rest to the IPC server", async () => {
    const t = await setup();
    // Too long for the module but within the contract's room: the streamer reads the module's sentence.
    const long = await t.failure(t.call("commands.save", { command: { name: "hi", reply: "x".repeat(MAX_REPLY_LENGTH + 1) } }));
    expect(long).toBeInstanceOf(IpcMethodError);
    expect(long).toMatchObject({ code: "bad_request", message: `The reply must be at most ${MAX_REPLY_LENGTH} characters.` });

    const throwing = (error: Error) => createCommandsHandlers({ ...t.commands, removeCommand: () => Promise.reject(error) });
    await expect(
      throwing(new CommandsError("write-failed", "ShowSteward could not save your commands."))["commands.remove"]({ id: "d1" }),
    ).rejects.toMatchObject({
      code: "internal",
      message: "ShowSteward could not save your commands.",
    });
    // Logged there, and answered generically.
    const other = new Error("disk on fire");
    await expect(throwing(other)["commands.remove"]({ id: "d1" })).rejects.toBe(other);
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
});
