/**
 * S-02 Profiles over the real settings store (on a memory disk): New profile, switching with the question, the undo
 * record written before the first change, a switch that stops half-way, recovery at start, Delete, and the files and
 * animations a profile not in use keeps from being deleted (the latter with the real animation library and sets).
 */
import { FIRST_PROFILE, type ProfileStop } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createAnimationSets } from "../animation-sets/index.js";
import { createAnimationLibrary } from "../animations/index.js";
import { ANIMATION_ACTION_NAME, DEFAULT_OVERLAY_SETTINGS, overlayLayoutArea, type SavedOverlay } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, defineArea, type Settings } from "../settings/index.js";
import { profilesArea } from "./area.js";
import { createProfiles, type ProfilesRunning } from "./profiles.js";

type Loose = Record<string, unknown>;
const area = (name: string) => defineArea<Loose>({ name, version: 1, defaults: {}, parse: (d) => d as Loose });
/** Two parts of a set-up (per-profile) and one shared part, by their real names. */
const counters = area("counters");
const hotkeys = area("hotkeys");
const updates = area("updates");
/** Where a profile's alerts, commands and rules, and its own themes, are kept, by their real names (read loosely here). */
const rules = area("rules");
const ownThemes = area("overlay-own-themes");
const play = (animation: string) => ({ type: "action", action: ANIMATION_ACTION_NAME, params: { animation } });
const SOUND = `${"cd".repeat(16)}.ogg`;

async function open(files = createMemoryFileSystem()) {
  /** What happens, or goes wrong, as a file is saved. */
  const disk: { saving: (file: string) => void } = { saving: () => undefined };
  const fs = {
    ...files,
    writeAtomic: async (file: string, text: string) => {
      disk.saving(file);
      await files.writeAtomic(file, text);
    },
  };
  const clock = { ms: Date.UTC(2026, 11, 23, 20), now: () => new Date(clock.ms) };
  const settings: Settings = createSettings({
    root: "/data/settings",
    clock,
    logger: silentLogger,
    areas: [counters, hotkeys, updates, rules, ownThemes, overlayLayoutArea, profilesArea],
    fs,
  });
  await settings.open();
  const now: {
    live: boolean;
    rehearsing: boolean;
    show: string | null;
    giveaway: { name: string; cancel: string } | null;
    heist: boolean;
    backup: boolean;
    importing: boolean;
  } = {
    live: false,
    rehearsing: false,
    show: null,
    giveaway: null,
    heist: false,
    backup: false,
    importing: false,
  };
  const stopped: string[] = [];
  const fail = { giveaway: false };
  const running: ProfilesRunning = {
    live: () => now.live,
    rehearsing: () => now.rehearsing,
    show: () => now.show,
    giveaway: () => now.giveaway,
    heist: () => now.heist,
    backup: () => now.backup,
    importing: () => now.importing,
  };
  /** What happens while something is being stopped, and what a part keeps back to save later. */
  const meanwhile: { stopping: () => void; flush: () => Promise<void> } = { stopping: () => undefined, flush: () => Promise.resolve() };
  let n = 0;
  const profiles = createProfiles({
    settings,
    clock,
    logger: silentLogger,
    running,
    newId: () => `p-${++n}`,
    flush: () => meanwhile.flush(),
    stops: {
      show: () => {
        now.show = null;
        stopped.push("show");
      },
      giveaway: () => {
        if (fail.giveaway) return Promise.reject(new Error("The giveaway was not cancelled."));
        now.giveaway = null;
        stopped.push("giveaway");
        meanwhile.stopping();
        return Promise.resolve();
      },
      heist: () => {
        now.heist = false;
        stopped.push("heist");
        return Promise.resolve();
      },
      backup: () => {
        now.backup = false;
        stopped.push("backup");
        return Promise.resolve();
      },
    },
  });
  await profiles.start();
  return { settings, profiles, now, stopped, fail, fs, disk, meanwhile };
}

