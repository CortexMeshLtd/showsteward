/**
 * Bringing settings across when things go wrong (CORE-5, CORE-12, CORE-24), on the real rule store,
 * commands, counters and built-ins over an in-memory disk that can be told to refuse: all of it
 * comes in or none of it does, one read comes in once, and taking it out leaves what the streamer
 * has changed since.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eventCatalogue } from "@showsteward/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commandsArea, createCommands, createCommandWords } from "../commands/index.js";
import { countersArea, createCounters } from "../counters/index.js";
import { createEventBus, createRuleStore, rulesArea, type RuleStore } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { ownRolesArea, viewerRecordsArea, type KeptPerson } from "../regulars/index.js";
import { createMemoryFileSystem, createSettings, type Settings } from "../settings/index.js";
import { builtinCommandsArea, createBuiltinCommands } from "../stream-info/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createSettingsImporter, type SettingsImportDeps } from "./importer.js";
import { quotesArea, settingsImportArea, viewerPointsArea } from "./stores.js";
import { dayText } from "./undo.js";

const chat = (message: string) => ({ list: [{ type: "firebot:chat", message }] });
const SETUP = {
  components: {
    commands: [
      { trigger: "!lurk", active: true, effects: chat("off you go") },
      { trigger: "!hug", active: true, effects: chat("their hug") },
      { trigger: "!clip", active: true, effects: chat("their clip") },
      { trigger: "!deaths", active: true, effects: chat("their deaths") },
      {
        trigger: "!regular",
        active: true,
        effects: chat("hi regular"),
        restrictionData: { restrictions: [{ type: "firebot:permissions", mode: "roles", roleIds: ["regs"] }] },
      },
    ],
    timers: [{ name: "Socials", active: true, interval: 1800, effects: chat("Follow me!") }],
    counters: [
      { name: "Wins", value: 3 },
      { name: "Falls", value: 9 },
    ],
    currencies: [{ id: "c", name: "Coins", payout: 5, interval: 5 }],
    events: [],
    // Firebot's own viewer roles (decision record 63): the streamer already has an Artists role here.
    viewerRoles: [
      { id: "regs", name: "Regulars" },
      { id: "art", name: "artists" },
    ],
  },
};

/** Several of these land on one command or rule of the streamer's. */
const WORDS = {
  components: {
    commands: ["socials", "twitter", "discord", "brb", "back"].map((name) => ({ trigger: `!${name}`, active: true, effects: chat(`their ${name}`) })),
    timers: [
      { name: "Plain", active: true, interval: 1800, effects: chat("Follow me!") },
      { name: "Plain", active: true, interval: 900, effects: chat("Follow me again!") },
      { name: "Fancy", active: true, interval: 1800, effects: chat("Their fancy") },
    ],
    counters: [],
    currencies: [],
    events: [],
  },
};

/** A command and a timed message each for the same two messages of the streamer's. */
const BOTH = {
  components: {
    ...WORDS.components,
    commands: ["plain", "fancy"].map((name) => ({ trigger: `!${name}`, active: true, effects: chat(`their ${name}`) })),
    timers: WORDS.components.timers.filter((_, i) => i !== 1),
  },
};

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-importer-"));
  await writeFile(join(dir, "a.firebotsetup"), JSON.stringify(SETUP));
  await writeFile(join(dir, "b.firebotsetup"), JSON.stringify(WORDS));
  await writeFile(join(dir, "c.firebotsetup"), JSON.stringify(BOTH));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

