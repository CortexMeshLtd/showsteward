/**
 * Command groups (S-12 "Commands in groups"): a group switched off stops its commands without touching their
 * own switches; its who and cooldowns are what its commands use unless they set their own; deleting it leaves
 * its commands with what they used; and groups travel with the commands in set-up files. The real engine,
 * rule store and settings, with a fake chat and clock.
 */
import { eventCatalogue } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ChatSendRequest, ChatSendResult } from "../chat/index.js";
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
  const sent: string[] = [];
  const chat = {
    send(request: ChatSendRequest): Promise<ChatSendResult> {
      sent.push(request.text);
      return Promise.resolve({ ok: true, from: "broadcaster", messageIds: [`sent-${sent.length}`], fellBack: false });
    },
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
  let m = 0;
  /** A viewer's chat line, then the replies it led to. */
  const say = async (text: string, roles: string[] = []): Promise<string[]> => {
    const before = sent.length;
    const who = { id: `id-v${++m}`, login: `v${m}`, displayName: `V${m}`, roles };
    bus.publish({ type: "chat.message", source: "twitch", payload: { messageId: `m${m}`, user: who, text, fromShowSteward: false } });
    await time.advance(0);
    return sent.slice(before);
  };
  const rule = (id: string): Rule => store.get(id) as Rule;
  return { commands, engine, store, settings, say, rule, time, fs };
}

