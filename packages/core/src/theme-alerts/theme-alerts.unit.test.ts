/**
 * Decision 92: what each theme's alerts play, and the move from before a theme owned them, over the real settings store,
 * rule store and animation library on a memory disk. The set-up that is moved is shaped like the owner's: 19 alerts on an
 * alert set of their own with 16 animations, four on Marquee's, 20 commands that play a video each, and a theme of their
 * own made from Marquee in use. It is moved whole, and again from every point where the program could have been cut off.
 */
import path from "node:path";
import { builtInThemeParts, parseAnimationDocument, slotAnimation, themeSlotOf, type ActionNode, type OwnTheme, type Rule } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createAlerts, builtInCatalogue } from "../alerts/index.js";
import { createAnimationLibrary } from "../animations/index.js";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea } from "../engine/index.js";
import { createOverlay, DEFAULT_OVERLAY_SETTINGS, overlayLayoutArea, overlayThemeArea, ownThemesArea, type AnimationLookups } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { profilesArea } from "../profiles/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem, type SettingsFileSystem } from "../settings/index.js";
import { createStarterRules, STARTER_ALERT_IDS, starterRules, starterRulesArea } from "../starter-rules/index.js";
import { BEFORE_THE_MOVE, createThemeAlerts } from "./index.js";
import { moveSetUp, type SetUp } from "./move.js";

const DATA = path.join("/data");
const SETS_FILE = path.join(DATA, "animation-sets.json");
const clock = { now: () => new Date(Date.UTC(2026, 11, 28, 20)) };
const AREAS = [rulesArea, starterRulesArea, overlayLayoutArea, overlayThemeArea, ownThemesArea, profilesArea];

/** The Core's part of it over one memory disk. `start` false leaves the move to the test. */
async function boot(fs: SettingsFileSystem, options: { backup?: () => Promise<unknown>; start?: boolean } = {}) {
  const settings = createSettings({ root: path.join(DATA, "settings"), clock, logger: silentLogger, areas: AREAS, fs });
  await settings.open();
  let n = 0;
  const newId = () => `id-${++n}`;
  const rules = createRuleStore({ settings, clock, logger: silentLogger, newId });
  const library = createAnimationLibrary({
    dir: path.join(DATA, "animations"),
    fs,
    rules,
    plays: (rule, params) => themeAlerts.stepPlays(rule, params),
    picks: () => themeAlerts.pickUses(),
    isTheme: (id) => settings.get(ownThemesArea).themes.some((t) => t.id === id),
    clock,
    logger: silentLogger,
  });
  await library.open();
  const lookups: AnimationLookups = {
    userAnimations: (id) => library.openedAt(id)?.document,
    themeAnimation: (slot, key) => themeAlerts.plays(slot, key),
  };
  const bus = createEventBus({ clock, logger: silentLogger });
  const overlay = createOverlay({ settings, bus, publishState: () => undefined, publishEvent: () => undefined, lookups, clock, logger: silentLogger, newId });
  const actions = createActionRegistry();
  actions.register(overlay.animationAction);
  const engine = createEngine({ bus, rules, actions, clock, schedule: () => () => undefined, logger: silentLogger, newId });
  await createStarterRules({ settings, rules, engine, clock, logger: silentLogger, newId }).install();
  const alerts = createAlerts({
    rules,
    engine,
    clock,
    logger: silentLogger,
    newId,
    catalogue: { ...builtInCatalogue, ...lookups },
    keepNamed: (steps) => themeAlerts.keepNamed(steps),
  });
  const backups: string[] = [];
  const themeAlerts = createThemeAlerts({
    settings,
    rules,
    alerts,
    library,
    lookups,
    fs,
    setsFile: SETS_FILE,
    backup: async (before) => {
      await options.backup?.();
      backups.push(before);
    },
    logger: silentLogger,
  });
  if (options.start !== false) {
    themeAlerts.start();
    await themeAlerts.settled();
  }
  const playing = (theme: string) => Object.fromEntries(themeAlerts.list(theme).alerts.map((a) => [a.key, a.pickGone || a.pick === null ? a.own : a.pick]));
  const picks = () => settings.get(overlayThemeArea).picks;
  const folders = () => Object.fromEntries(library.list().animations.flatMap((a) => (a.builtIn ? [] : [[a.id, a.folder]])));
  return { settings, rules, library, alerts, themeAlerts, backups, playing, picks, folders };
}