async function setup(
  options: { channel?: string; firebot?: (route: string) => unknown; flushes?: string[]; quoteWords?: string[]; profile?: { inUse: string } } = {},
) {
  const time = createFakeTime();
  const fs = createMemoryFileSystem();
  /** How many more saves work; null is all of them. */
  const disk: { left: number | null; saves: number } = { left: null, saves: 0 };
  const settings: Settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [rulesArea, commandsArea, countersArea, quotesArea, viewerPointsArea, settingsImportArea, builtinCommandsArea, ownRolesArea, viewerRecordsArea],
    fs: {
      ...fs,
      writeAtomic: (path, text) => {
        if (path.includes("backups")) return fs.writeAtomic(path, text);
        if (disk.left !== null && disk.left-- <= 0) return Promise.reject(new Error("ENOSPC"));
        disk.saves++;
        return fs.writeAtomic(path, text);
      },
    },
    schedule: () => () => undefined,
  });
  await settings.open();
  await settings.set(ownRolesArea, { roles: [{ id: "artists", name: "Artists", colour: "teal" }] });
  let n = 0;
  const rules: RuleStore = createRuleStore({ settings, clock: time.clock, logger: silentLogger, newId: () => `r${++n}` });
  const counters = createCounters({ settings, clock: time.clock, logger: silentLogger });
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const words = createCommandWords({
    rules: () => rules.list(),
    counters: () => counters.list(),
    builtins: () => builtins.list().commands,
    // The quote book's words while it is on, as the Core gives them.
    quotes: () => options.quoteWords ?? [],
  });
  const builtins = createBuiltinCommands({
    settings,
    rules,
    words,
    bus,
    info: {} as never,
    reply: () => Promise.resolve(),
    liveSince: () => null,
    clock: time.clock,
    logger: silentLogger,
  });
  const commands = createCommands({
    settings,
    rules,
    words,
    engine: { runRule: () => ({ fired: false, reason: "" }), whenDone: () => Promise.resolve(null), subscribe: () => () => undefined } as never,
    bus,
    chat: {} as never,
    animationExists: (id) => id === "my-own",
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
  });
  await commands.start();
  const hug = await commands.saveCommand({ name: "hug", reply: "my hug" });
  await counters.create({ id: "deaths", name: "Deaths", value: 12 });
  await counters.create({ id: "wins", name: "Wins", value: 1 });
  const importer = createSettingsImporter({
    settings,
    rules,
    commands,
    counters,
    builtins,
    words,
    alerts: { list: () => ({ alerts: [] }) } as unknown as SettingsImportDeps["alerts"],
    clock: time.clock,
    logger: silentLogger,
    firebotUrl: options.firebot ? "http://firebot.test/api/v1" : null,
    fetchJson: (url) => Promise.resolve(options.firebot?.(url.replace("http://firebot.test/api/v1", ""))),
    v1ConfigFile: null,
    channel: () => options.channel ?? null,
    ...(options.profile
      ? {
          profiles: () => ({
            current: options.profile!.inUse,
            names: new Map([
              ["p1", "Main"],
              ["p2", "Charity"],
            ]),
          }),
        }
      : {}),
    flushPoints: () => {
      options.flushes?.push("points");
      return Promise.resolve();
    },
    flushViewers: () => {
      options.flushes?.push("viewers");
      return Promise.resolve();
    },
  });
  const read = (file = "a") =>
    importer.read({ source: "firebot", setupFile: join(dir, `${file}.firebotsetup`), quotes: "none", quotesFile: null, points: false });
  const state = () =>
    JSON.stringify([
      rules.list().map(({ meta: _meta, ...r }) => r),
      counters.list().map(({ last: _last, ...c }) => c),
      settings.get(viewerPointsArea),
      builtins.list().commands.map((c) => c.enabled),
      settings.get(ownRolesArea),
    ]);
  return { settings, rules, counters, commands, builtins, importer, read, state, disk, hug, fs };
}
type Preview = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["read"]>>;
const theirs = (preview: Preview) => preview.clashes.map((c) => ({ key: c.key, choice: "theirs" as const }));

