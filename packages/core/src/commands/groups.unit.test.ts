/**
 * Command groups (S-12 "Commands in groups"): a group switched off stops its commands without touching their
 * own switches; its who and cooldowns are what its commands use unless they set their own; deleting it leaves
 * its commands with what they used; and groups travel with the commands in set-up files. The real engine,
 * rule store and settings, with a fake chat and clock.
 */
import { eventCatalogue } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ChatSendResult } from "../chat/index.js";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea, type Rule } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createCommands, type Commands } from "./commands.js";
import { commandsArea, parseCommandsSettings } from "./definitions.js";

async function setup(fs: MemoryFileSystem = createMemoryFileSystem()) {
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [rulesArea, commandsArea], fs });
  await settings.open();
  const store = createRuleStore({ settings, clock: time.clock, logger: silentLogger });
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const chat = {
    send: (): Promise<ChatSendResult> => Promise.resolve({ ok: true, from: "broadcaster", messageIds: [], fellBack: false }),
    preview: (text: string) => ({ ok: true as const, parts: [text], from: "broadcaster" as const }),
    isOwnMessage: () => false,
  };
  const actions = createActionRegistry();
  let commands: Commands | null = null;
  const engine = createEngine({
    bus,
    rules: store,
    actions,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
    heldOff: (rule) => commands?.groupOff(rule) ?? null,
  });
  let n = 0;
  commands = createCommands({
    settings,
    rules: store,
    engine,
    bus,
    chat,
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
    newId: () => `d${++n}`,
  });
  commands.registerActions(actions);
  engine.start();
  engine.setLive(true);
  await commands.start();
  const rule = (id: string): Rule => store.get(id) as Rule;
  return { commands, engine, store, settings, rule, fs };
}

describe("command groups (S-12)", () => {
  it("a command given a who of its own starts from the group's and stays there; one taken out of the group keeps what it used", async () => {
    const t = await setup();
    const group = await t.commands.saveGroup({ name: "Mods only", permission: "moderators", cooldownSeconds: 30, userCooldownSeconds: 0 });
    const a = await t.commands.saveCommand({ name: "a", reply: "A!", group: group.id });
    const b = await t.commands.saveCommand({ name: "b", reply: "B!", group: group.id });
    await t.commands.saveCommand({ id: a.id, name: "a", groupWho: false });
    await t.commands.saveGroup({ id: group.id, permission: "subscribers" });
    expect(t.commands.getCommand(a.id)).toMatchObject({ permission: "moderators", groupWho: false, cooldownSeconds: 30, groupWait: true });

    // Unticked in Group settings.
    await t.commands.saveGroup({ id: group.id }, [a.id]);
    expect(t.commands.getCommand(b.id)).toMatchObject({ permission: "subscribers", cooldownSeconds: 30 });
    expect(t.commands.getCommand(b.id)?.group).toBeUndefined();
  });

  it("the health check counts the commands that can run, so not those of a group that is off, and says when timed messages have stopped", async () => {
    const t = await setup();
    const a = await t.commands.saveCommand({ name: "a", reply: "A!" });
    await t.commands.saveCommand({ name: "b", reply: "B!" });
    const group = await t.commands.saveGroup({ name: "Raid tools" }, [a.id]);
    await t.commands.setGroupEnabled(group.id, false);
    // !commands is the other one that is on.
    expect(t.commands.health()).toEqual({ state: "ok", reason: "2 commands are on, and 0 timed messages are on." });
    t.commands.stop();
    expect(t.commands.health()).toEqual({ state: "degraded", reason: "Timed messages are not running, so none will be posted." });
  });

  it("a change cut short is finished at the next start, and a file from before groups reads as none", async () => {
    const first = await setup();
    const group = await first.commands.saveGroup({ name: "Raid tools", permission: "vips", cooldownSeconds: 20 });
    const a = await first.commands.saveCommand({ name: "a", reply: "A!", group: group.id });

    // The groups saved, the rules not yet: the next start gives the commands the group's values.
    first.commands.stop();
    const stored = first.settings.get(commandsArea);
    await first.settings.set(commandsArea, { ...stored, groups: [{ ...group, cooldownSeconds: 90 }], changing: true });
    const next = await setup(first.fs);
    expect(next.commands.getCommand(a.id)).toMatchObject({ cooldownSeconds: 90, groupWait: true });
    expect(next.settings.get(commandsArea).changing).toBeUndefined();

    expect(parseCommandsSettings({ sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 }).groups).toEqual([]);
  });
});