describe("profiles (S-02)", () => {
  it("starts with one profile in use, and New profile copies the set-up and switches to the copy", async () => {
    const { settings, profiles } = await open();
    expect(profiles.state()).toMatchObject({ inUse: FIRST_PROFILE.id, profiles: [{ id: "main", name: "Main", inUse: true }] });
    await settings.set(counters, { deaths: 3 });

    const made = await profiles.create("Charity weekend");
    expect(made).toMatchObject({ outcome: "done", message: "New profile made from your current set-up: Charity weekend" });
    expect(made.state.inUse).toBe("p-1");
    // Nothing on stream changed; the one it came from keeps its set-up beside it.
    expect(settings.get(counters)).toEqual({ deaths: 3 });
    expect(settings.get(profilesArea).stored.main?.counters?.data).toEqual({ deaths: 3 });

    expect(await profiles.create("charity WEEKEND")).toMatchObject({ outcome: "refused", reason: expect.stringMatching(/already/) as unknown });
    expect(await profiles.create("   ")).toMatchObject({ outcome: "refused" });
    expect(profiles.freeName("Charity weekend")).toBe("Charity weekend 2");
  });

  it("switching asks while live or while something runs, names it, and stops only what the yes allowed", async () => {
    const { settings, profiles, now, stopped } = await open();
    await settings.set(counters, { deaths: 3 });
    await settings.set(updates, { channel: "beta" });
    await profiles.create("Charity weekend");
    await settings.set(counters, { deaths: 0, raised: 500 });

    now.live = true;
    now.giveaway = { name: "Pin badge", cancel: "40 Coins go back to 2 people." };
    const asked = await profiles.use("main", []);
    expect(asked).toMatchObject({ outcome: "ask", title: "Switch to Main now?", confirmLabel: "Switch now", stops: ["live", "giveaway"] });
    if (asked.outcome !== "ask") throw new Error("expected a question");
    expect(asked.body).toContain("You're live");
    expect(asked.body).toContain("The giveaway Pin badge is cancelled. 40 Coins go back to 2 people.");
    expect(asked.body).toContain("A backup of your set-up now is taken first.");
    expect(stopped).toEqual([]);
    expect(settings.get(counters)).toEqual({ deaths: 0, raised: 500 });

    // A yes to less than what runs asks again.
    expect((await profiles.use("main", ["live"])).outcome).toBe("ask");
    const allow: ProfileStop[] = ["live", "giveaway"];
    expect(await profiles.use("main", allow)).toMatchObject({ outcome: "done", message: "Now using Main", state: { inUse: "main" } });
    expect(stopped).toEqual(["giveaway"]);
    // The set-up is Main's again; the shared settings are as they were; the one left keeps its own.
    expect(settings.get(counters)).toEqual({ deaths: 3 });
    expect(settings.get(updates)).toEqual({ channel: "beta" });
    const kept = settings.get(profilesArea);
    expect(kept.stored["p-1"]?.counters?.data).toEqual({ deaths: 0, raised: 500 });
    expect(kept.stored.main).toBeUndefined();
    expect(kept.switching).toBeNull();
    // A backup of the set-up was taken first.
    expect((await settings.listBackups()).some((b) => b.area === "counters" && b.reason === "pre-switch")).toBe(true);
  });

  it("refuses during a rehearsal, and a switch that fails before its undo record changes nothing", async () => {
    const { settings, profiles, now, fail } = await open();
    await settings.set(counters, { deaths: 3 });
    await profiles.create("Charity weekend");
    await settings.set(counters, { deaths: 9 });

    now.rehearsing = true;
    expect(await profiles.use("main", [])).toMatchObject({ outcome: "refused", reason: expect.stringMatching(/rehearsal/) as unknown });
    now.rehearsing = false;

    now.giveaway = { name: "Pin badge", cancel: "" };
    fail.giveaway = true;
    expect(await profiles.use("main", ["giveaway"])).toMatchObject({ outcome: "refused", reason: expect.stringMatching(/nothing changed/) as unknown });
    expect(settings.get(counters)).toEqual({ deaths: 9 });
    expect(settings.get(profilesArea)).toMatchObject({ inUse: "p-1", switching: null });
    expect(profiles.state().switching).toBe(false);
  });

  it("what changes while a switch backs up, stops things and writes its record stays with the profile being left", async () => {
    const { settings, profiles, now, stopped, disk, meanwhile, fs } = await open();
    await settings.set(counters, { deaths: 3 });
    await settings.set(hotkeys, { mine: true });
    await profiles.create("Charity weekend");

    now.giveaway = { name: "Pin badge", cancel: "" };
    // Saved while hotkeys, the area after it, is backed up: after its own backup, before the switch.
    disk.saving = (file) => {
      if (/hotkeys\..*pre-switch/.test(file) && stopped.length === 0) void settings.set(counters, { deaths: 4 });
      if (/profiles\.json$/.test(file) && settings.get(profilesArea).switching) void settings.set(rules, { rules: [], late: true });
    };
    meanwhile.stopping = () => void settings.set(hotkeys, { mine: true, saved: "while stopping" });
    meanwhile.flush = () => settings.set(ownThemes, { keptBack: 7 });
    expect(await profiles.use("main", ["giveaway"])).toMatchObject({ outcome: "done" });
    expect(settings.get(counters)).toEqual({ deaths: 3 });
    const left = settings.get(profilesArea).stored["p-1"];
    expect(left?.counters?.data).toEqual({ deaths: 4 });
    expect(left?.hotkeys?.data).toEqual({ mine: true, saved: "while stopping" });
    expect(left?.["overlay-own-themes"]?.data).toEqual({ keptBack: 7 });
    expect(left?.rules?.data).toEqual({ rules: [], late: true });
    // And the backups hold it too.
    const backups = [...fs.files].filter(([file]) => /counters\..*pre-switch/.test(file)).map(([, text]) => (JSON.parse(text) as { data: unknown }).data);
    expect(backups).toContainEqual({ deaths: 4 });
  });

  it("asks again about what started while the set-up was backed up or things were stopped, and refuses for a rehearsal", async () => {
    const { settings, profiles, now, stopped, disk, meanwhile } = await open();
    await settings.set(counters, { deaths: 3 });
    await profiles.create("Charity weekend");
    await settings.set(counters, { deaths: 9 });
    const during = (change: () => void) => (disk.saving = (file) => void (file.includes("pre-switch") && change()));

    during(() => (now.heist = true));
    expect(await profiles.use("main", [])).toMatchObject({ outcome: "ask", stops: ["heist"], state: { switching: false, inUse: "p-1" } });
    expect(stopped).toEqual([]);

    during(() => (now.rehearsing = true));
    expect(await profiles.use("main", ["heist"])).toMatchObject({ outcome: "refused", reason: expect.stringMatching(/rehearsal/) as unknown });
    now.rehearsing = false;

    // Started while the giveaway was being stopped, and while the record was being written.
    now.heist = false;
    now.giveaway = { name: "Pin badge", cancel: "" };
    disk.saving = () => undefined;
    meanwhile.stopping = () => (now.show = "Friday");
    expect(await profiles.use("main", ["giveaway"])).toMatchObject({ outcome: "ask", stops: ["show"] });
    now.show = null;
    disk.saving = (file) => void (/profiles\.json$/.test(file) && (now.live = true));
    expect(await profiles.use("main", [])).toMatchObject({ outcome: "ask", stops: ["live"] });

    expect(settings.get(counters)).toEqual({ deaths: 9 });
    expect(settings.get(profilesArea)).toMatchObject({ inUse: "p-1", switching: null });
  });

  it("refuses to switch, or to copy the set-up, while a pack is being added, also one that starts meanwhile", async () => {
    const { settings, profiles, now, disk } = await open();
    await settings.set(counters, { deaths: 3 });
    await profiles.create("Charity weekend");
    const refusal = { outcome: "refused", reason: expect.stringMatching(/still being added to your set-up/) as unknown };
    now.importing = true;
    expect(await profiles.use("main", [])).toMatchObject(refusal);
    expect(await profiles.create("Another")).toMatchObject(refusal);
    now.importing = false;
    disk.saving = (file) => void (file.includes("pre-switch") && (now.importing = true));
    expect(await profiles.use("main", [])).toMatchObject(refusal);
    expect(profiles.state()).toMatchObject({ inUse: "p-1", switching: false });
    now.importing = false;
    disk.saving = () => undefined;
    expect(await profiles.use("main", [])).toMatchObject({ outcome: "done" });
  });

  it("a change that can't be saved is taken back, so the refusal is true", async () => {
    const { settings, profiles, disk } = await open();
    await settings.set(counters, { deaths: 3 });
    disk.saving = (file) => {
      if (/profiles\.json$/.test(file)) throw new Error("disk full");
    };
    expect(await profiles.create("Charity weekend")).toMatchObject({ outcome: "refused", state: { inUse: "main" } });
    await expect(profiles.add("Friday night", {})).rejects.toThrow();
    expect(profiles.state().profiles.map((p) => p.name)).toEqual(["Main"]);
  });

  it("no two profiles' layouts share an address number: copied, from a file, kept from before, or made since", async () => {
    const files = createMemoryFileSystem();
    const { settings, profiles } = await open(files);
    const layout = (id: string, number: number) => ({ id, name: id, widgets: [], number });
    const overlay = (...layouts: ReturnType<typeof layout>[]): SavedOverlay => ({
      ...DEFAULT_OVERLAY_SETTINGS,
      layouts,
      defaultLayout: layouts[0]!.id,
      nextNumber: 3,
    });
    const numbers = (s: Settings) =>
      [s.get(overlayLayoutArea), ...Object.values(s.get(profilesArea).stored).map((p) => p["overlay-layout"]!.data as SavedOverlay)].map((o) =>
        o.layouts.map((l) => l.number!),
      );
    const apart = (s: Settings) => {
      const all = numbers(s).flat();
      expect(new Set(all).size, JSON.stringify(numbers(s))).toBe(all.length);
      // The next layout made gets a number none has.
      expect(s.get(overlayLayoutArea).nextNumber).toBeGreaterThan(Math.max(...all));
    };
    await settings.set(overlayLayoutArea, overlay(layout("main", 1), layout("breaks", 2)));
    await profiles.create("Charity weekend");
    // The set-up in use keeps the addresses OBS shows; the copy it came from gets others.
    expect(numbers(settings)[0]).toEqual([1, 2]);
    apart(settings);
    await profiles.add("Friday night", { "overlay-layout": { schemaVersion: 4, data: overlay(layout("friday", 9999)) } });
    apart(settings);
    await profiles.use("main", []);
    expect(settings.get(overlayLayoutArea).layouts.map((l) => l.id)).toEqual(["main", "breaks"]);
    apart(settings);

    // Kept by a ShowSteward from before numbers were kept apart.
    await settings.update(profilesArea, (p) => ({
      ...p,
      stored: Object.fromEntries(
        Object.entries(p.stored).map(([id, s]) => [id, { ...s, "overlay-layout": { schemaVersion: 4, data: settings.get(overlayLayoutArea) } }]),
      ),
    }));
    await settings.flush();
    profiles.stop();
    const again = await open(files);
    apart(again.settings);
    again.profiles.stop();
  });

  it("puts back the profile a switch came from when ShowSteward closed part-way", async () => {
    const fs = createMemoryFileSystem();
    const first = await open(fs);
    await first.settings.set(counters, { deaths: 3 });
    await first.profiles.create("Charity weekend");
    // As if ShowSteward closed after the undo record and part of the new set-up were saved.
    await first.settings.update(profilesArea, (p) => ({
      ...p,
      stored: { ...p.stored, "p-1": { counters: { schemaVersion: 1, data: { raised: 500 } } } },
      switching: { from: "p-1", to: "main", at: 1 },
    }));
    await first.settings.set(counters, { deaths: 3, half: true });
    await first.settings.flush();
    first.profiles.stop();

    const again = await open(fs);
    expect(again.settings.get(counters)).toEqual({ raised: 500 });
    expect(again.profiles.state()).toMatchObject({
      inUse: "p-1",
      notice: "ShowSteward closed while switching to Main, so Charity weekend is in use, as it was before.",
    });
    expect(again.settings.get(profilesArea).switching).toBeNull();
  });

  it("Delete refuses the profile in use, and a profile not in use keeps its files from being deleted", async () => {
    const { settings, profiles } = await open();
    await settings.set(hotkeys, { chime: { asset: SOUND } });
    await profiles.create("Charity weekend");
    await settings.set(hotkeys, {});

    expect(profiles.assetUses()).toEqual([{ asset: SOUND, where: "profile", id: "main", name: "Main" }]);
    expect(await profiles.remove("p-1")).toMatchObject({ outcome: "refused", reason: expect.stringMatching(/in use/) as unknown });
    expect(await profiles.rename("main", "Weekday")).toMatchObject({ outcome: "done", message: "Renamed to Weekday" });
    expect(await profiles.remove("main")).toMatchObject({ outcome: "done", message: "Deleted Weekday" });
    expect(profiles.assetUses()).toEqual([]);
    expect(settings.get(profilesArea).stored).toEqual({});
  });

  it("an animation of yours a profile not in use plays counts as used in Animation Studio, and Delete refuses it", async () => {
    const { settings, profiles } = await open();
    // Main plays "party-mine" from a command's step and a variation of an alert, and its theme uses your set "my-set".
    await settings.set(rules, {
      rules: [
        { id: "r1", name: "party", kind: "command", actions: { type: "sequence", steps: [play("party-mine")], stopOnError: false } },
        {
          id: "r2",
          name: "Follow alert",
          kind: "alert",
          actions: { type: "first", cases: [{ when: [], action: play("loud-mine") }], otherwise: play("marquee-follow") },
        },
      ],
    });
    await settings.set(ownThemes, { themes: [{ id: "t1", name: "Mine", ownSet: "my-set" }] });
    await profiles.create("Charity weekend");
    // The profile in use plays none of them: only Main, now not in use, keeps them.
    await settings.set(rules, { rules: [] });
    await settings.set(ownThemes, { themes: [] });
    const members = (set: string): string[] => (set === "my-set" ? ["set-follow-mine"] : []);
    const byAnimation = (a: { animation: string }, b: { animation: string }) => a.animation.localeCompare(b.animation);
    expect(profiles.animationUses(members).sort(byAnimation)).toEqual([
      { animation: "loud-mine", id: "main", name: "Main" },
      { animation: "marquee-follow", id: "main", name: "Main" },
      { animation: "party-mine", id: "main", name: "Main" },
      { animation: "set-follow-mine", id: "main", name: "Main" },
    ]);

    // The real library and sets, with nothing in use playing anything: before the fix, usedBy was [] and Delete went ahead.
    const fs = createMemoryFileSystem();
    const clock = { now: () => new Date(Date.UTC(2026, 11, 23, 20)) };
    const library = createAnimationLibrary({ dir: "/data/animations", fs, rules: { list: () => [] }, clock, logger: silentLogger });
    await library.open();
    library.addProfileUses(() => profiles.animationUses(members));
    const doc = (id: string, name: string) => ({
      format: "showsteward-animation",
      version: 1,
      id,
      name,
      stage: { width: 1920, height: 1080 },
      durationMs: 4000,
      layers: [{ type: "text", id: "name", name: "Name", width: 400, height: 80, text: "{user}" }],
    });
    await library.save(doc("party-mine", "Party"));
    await library.save(doc("spare-mine", "Spare"));
    const sets = createAnimationSets({
      file: "/data/animation-sets.json",
      fs,
      library,
      alerts: { forgetAnimation: () => Promise.resolve([]) },
      rules: { list: () => [], update: () => Promise.reject(new Error("nothing in use plays it")) },
      clock,
      logger: silentLogger,
    });
    await sets.open();

    expect(library.list().animations.find((a) => a.id === "party-mine")?.usedBy).toEqual([{ kind: "profile", name: "Main" }]);
    expect(library.list().animations.find((a) => a.id === "spare-mine")?.usedBy).toEqual([]);
    await expect(sets.removeAnimation("party-mine")).rejects.toThrow(
      "This animation is used in 1 profile not in use (Main), so it can't be deleted. Switch to it in General and change what plays it first, so nothing breaks on stream.",
    );
    expect(library.has("party-mine")).toBe(true);
    // One nothing plays still goes.
    expect(await sets.removeAnimation("spare-mine")).toMatchObject({ id: "spare-mine", changed: [] });
    expect(library.has("spare-mine")).toBe(false);

    // Once Main is deleted nothing keeps it, and Delete works.
    await profiles.remove("main");
    expect(library.profilesUsing("party-mine")).toEqual([]);
    await sets.removeAnimation("party-mine");
    expect(library.has("party-mine")).toBe(false);
  });

  it("a set-up from a file comes in as a new profile, with what it lacks copied from the one in use", async () => {
    const { settings, profiles } = await open();
    await settings.set(counters, { deaths: 3 });
    await settings.set(hotkeys, { mine: true });
    const added = await profiles.add("Friday night", {
      counters: { schemaVersion: 1, data: { friday: 1 } },
      updates: { schemaVersion: 1, data: { no: true } },
    });
    expect(added).toEqual({ id: "p-1", name: "Friday night" });
    const stored = settings.get(profilesArea).stored["p-1"];
    expect(stored?.counters?.data).toEqual({ friday: 1 });
    expect(stored?.hotkeys?.data).toEqual({ mine: true });
    // A shared part never goes in a profile.
    expect(stored?.updates).toBeUndefined();
    // The one in use is left as it is.
    expect(profiles.state().inUse).toBe("main");
    expect(settings.get(counters)).toEqual({ deaths: 3 });
  });
});