describe("bringing settings across, when it doesn't go smoothly", () => {
  it("brings in all of it or none of it, whichever save fails (CORE-5)", async () => {
    let failed = 0;
    for (let good = 0; ; good++) {
      const s = await setup();
      const preview = await s.read();
      const before = s.state();
      s.disk.left = good;
      const result = await s.importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" }).catch((e: Error) => e.message);
      const ranOut = s.disk.left !== null && s.disk.left < 0;
      s.disk.left = null;
      await s.settings.flush();
      if (!ranOut) break;
      failed++;
      expect(result).toMatch(/nothing was brought across/);
      expect(s.state()).toBe(before);
      expect(s.importer.last()).toBeNull();
      expect(s.fs.files.get([...s.fs.files.keys()].find((k) => k.endsWith("rules.json"))!)).not.toContain("their hug");
      // Once there is space again, the same read comes in.
      await s.importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
      expect(s.commands.listCommands().find((c) => c.name === "hug")?.reply).toBe("their hug");
    }
    expect(failed).toBeGreaterThan(5);
  });

  it("takes an import out only while the profile it came into is in use, and says which that is (REL-13)", async () => {
    const profile = { inUse: "p1" };
    const s = await setup({ profile });
    const before = s.state();
    const preview = await s.read();
    await s.importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
    const after = s.state();
    expect(after).not.toBe(before);

    profile.inUse = "p2";
    const words = 'This came into your profile "Main". Switch to that profile first.';
    await expect(s.importer.undoPreview()).rejects.toThrow(words);
    await expect(s.importer.undo()).rejects.toThrow(words);
    expect(s.state()).toBe(after);
    expect(s.importer.last()).toMatchObject({ canUndo: true });

    profile.inUse = "p1";
    await s.importer.undo();
    expect(s.state()).toBe(before);
  });

  it("brings one read in once, however often it is asked, and again after it was taken out", async () => {
    const { read, importer, commands } = await setup();
    const preview = await read();
    const apply = () => importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
    const [a, b] = await Promise.all([apply(), apply()]);
    expect(b).toEqual(a);
    expect(await apply()).toEqual(a);
    const lurks = () => commands.listCommands().filter((c) => c.name === "lurk").length;
    expect(lurks()).toBe(1);
    await importer.undo();
    expect(lurks()).toBe(0);
    await apply();
    expect(lurks()).toBe(1);
  });

  it("keeps the imports before the last one, so the summaries name every app brought across (UX-116)", async () => {
    const { read, importer, settings, disk } = await setup();
    const first = await read("a");
    await importer.apply({ session: first.session, choices: theirs(first), alerts: [], from: "wizard" });
    expect(importer.earlier()).toEqual([]);
    const second = await read("b");
    await importer.apply({ session: second.session, choices: theirs(second), alerts: [], from: "studio" });
    const earlier = importer.earlier();
    expect(earlier).toHaveLength(1);
    expect(earlier[0]).toMatchObject({ source: "firebot", from: "wizard" });
    expect(earlier[0]?.summary).toBe(settings.get(settingsImportArea).earlier[0]?.summary);
    // A third that can't be saved puts the list back as it was.
    const third = await read("c");
    disk.left = 0;
    await expect(importer.apply({ session: third.session, choices: theirs(third), alerts: [], from: "studio" })).rejects.toThrow(/nothing was brought across/);
    disk.left = null;
    expect(importer.earlier()).toEqual(earlier);
    // Taking the last out leaves the one before it listed: it is still in.
    await importer.undo();
    expect(importer.earlier()).toEqual(earlier);
  });

  it("asks about words a counter or a built-in has, and Use Firebot's takes them over until it is taken out (CORE-12)", async () => {
    const { read, importer, builtins, counters, commands } = await setup();
    const preview = await read();
    expect(preview.clashes.filter((c) => c.kind === "command").map((c) => [c.name, c.builtIn, c.start])).toEqual([
      ["!hug", false, "keep-both"],
      ["!clip", true, "skip"],
      ["!deaths", false, "keep-both"],
    ]);
    await importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
    const clip = () => builtins.list().commands.find((c) => c.id === "clip")?.enabled;
    const deaths = () => counters.list().find((c) => c.id === "deaths");
    expect([clip(), deaths()?.chat.enabled, deaths()?.value]).toEqual([false, false, 12]);
    await importer.undo();
    expect([clip(), deaths()?.chat.enabled]).toEqual([true, true]);
    expect(commands.listCommands().map((c) => c.name)).toEqual(["commands", "hug"]);
  });

  it("brings Firebot's roles across as yours with nobody in them, uses one of the same name, and takes out only what it made (decision record 63)", async () => {
    const { read, importer, commands, settings } = await setup();
    const preview = await read();
    const row = (name: string) => preview.rows.find((r) => r.name === name);
    expect(row("Regulars")).toMatchObject({ kind: "roles", status: "changed", theirs: "Used by !regular" });
    expect(row("Regulars")?.why).toContain("with nobody in it yet: Firebot wasn't open");
    expect(row("artists")).toMatchObject({ kind: "roles", status: "same", why: "You already have a role called Artists, so it isn't made again." });
    expect(row("!regular")).toMatchObject({ status: "changed", theirs: 'Only the custom role "Regulars" can use it' });
    expect(row("!regular")?.why).toBe(
      "Regulars comes across as one of your roles, with nobody in it yet: give it to people in Viewers. Who can use it becomes Mods, or anyone with Regulars: the closest the five buttons allow, so mods and you can use it too.",
    );
    expect(preview.widened).toEqual([]);
    const done = await importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
    expect(done.lines).toContainEqual({ kind: "roles", title: "1 role", detail: "Regulars, in Viewers" });
    const roles = () => settings.get(ownRolesArea).roles;
    const regulars = roles().find((r) => r.name === "Regulars")!;
    // The next colour free: the streamer's Artists has the first.
    expect(roles().map((r) => [r.name, r.colour])).toEqual([
      ["Artists", "teal"],
      ["Regulars", "blue"],
    ]);
    const regular = commands.listCommands().find((c) => c.name === "regular")!;
    expect([regular.permission, regular.roles]).toEqual(["moderators", [regulars.id]]);
    // Picked since in a command of the streamer's own: the role stays, so nothing picks a role that has gone.
    const wave = await commands.saveCommand({ name: "wave", reply: "hi", permission: "moderators", roles: [regulars.id] });
    expect((await importer.undoPreview()).kept).toContainEqual({
      name: "the role Regulars",
      why: "!wave still uses it, so it stays. Delete it in Viewers if you don't want it.",
    });
    await commands.removeCommand(wave.id);
    await importer.undo();
    expect(roles().map((r) => r.name)).toEqual(["Artists"]);
    expect(commands.listCommands().some((c) => c.name === "regular")).toBe(false);
    // Left out on W-20: the command goes to Mods only, as before roles came.
    const without = await importer.read({
      source: "firebot",
      setupFile: join(dir, "a.firebotsetup"),
      quotes: "none",
      quotesFile: null,
      points: false,
      roles: false,
    });
    expect(without.rows.some((r) => r.kind === "roles")).toBe(false);
    expect(without.widened).toEqual(["!regular"]);
  });

  it("leaves what you changed after the import as you have it, and says so (CORE-24)", async () => {
    const { read, importer, commands, counters, rules, hug } = await setup();
    const preview = await read();
    await importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
    await commands.saveCommand({ ...commands.getCommand(hug.id)!, reply: "a better hug" });
    // Not a change to the command itself: it doesn't stop it being put back.
    await commands.saveSettings({ sharedCooldownSeconds: 5 });
    await counters.add("wins", 1, { via: "window" });
    // Before the yes, each says its own reason (S-30-v1-out), the command with what changed and when.
    const day = dayText(rules.get(hug.id)!.meta.updatedAt);
    expect((await importer.undoPreview()).kept).toEqual([
      { name: "!hug", why: `you changed what it does on ${day}, after the import changed it, so it isn't put back as you had it before.` },
      { name: "the counter Wins", why: "its count has changed since it came in, so it keeps the count it has now." },
    ]);
    const undone = await importer.undo();
    expect(undone.message).toBe(
      "What came across from Firebot has been taken out. What you have changed since is left as you have it: !hug and the counter Wins.",
    );
    expect(commands.getCommand(hug.id)?.reply).toBe("a better hug");
    expect(counters.list().map((c) => [c.name, c.value])).toEqual([
      ["Deaths", 12],
      ["Wins", 4],
    ]);
  });
});