describe("command groups (S-12)", () => {
  it("a group switched off stops its commands everywhere, and switching it on brings back what was on", async () => {
    const t = await setup();
    const a = await t.commands.saveCommand({ name: "a", reply: "A!", cooldownSeconds: 0, userCooldownSeconds: 0 });
    const b = await t.commands.saveCommand({ name: "b", reply: "B!", cooldownSeconds: 0, userCooldownSeconds: 0, enabled: false });
    await t.commands.saveCommand({ name: "c", reply: "C!", cooldownSeconds: 0, userCooldownSeconds: 0 });
    const group = await t.commands.saveGroup({ name: "Raid tools" }, [a.id, b.id]);
    expect(t.commands.getCommand(a.id)).toMatchObject({ group: group.id, groupWho: true, groupWait: true });
    expect(await t.say("!a")).toEqual(["A!"]);

    await t.commands.setGroupEnabled(group.id, false);
    expect(await t.say("!a")).toEqual([]);
    expect(await t.say("!c")).toEqual(["C!"]);
    // Hotkeys, deck buttons and the dashboard are stopped too, with the reason.
    const event = { id: "e1", type: "chat.command", timestamp: 0, source: "test", payload: {} } as const;
    expect(t.engine.runRule(a.id, event)).toMatchObject({ fired: false, reason: "Its group Raid tools is off." });
    // !commands leaves it out; each command's own switch is untouched.
    expect((await t.say("!commands"))[0]).toBe("Commands: !c");
    expect([t.rule(a.id).enabled, t.rule(b.id).enabled]).toEqual([true, false]);
    expect(t.commands.health().reason).toBe("2 commands are on, and 0 timed messages are on.");

    await t.commands.setGroupEnabled(group.id, true);
    expect(await t.say("!a")).toEqual(["A!"]);
    expect(await t.say("!b")).toEqual([]);
  });

  it("its commands use the group's who and cooldowns unless they set their own, and follow a change to the group", async () => {
    const t = await setup();
    const group = await t.commands.saveGroup({ name: "Mods only", permission: "moderators", cooldownSeconds: 30, userCooldownSeconds: 0 });
    const a = await t.commands.saveCommand({ name: "a", reply: "A!", group: group.id });
    const b = await t.commands.saveCommand({ name: "b", reply: "B!", group: group.id, groupWait: false, cooldownSeconds: 5, userCooldownSeconds: 0 });
    expect(a).toMatchObject({ permission: "moderators", cooldownSeconds: 30, userCooldownSeconds: 0, groupWho: true, groupWait: true });
    expect(b).toMatchObject({ permission: "moderators", cooldownSeconds: 5, groupWho: true, groupWait: false });
    expect(await t.say("!a")).toEqual([]);
    expect(await t.say("!a", ["moderator"])).toEqual(["A!"]);

    await t.commands.saveGroup({ id: group.id, permission: "everyone", cooldownSeconds: 60 });
    expect(t.commands.getCommand(a.id)).toMatchObject({ permission: "everyone", cooldownSeconds: 60 });
    expect(t.commands.getCommand(b.id)).toMatchObject({ permission: "everyone", cooldownSeconds: 5 });

    // Its own who starts from the group's, and stays when the group changes again.
    await t.commands.saveCommand({ id: a.id, name: "a", groupWho: false });
    await t.commands.saveGroup({ id: group.id, permission: "subscribers" });
    expect(t.commands.getCommand(a.id)).toMatchObject({ permission: "everyone", groupWho: false, cooldownSeconds: 60, groupWait: true });
    expect(t.commands.getCommand(b.id)).toMatchObject({ permission: "subscribers" });

    // Unticked in Group settings: it leaves, keeping what it used.
    await t.commands.saveGroup({ id: group.id }, [a.id]);
    expect(t.commands.getCommand(b.id)).toMatchObject({ permission: "subscribers", cooldownSeconds: 5 });
    expect(t.commands.getCommand(b.id)?.group).toBeUndefined();
    await expect(t.commands.saveGroup({ name: "mods ONLY" })).rejects.toThrow("There is already a group called Mods only.");
    await expect(t.commands.saveCommand({ name: "z", reply: "z", group: "g-gone" })).rejects.toThrow("That group no longer exists. Choose another.");
  });

  it("deleting a group leaves its commands, with who can use them and their cooldowns as they were", async () => {
    const t = await setup();
    const group = await t.commands.saveGroup({ name: "Mods only", permission: "moderators", cooldownSeconds: 45, userCooldownSeconds: 120, enabled: false });
    const a = await t.commands.saveCommand({ name: "a", reply: "A!", group: group.id });
    await t.commands.removeGroup(group.id);
    expect(t.commands.listGroups()).toEqual([]);
    expect(t.commands.getCommand(a.id)).toMatchObject({ permission: "moderators", cooldownSeconds: 45, userCooldownSeconds: 120, enabled: true });
    expect(t.commands.getCommand(a.id)?.group).toBeUndefined();
    expect(t.rule(a.id).meta.tags.filter((tag) => tag.startsWith("group"))).toEqual([]);
    // Its group was off; now it runs.
    expect(await t.say("!a", ["moderator"])).toEqual(["A!"]);
  });

  it("go into set-up files with the commands, and a change cut short is finished at the next start", async () => {
    const first = await setup();
    const group = await first.commands.saveGroup({ name: "Raid tools", permission: "vips", cooldownSeconds: 20, enabled: false });
    const a = await first.commands.saveCommand({ name: "a", reply: "A!", group: group.id });
    const file = JSON.stringify(first.settings.exportProfile(["commands", "rules"]));

    const other = await setup();
    await other.settings.importProfile(file);
    await other.time.advance(0);
    expect(other.commands.listGroups()).toEqual([group]);
    expect(other.commands.getCommand(a.id)).toMatchObject({ group: group.id, permission: "vips", cooldownSeconds: 20 });
    expect(other.commands.groupOff(other.rule(a.id))).toBe("Its group Raid tools is off.");

    // The groups saved, the rules not yet: the next start gives the commands the group's values.
    first.commands.stop();
    const stored = first.settings.get(commandsArea);
    await first.settings.set(commandsArea, { ...stored, groups: [{ ...group, cooldownSeconds: 90 }], changing: true });
    const next = await setup(first.fs);
    expect(next.commands.getCommand(a.id)).toMatchObject({ cooldownSeconds: 90, groupWait: true });
    expect(next.settings.get(commandsArea).changing).toBeUndefined();

    // A file from before groups (version 2) reads as none.
    expect(parseCommandsSettings({ sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 }).groups).toEqual([]);
  });
});