const SHOW = "own-show";
const PARTY = "own-party";
const { "hype-train": hype, "catch-up": catchUp, reward, "twitch-reward": twitchReward, cheer, gift, raid, follow } = STARTER_ALERT_IDS;
const ON_MARQUEE: readonly string[] = [hype, catchUp, reward, twitchReward];
const SET_SLOTS = [
  ...["follow", "subscription", "resub", "gift", "cheer", "raid", "donation", "reward", "hype-train"],
  ...["big-cheer", "cheer-confetti", "small-cheer", "gift-storm", "gift-tickets", "milestone", "big-win"],
];

const documentOf = (id: string, layer: Record<string, unknown> = { type: "text", id: "name", name: "Name", width: 400, height: 80, text: "{user}" }) => {
  const parsed = parseAnimationDocument({
    format: "showsteward-animation",
    version: 1,
    id,
    name: id,
    stage: { width: 1920, height: 1080 },
    durationMs: 4000,
    layers: [layer],
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};
const ownTheme = (id: string, name: string, more: Record<string, unknown> = {}): OwnTheme => ({
  id,
  name,
  madeFrom: "Marquee",
  look: "marquee",
  alertSet: "marquee",
  parts: builtInThemeParts("marquee"),
  origin: builtInThemeParts("marquee"),
  picture: null,
  font: null,
  created: 1,
  updated: 1,
  ...more,
});
/** The same actions with every slot replaced by the id this rule's alert named before. */
function naming(node: ActionNode, name: (slot: string) => string): ActionNode {
  return JSON.parse(
    JSON.stringify(node, (key, value: unknown) => {
      const slot = key === "animation" && typeof value === "string" ? themeSlotOf(value) : null;
      return slot === null ? value : name(slot);
    }),
  ) as ActionNode;
}
const withoutNames = (rules: readonly Rule[]) =>
  rules.map(({ meta: _meta, ...rule }) => JSON.stringify(rule).replace(/"animation":"(?:theme:|intermission-|marquee-)[a-z-]+"/g, '"animation":"x"'));

/** The owner's set-up on the disk as the version before kept it, and what every alert played on stream then. */
async function before(): Promise<{ fs: MemoryFileSystem; played: Record<string, string>; rules: readonly Rule[] }> {
  const fs = createMemoryFileSystem();
  const { settings, rules, alerts, library, themeAlerts } = await boot(fs, { start: false });
  await alerts.saveVariations(cheer, [
    { min: 1000, max: null },
    { min: 100, max: 999 },
    { min: 1, max: 99 },
  ]);
  await alerts.saveVariations(gift, [
    { min: 20, max: null },
    { min: 5, max: 19 },
  ]);
  const clips = Array.from({ length: 20 }, (_, i) => `clip-${i + 1}`);
  for (const clip of clips) {
    await library.save(documentOf(clip, { type: "video", id: "v", name: "Clip", width: 1920, height: 1080, asset: `${clip}.webm` }));
    await rules.add({
      name: `!${clip}`,
      kind: "command",
      triggers: [{ event: "chat.command", command: { name: clip.replace("-", ""), aliases: [] } }],
      actions: { type: "action", action: "overlay.animation", params: { animation: clip, lane: "effects" } },
    });
  }
  for (const slot of SET_SLOTS) await library.save(documentOf(`intermission-${slot}`));
  for (const slot of ["raid", "follow"]) await library.save(documentOf(`party-${slot}`));
  await library.save(documentOf("spare"));

  const steps = alerts.steps();
  const nameOf = (rule: string, slot: string): string => `${ON_MARQUEE.includes(rule) ? "marquee" : "intermission"}-${slot}`;
  const played = Object.fromEntries(steps.map((s) => [s.key, nameOf(s.alert, s.slot)]));
  const old = rules.list().map((rule) => (rule.kind === "alert" ? { ...rule, actions: naming(rule.actions, (slot) => nameOf(rule.id, slot)) } : rule));
  await settings.set(overlayLayoutArea, { ...DEFAULT_OVERLAY_SETTINGS, games: [{ id: "minecraft", name: "Minecraft", group: null, theme: "neon" }] });
  await themeAlerts.stop();
  await library.stop();
  await settings.flush();

  const file = (area: { name: string }) => path.join(DATA, "settings", `${area.name}.json`);
  const put = (area: { name: string }, schemaVersion: number, data: unknown) => fs.writeAtomic(file(area), JSON.stringify({ schemaVersion, data }));
  const party = { ...ownTheme(PARTY, "Party"), ownSet: "party" };
  await put(rulesArea, rulesArea.version, { rules: old });
  await put(overlayThemeArea, 1, { theme: SHOW, tweaks: {} });
  await put(ownThemesArea, 1, { themes: [ownTheme(SHOW, "My show"), party] });
  // Another profile: its alerts are all on Cosy, the theme it uses, but for the raid.
  const weekday = old.map((rule) =>
    rule.kind === "alert"
      ? { ...rule, actions: naming(rules.get(rule.id)!.actions, (slot) => (rule.id === raid ? "intermission-raid" : `cosy-${slot}`)) }
      : rule,
  );
  const now = Date.UTC(2026, 11, 1);
  await put(profilesArea, 1, {
    profiles: [
      { id: "main", name: "Main", createdAt: now },
      { id: "p-1", name: "Weekday", createdAt: now },
    ],
    inUse: "main",
    stored: {
      "p-1": {
        rules: { schemaVersion: rulesArea.version, data: { rules: weekday } },
        "overlay-theme": { schemaVersion: 1, data: { theme: "cosy", tweaks: {} } },
      },
    },
  });
  for (const [at, text] of fs.files) if (at.includes("animations")) fs.files.set(at, JSON.stringify({ ...(JSON.parse(text) as object), folder: undefined }));
  const members = (set: string, slots: readonly string[]) => Object.fromEntries(slots.map((slot) => [slot, `${set}-${slot}`]));
  await fs.writeAtomic(
    SETS_FILE,
    JSON.stringify({
      format: "showsteward-animation-sets",
      version: 1,
      sets: [
        { id: "intermission", name: "Intermission", members: members("intermission", SET_SLOTS) },
        { id: "party", name: "Party", members: members("party", ["raid", "follow"]) },
      ],
    }),
  );
  return { fs, played, rules: old };
}

describe("moving a set-up from before a theme owned its alerts", () => {
  it("plays on stream what played before, in the theme in use and each game's, once, with a whole backup first", async () => {
    const { fs, played, rules } = await before();
    expect([rules.filter((r) => r.kind === "alert").length, SET_SLOTS.length]).toEqual([24, 16]);
    const after = await boot(fs);
    expect(after.backups).toEqual([BEFORE_THE_MOVE]);
    expect(after.playing(SHOW)).toEqual(played);
    // Nothing moved the alerts to a theme's own while they were on a set of the streamer's, so a game's theme played them too.
    expect(after.playing("neon")).toEqual(played);
    // What is the theme's own is no pick: the four on Marquee, in the theme made from it.
    const own = Object.keys(played).filter((key) => played[key]!.startsWith("marquee-"));
    expect(own).toHaveLength(4);
    expect(Object.keys(after.picks()[SHOW]!).sort()).toEqual(
      Object.keys(played)
        .filter((key) => !own.includes(key))
        .sort(),
    );
    // The theme that brought a set has its animations for the alerts it had one for. No other theme is given any.
    expect(after.picks()[PARTY]).toEqual({ [raid]: "party-raid", [follow]: "party-follow" });
    expect(Object.keys(after.picks()).sort()).toEqual(["neon", PARTY, SHOW].sort());

    // Ids, words, amounts, sounds, times and the variations' numbers are as they were, and no alert names an animation.
    expect(withoutNames(after.rules.list())).toEqual(withoutNames(rules));
    expect(JSON.stringify(after.rules.list("alert"))).not.toMatch(/intermission-|marquee-/);
    const folders = after.folders();
    // The two no alert played go in Base.
    expect(SET_SLOTS.filter((slot) => folders[`intermission-${slot}`] !== SHOW)).toEqual(["reward", "hype-train"]);
    expect([folders["intermission-reward"], folders["intermission-hype-train"]]).toEqual(["base", "base"]);
    expect([folders["party-raid"], folders["clip-1"], folders["clip-20"], folders.spare]).toEqual([PARTY, "base", "base", "base"]);

    // The other profile is moved with it: its own theme in use, where only the raid isn't Cosy's.
    const stored = after.settings.get(profilesArea).stored["p-1"]!;
    expect(stored["overlay-theme"]).toMatchObject({ schemaVersion: 2, data: { theme: "cosy", picks: { cosy: { [raid]: "intermission-raid" } } } });
    expect(JSON.stringify(stored.rules)).toContain('"theme:raid"');
    expect(JSON.stringify(stored.rules)).not.toContain('"cosy-');

    // Once: the next start changes nothing and makes no backup.
    await after.themeAlerts.stop();
    const files = new Map(fs.files);
    expect([...files.keys()].some((f) => f.includes("animation-sets"))).toBe(false);
    const again = await boot(fs);
    expect([again.backups, again.playing(SHOW)]).toEqual([[], played]);
    expect(fs.files).toEqual(files);
  });

  it("goes on from wherever it was cut off, and comes to the same", async () => {
    const { fs, played } = await before();
    const cuts: Map<string, string>[] = [new Map(fs.files)];
    const watched = (disk: MemoryFileSystem): SettingsFileSystem => {
      const then = async (done: Promise<void>): Promise<void> => {
        await done;
        cuts.push(new Map(disk.files));
      };
      return {
        ...disk,
        writeAtomic: (at, text, mode) => then(disk.writeAtomic(at, text, mode)),
        rename: (from, to) => then(disk.rename(from, to)),
        remove: (at) => then(disk.remove(at)),
      };
    };
    const whole = await boot(watched(fs));
    const right = {
      picks: whole.picks(),
      folders: whole.folders(),
      rules: withoutNames(whole.rules.list()),
      profile: whole.settings.get(profilesArea).stored["p-1"]!["overlay-theme"],
    };
    expect(whole.playing(SHOW)).toEqual(played);
    // Two areas, the profiles, 18 animations and the sets' file, at the least.
    expect(cuts.length).toBeGreaterThan(22);
    for (const [i, files] of cuts.entries()) {
      const disk = createMemoryFileSystem();
      for (const [at, text] of files) disk.files.set(at, text);
      const now = await boot(disk);
      const what = `cut off after ${i} changes to the disk`;
      expect(now.themeAlerts.problems(), what).toEqual([]);
      expect(now.picks(), what).toEqual(right.picks);
      expect(now.folders(), what).toEqual(right.folders);
      expect(withoutNames(now.rules.list()), what).toEqual(right.rules);
      expect(now.settings.get(overlayThemeArea).moving, what).toBeUndefined();
      expect(now.settings.get(ownThemesArea).cameWith, what).toBeUndefined();
      expect(now.settings.get(profilesArea).stored["p-1"]!["overlay-theme"], what).toEqual(right.profile);
      expect(disk.files.has(SETS_FILE), what).toBe(false);
      await now.themeAlerts.stop();
    }
  });

  it("moves nothing when a backup can't be made: the alerts play as they did, and the next start tries again", async () => {
    const { fs, played } = await before();
    const files = new Map(fs.files);
    const held = await boot(fs, { backup: () => Promise.reject(new Error("The disk is full.")) });
    expect(held.themeAlerts.problems()).toEqual([
      "your alerts are not moved into your themes yet, because a backup could not be made first (The disk is full); they play as they did, and ShowSteward tries again when it next starts",
    ]);
    expect(Object.fromEntries(held.alerts.steps().map((s) => [s.key, s.named]))).toEqual(played);
    await expect(held.themeAlerts.removeAnimation("spare")).rejects.toThrow("Restart ShowSteward to try again");
    await held.themeAlerts.stop();
    for (const [at, text] of files) if (at.includes("rules") || at.includes("animation")) expect(fs.files.get(at), at).toBe(text);
    const after = await boot(fs);
    expect([after.backups.length, after.playing(SHOW)]).toEqual([1, played]);
  });

  it("waits when the rules can't be read at a start, with the sets' file kept, and moves it all at the next", async () => {
    const { fs, played } = await before();
    const files = new Map(fs.files);
    const rulesFile = path.join(DATA, "settings", `${rulesArea.name}.json`);
    const locked = {
      ...fs,
      readText: (at: string) => (at === rulesFile ? Promise.reject(Object.assign(new Error("EBUSY"), { code: "EBUSY" })) : fs.readText(at)),
    };
    const held = await boot(locked);
    expect(held.themeAlerts.problems()).toEqual([expect.stringContaining("part of your settings or animations could not be read")]);
    expect(held.backups).toEqual([]);
    await held.themeAlerts.stop();
    for (const at of [SETS_FILE, rulesFile]) expect(fs.files.get(at), at).toBe(files.get(at));
    const after = await boot(fs);
    expect([after.backups, after.playing(SHOW)]).toEqual([[BEFORE_THE_MOVE], played]);
    expect(after.picks()[PARTY]).toEqual({ [raid]: "party-raid", [follow]: "party-follow" });
  });

  it("gives a profile that isn't in use the set its own theme brought, which is gone from the disk after", async () => {
    const { fs } = await before();
    const file = path.join(DATA, "settings", `${profilesArea.name}.json`);
    const saved = JSON.parse(fs.files.get(file)!) as { data: { profiles: object[]; stored: Record<string, Record<string, unknown>> } };
    saved.data.profiles.push({ id: "p-2", name: "Charity", createdAt: 1 });
    saved.data.stored["p-2"] = {
      ...saved.data.stored["p-1"],
      [ownThemesArea.name]: { schemaVersion: 1, data: { themes: [{ ...ownTheme(PARTY, "Party"), ownSet: "party" }] } },
    };
    fs.files.set(file, JSON.stringify(saved));
    const after = await boot(fs);
    const charity = after.settings.get(profilesArea).stored["p-2"]!;
    expect(charity[overlayThemeArea.name]).toMatchObject({ data: { theme: "cosy", picks: { [PARTY]: { [raid]: "party-raid", [follow]: "party-follow" } } } });
    expect(charity[ownThemesArea.name]!.data).not.toHaveProperty("cameWith");
    expect(fs.files.has(SETS_FILE)).toBe(false);
  });

  it("gives a game's theme what using it moved the alerts to, and a theme's own set where it brought one", () => {
    const alert = (id: string, animation: string): Rule => {
      const rule = starterRules(0).find((r) => r.id === id)!;
      return { ...rule, actions: naming(rule.actions, () => animation) };
    };
    const setUp = (theme: string, followed: string, raided: string): SetUp => ({
      rules: [alert(follow, followed), alert(raid, raided)],
      theme: { theme, tweaks: {}, picks: {} },
      own: { themes: [ownTheme(PARTY, "Party")], cameWith: { [PARTY]: "party" } },
      overlay: {
        games: [
          { id: "one", name: "One", group: null, theme: "neon" },
          { id: "two", name: "Two", group: null, theme: PARTY },
        ],
        themeWithoutGame: "cosy",
      },
    });
    const sets = [{ id: "party", members: { raid: "party-raid" } }];
    // All on one built-in set: each built-in theme played its own, and the theme with a set its set, where it had one.
    expect(moveSetUp(setUp("marquee", "marquee-follow", "marquee-raid"), sets, true).theme?.picks).toEqual({ [PARTY]: { [raid]: "party-raid" } });
    // All on the streamer's own set: only the theme that brought another set moved them.
    expect(moveSetUp(setUp("marquee", "party-raid", "party-raid"), sets, true).theme?.picks).toEqual({
      marquee: { [follow]: "party-raid", [raid]: "party-raid" },
      neon: { [follow]: "party-raid", [raid]: "party-raid" },
      cosy: { [follow]: "party-raid", [raid]: "party-raid" },
      [PARTY]: { [follow]: "party-raid", [raid]: "party-raid" },
    });
  });
});

describe("what a theme's alerts play", () => {
  it("picks for one theme only, tells whoever has its list open, and a pick that is deleted plays the theme's own again", async () => {
    const { themeAlerts, library, alerts, playing, picks, settings } = await boot(createMemoryFileSystem());
    await library.save(documentOf("boom"));
    await alerts.saveVariations(cheer, [{ min: 1000, max: null }]);
    const told: string[] = [];
    themeAlerts.subscribe((theme) => told.push(theme));
    expect(themeAlerts.list("cosy").alerts.find((a) => a.key === `${cheer}/1`)).toMatchObject({
      alert: cheer,
      variation: 1,
      slot: "big-cheer",
      own: "cosy-big-cheer",
      pick: null,
      pickGone: false,
      name: slotAnimation("cosy", "big-cheer")!.name,
    });
    // Overlay layouts draws the alert itself, by one animation's id, whatever variations it has.
    expect(themeAlerts.mainIn("cosy").get(cheer)).toBe("cosy-cheer");
    expect(themeAlerts.alertsIn("cosy").get(cheer)).toContain("cosy-big-cheer");
    themeAlerts.list("neon");
    const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
    await settle();
    told.length = 0;

    const list = await themeAlerts.pick("cosy", `${cheer}/1`, "boom");
    expect(list.alerts.find((a) => a.key === `${cheer}/1`)).toMatchObject({ pick: "boom", name: "boom", durationMs: 4000 });
    await themeAlerts.pick("marquee", raid, "boom");
    await settle();
    expect(told).not.toContain("neon");
    expect(told).toContain("cosy");
    expect([playing("neon")[`${cheer}/1`], playing("marquee")[`${cheer}/1`], playing("marquee")[raid]]).toEqual([
      "neon-big-cheer",
      "marquee-big-cheer",
      "boom",
    ]);
    // Another theme in use is told too: the Alerts list shows what plays there.
    told.length = 0;
    await settings.update(overlayThemeArea, (t) => ({ ...t, theme: "clean" }));
    await settings.update(overlayThemeArea, (t) => ({ ...t, theme: "marquee" }));
    expect(told).toEqual(["clean", "marquee"]);
    // The theme's own is not kept as a pick, so a pick of it goes back to it.
    await themeAlerts.pick("neon", raid, "neon-raid");
    expect(picks().neon).toBeUndefined();
    // On stream it plays the raid; in Cosy it is picked for the cheer.
    expect(
      library
        .list()
        .animations.find((a) => a.id === "boom")
        ?.usedBy.map((u) => u.name),
    ).toEqual([expect.stringMatching(/^Raid/), expect.stringMatching(/^Cheer, 1,000 bits or more in Cosy$/)]);
    for (const [theme, key, animation, why] of [
      ["gone", raid, "boom", "That theme is not there any more."],
      ["cosy", "gone", "boom", "That alert is not there any more."],
      ["cosy", raid, "gone", "That animation is not there any more. Pick another."],
    ] as const)
      await expect(themeAlerts.pick(theme, key, animation)).rejects.toThrow(why);

    await expect(themeAlerts.moveAnimation("boom", "gone")).rejects.toThrow("That folder is not there any more");
    await expect(themeAlerts.moveAnimation("neon-raid", "cosy")).rejects.toThrow("Built-in animations stay in their folder");
    expect(await themeAlerts.moveAnimation("boom", "cosy")).toMatchObject({ folder: "cosy" });
    const removed = await themeAlerts.removeAnimation("boom");
    expect(removed.changed.map((c) => [c.name, c.theme, c.now]).sort()).toEqual([
      ["Cheer, 1,000 bits or more", "Cosy", slotAnimation("cosy", "big-cheer")!.name],
      ["Raid", "Marquee", slotAnimation("marquee", "raid")!.name],
    ]);
    expect([picks(), playing("cosy")[`${cheer}/1`]]).toEqual([{}, "cosy-big-cheer"]);
  });

  it("moves a rule that names an animation later on, from an old file or typed by hand, to a pick in the theme on stream", async () => {
    const { rules, themeAlerts, picks, settings } = await boot(createMemoryFileSystem());
    await settings.update(overlayThemeArea, (t) => ({ ...t, theme: "neon" }));
    const { actions } = rules.get(raid)!;
    await rules.update(raid, { actions: naming(actions, () => "cosy-raid") });
    await themeAlerts.settled();
    expect(picks()).toEqual({ neon: { [raid]: "cosy-raid" } });
    expect(rules.get(raid)!.actions).toEqual(actions);
  });
});