describe("Replace mine, where several land on one thing of yours (CORE2-2)", () => {
  async function withWords() {
    const s = await setup();
    const scene = { type: "action" as const, action: "obs.switch-scene", params: { scene: "Be right back" } };
    await s.commands.saveCommand({ name: "socials", aliases: ["twitter", "discord", "links"], reply: "my socials", animation: "my-own" });
    await s.rules.add({
      name: "Take a break",
      kind: "custom",
      triggers: [{ event: "chat.command", command: { name: "brb", aliases: ["afk"] } }, { event: "twitch.ad_break.started" }],
      actions: scene,
    } as never);
    await s.rules.add({
      name: "I'm back",
      kind: "custom",
      triggers: [{ event: "chat.command", command: { name: "back", aliases: [] } }],
      actions: scene,
    } as never);
    await s.commands.saveTimedMessage({ name: "Plain", messages: ["mine"], intervalMinutes: 15, enabled: true });
    const fancy = await s.commands.saveTimedMessage({ name: "Fancy", messages: ["mine"], intervalMinutes: 15, enabled: true });
    await s.rules.update(fancy.id, { actions: { type: "sequence", steps: [s.rules.get(fancy.id)!.actions, scene], stopOnError: false } });
    const mine = (name: string) => s.rules.list().find((r) => r.name === name && r.meta.description === "")!;
    const command = (name: string) => s.commands.listCommands().find((c) => c.name === name && c.enabled);
    return { ...s, mine, command };
  }

  it("says beforehand what happens to which command or rule", async () => {
    const { read } = await withWords();
    const card = new Map((await read("b")).clashes.map((c) => [c.name, [c.mine, c.replaceNote]]));
    expect(card.get("!socials")).toEqual([
      'Plays an animation with its sound · Replies "my socials" · 10 s wait',
      "Your !socials takes Firebot's reply and settings in place of its own. It keeps its animation, other names (!twitter, !discord, !links), hotkeys and deck buttons.",
    ]);
    expect(card.get("!twitter")).toEqual([
      'Your !socials, which also answers to !twitter · Plays an animation with its sound · Replies "my socials" · 10 s wait',
      "Your !socials stays, but no longer answers to !twitter.",
    ]);
    expect(card.get("!brb")).toEqual(['Your rule "Take a break" · Made in the rule editor', 'Your rule "Take a break" stays, but no longer answers to !brb.']);
    expect(card.get("!back")?.[1]).toBe('Switches your rule "I\'m back" off, as !back is all that starts it. Nothing in it is lost.');
    expect(card.get("Plain")?.[1]).toBe('Firebot\'s messages and times replace the ones in your "Plain".');
    expect(card.get("Fancy")?.[1]).toBe('Switches your "Fancy" off and adds Firebot\'s beside it. Nothing in yours is lost.');
  });

  it("loses nothing: names move, rules stay, and taking it out puts it all back", async () => {
    const { read, importer, state, mine, command, commands, rules } = await withWords();
    const preview = await read("b");
    const before = state();
    const done = await importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
    expect(command("socials")).toMatchObject({ reply: "their socials", aliases: ["links"], animation: "my-own" });
    expect([command("twitter")?.reply, command("discord")?.reply]).toEqual(["their twitter", "their discord"]);
    expect(mine("Take a break")).toMatchObject({
      enabled: true,
      triggers: [{ command: { name: "afk", aliases: [] } }, { event: "twitch.ad_break.started" }],
      actions: { action: "obs.switch-scene" },
    });
    expect(mine("I'm back").enabled).toBe(false);
    expect([command("brb")?.reply, command("back")?.reply]).toEqual(["their brb", "their back"]);
    expect(mine("Fancy")).toMatchObject({ enabled: false, actions: { type: "sequence" } });
    const timed = commands.listTimedMessages().filter((t) => t.enabled);
    expect(timed.map((t) => [t.name, t.messages])).toEqual([
      ["Plain", ["Follow me!"]],
      ["Fancy", ["Their fancy"]],
    ]);
    expect(done.leftBehind).toContainEqual({ name: "Plain", mono: false, why: "Another one from Firebot of the same name took the place of yours." });
    expect(done.lines.at(-1)).toEqual({
      kind: "note",
      title: "What changed in yours",
      detail:
        'Your !socials has Firebot\'s reply and settings · your rule "Take a break" no longer answers to !brb · your rule "I\'m back" is switched off · ' +
        'your "Plain" has Firebot\'s messages and times · your "Fancy" is switched off',
    });

    expect((await importer.undo()).message).toBe("What came across from Firebot has been taken out, and anything it changed is back as it was.");
    expect(state()).toBe(before);
    expect(rules.list().map((r) => r.name)).toContain("Take a break");
  });

  it("brings across a command and a timed message that land on the same message of yours (FIXC3-3)", async () => {
    const { read, importer, state, rules, mine, command, commands } = await withWords();
    for (const name of ["Plain", "Fancy"]) {
      const { id, triggers } = mine(name);
      await rules.update(id, { triggers: [...triggers, { event: "chat.command", command: { name: name.toLowerCase(), aliases: [] } }] });
    }
    const preview = await read("c");
    const before = state();
    await importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
    expect([command("plain")?.reply, command("fancy")?.reply]).toEqual(["their plain", "their fancy"]);
    for (const name of ["Plain", "Fancy"]) {
      expect(mine(name).enabled).toBe(false);
      expect(mine(name).triggers.map((t) => t.event)).not.toContain("chat.command");
    }
    expect(
      commands
        .listTimedMessages()
        .filter((t) => t.enabled)
        .map((t) => t.messages),
    ).toEqual([["Follow me!"], ["Their fancy"]]);

    await importer.undo();
    expect(state()).toBe(before);
  });

  it("takes only the one name when that is all there is of it in Firebot", async () => {
    const { read, importer, command } = await withWords();
    const preview = await read("b");
    const choices = preview.clashes.map((c) => ({ key: c.key, choice: c.name === "!twitter" ? ("theirs" as const) : ("skip" as const) }));
    await importer.apply({ session: preview.session, choices, alerts: [], from: "wizard" });
    expect(command("socials")).toMatchObject({ reply: "my socials", aliases: ["discord", "links"], animation: "my-own" });
    expect(command("twitter")?.reply).toBe("their twitter");
  });
});

/** Somebody kept in Viewers, as regulars.ts keeps them. */
const kept = (id: string, extra: Partial<KeptPerson> = {}): KeptPerson => ({
  id,
  login: `p${id}`,
  name: `P${id}`,
  note: "",
  firstSeen: 1,
  before: false,
  lastHere: 1,
  previous: null,
  streams: 3,
  chatStreams: 3,
  lastStream: null,
  banned: false,
  watchMinutes: 0,
  messages: 9,
  firstChat: 1,
  streamMinutes: 0,
  streamMessages: 0,
  roles: [],
  ...extra,
});

/** Runs `fn` once, the first time the import's record is saved: between working it out and writing it. */
function meanwhile(settings: Settings, fn: () => void): void {
  let done = false;
  settings.subscribe(settingsImportArea, () => {
    if (done) return;
    done = true;
    fn();
  });
}

describe("who is in each role in Firebot (VIEW5-1)", () => {
  it("gives each role to the people in it in Firebot, by Twitch id, and takes it off them again (VIEW5-1: roles came across empty)", async () => {
    const flushes: string[] = [];
    const firebot = (route: string) =>
      route === "/customRoles"
        ? [
            {
              id: "regs",
              name: "Regulars",
              viewers: [{ id: "111", username: "Owl", displayName: "Owl" }, { id: "222", username: "bea", displayName: "Bea" }, "old_name_only"],
            },
          ]
        : [];
    const { settings, importer, read } = await setup({ channel: "1001", firebot, flushes });
    await settings.set(viewerRecordsArea, { channels: [{ channel: "1001", startedAt: 0, people: [kept("222", { note: "Always here" })] }] });
    const preview = await read();
    const why = preview.rows.find((r) => r.name === "Regulars")?.why ?? "";
    expect(why).toContain("with the 2 people in it in Firebot");
    expect(why).toContain("1 person in it is kept by Firebot with a name only");
    expect(preview.rows.find((r) => r.name === "!regular")?.why).toContain("Regulars comes across as one of your roles, with who is in it in Firebot.");
    await importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
    const regulars = settings.get(ownRolesArea).roles.find((r) => r.name === "Regulars")!;
    const people = () => settings.get(viewerRecordsArea).channels.find((c) => c.channel === "1001")!.people;
    expect(people().map((p) => [p.id, p.roles, p.note])).toEqual([
      ["222", [regulars.id], "Always here"],
      ["111", [regulars.id], ""],
    ]);
    expect(people()[1]).toMatchObject({ login: "owl", name: "Owl", firstSeen: null, lastHere: null, streams: 0 });
    // Viewers' memory saved before it was read and written.
    expect(flushes).toContain("viewers");
    // Given by the import, not by the streamer: the role still goes when it is taken out.
    expect((await importer.undoPreview()).kept.some((k) => k.name === "the role Regulars")).toBe(false);
    await importer.undo();
    expect(people().map((p) => [p.id, p.roles])).toEqual([["222", []]]);
    expect(settings.get(ownRolesArea).roles.map((r) => r.name)).toEqual(["Artists"]);
  });

  it("says who is in it can't come when Firebot isn't open, and gives nobody the role", async () => {
    const { settings, importer, read } = await setup({ channel: "1001" });
    const preview = await read();
    expect(preview.rows.find((r) => r.name === "Regulars")?.why).toContain("Firebot wasn't open, so who is in it there can't come across");
    await importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
    expect(settings.get(viewerRecordsArea).channels).toEqual([]);
  });
});

describe("what changes while it comes across", () => {
  it("brings nothing across when a role of the same name is made meanwhile (VIEW5-6: it was dropped while the summary said it came)", async () => {
    const { settings, importer, read } = await setup();
    const preview = await read();
    meanwhile(
      settings,
      () => void settings.set(ownRolesArea, { roles: [...settings.get(ownRolesArea).roles, { id: "made-now", name: "regulars", colour: "red" }] }),
    );
    await expect(importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" })).rejects.toThrow(
      "A role called Regulars was made in Viewers while this was coming across",
    );
    expect(settings.get(ownRolesArea).roles.map((r) => r.id)).toEqual(["artists", "made-now"]);
  });

  it("keeps a quote added in chat meanwhile, numbered after (QUOTE5-2: the import wrote back a book read before)", async () => {
    const { settings, importer } = await setup({ channel: "1001" });
    const mine = { id: 1, text: "Mine.", by: "a", addedBy: "b", game: "", at: 5 };
    await settings.set(quotesArea, { quotes: [mine], channel: "1001", fromBefore: "1001", elsewhere: [] });
    const csv = join(dir, "quotes-meanwhile.csv");
    await writeFile(csv, "id,text,originator,creator,category,created\n4,Theirs,mossy,mod1,Minecraft,\n");
    const preview = await importer.read({ source: "firebot", setupFile: join(dir, "a.firebotsetup"), quotes: "csv", quotesFile: csv, points: false });
    const fromChat = { id: 2, text: "Said in chat just now.", by: "c", addedBy: "d", game: "", at: 9 };
    meanwhile(settings, () => void settings.set(quotesArea, { ...settings.get(quotesArea), quotes: [...settings.get(quotesArea).quotes, fromChat] }));
    await importer.apply({ session: preview.session, choices: [], alerts: [], from: "wizard" });
    expect(settings.get(quotesArea).quotes.map((q) => [q.id, q.text])).toEqual([
      [1, "Mine."],
      [2, "Theirs"],
      [3, "Said in chat just now."],
    ]);
  });

  it("saves the balances held in memory before reading them (PTS5-14)", async () => {
    const flushes: string[] = [];
    const { importer, read } = await setup({ flushes });
    const preview = await read();
    expect(flushes).toEqual(["points"]);
    await importer.apply({ session: preview.session, choices: theirs(preview), alerts: [], from: "wizard" });
    expect(flushes).toEqual(["points", "points"]);
  });
});

describe("each channel's quote book (lesson 41)", () => {
  it("brings quotes into the signed-in channel's book, and leaves another channel's as it was", async () => {
    const { settings, importer } = await setup({ channel: "2002" });
    const theirs = { id: 1, text: "First channel's.", by: "a", addedBy: "b", game: "", at: null };
    await settings.set(quotesArea, { quotes: [theirs], channel: "1001", fromBefore: "1001", elsewhere: [] });
    const csv = join(dir, "quotes-2002.csv");
    await writeFile(csv, "id,text,originator,creator,category,created\n4,Second channel's,mossy,mod1,Minecraft,\n");
    const preview = await importer.read({ source: "firebot", setupFile: join(dir, "a.firebotsetup"), quotes: "csv", quotesFile: csv, points: false });
    await importer.apply({ session: preview.session, choices: [], alerts: [], from: "wizard" });
    expect(settings.get(quotesArea)).toMatchObject({
      channel: "2002",
      fromBefore: "1001",
      quotes: [{ id: 4, text: "Second channel's" }],
      elsewhere: [{ channel: "1001", held: [theirs] }],
    });
    expect(settings.get(settingsImportArea).last?.channel).toBe("2002");
  });
});

describe("the quote book's words", () => {
  it("leaves out a Firebot !quote, and a !quotes other name, while the quote book has them, and says why", async () => {
    await writeFile(
      join(dir, "quote.firebotsetup"),
      JSON.stringify({
        components: {
          ...WORDS.components,
          timers: [],
          commands: [
            { trigger: "!quote", active: true, effects: chat("their quote") },
            { trigger: "!saying", aliases: ["!quotes"], active: true, effects: chat("their saying") },
          ],
        },
      }),
    );
    const { commands, importer, read } = await setup({ quoteWords: ["quote", "quotes"] });
    const preview = await read("quote");
    const row = (name: string) => preview.rows.find((r) => r.name === name);
    expect(row("!quote")).toMatchObject({ status: "cant", why: "!quote is already used by the quote book, so it is left out." });
    expect(row("!saying")?.status).toBe("changed");
    expect(row("!saying")?.why).toContain("!quotes is already used by the quote book, so that name is left out.");
    expect(preview.clashes.map((c) => c.name)).not.toContain("!quote");
    await importer.apply({ session: preview.session, choices: [], alerts: [], from: "wizard" });
    const answering = (word: string) => commands.listCommands().filter((c) => c.name === word || c.aliases.includes(word));
    expect(answering("quote")).toEqual([]);
    expect(answering("quotes")).toEqual([]);
    expect(answering("saying").map((c) => [c.name, c.aliases])).toEqual([["saying", []]]);
  });
});
