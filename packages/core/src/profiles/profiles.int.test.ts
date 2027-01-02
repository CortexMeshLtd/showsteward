/**
 * S-02 Profiles over the real settings store (on a memory disk): New profile, switching with the question, the undo
 * record written before the first change, a switch that stops half-way, recovery at start, Delete, and the files and
 * animations a profile not in use keeps from being deleted (the latter with the real animation library).
 */
import { describe, expect, it } from "vitest";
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
/** Where a profile's alerts, commands and rules, and what its themes play, are kept, by their real names (read loosely here). */
const rules = area("rules");
const themes = area("overlay-theme");
const play = (animation: string) => ({ type: "action", action: ANIMATION_ACTION_NAME, params: { animation } });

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
    areas: [counters, hotkeys, updates, rules, themes, overlayLayoutArea, profilesArea],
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
    meanwhile.flush = () => settings.set(themes, { keptBack: 7 });
    expect(await profiles.use("main", ["giveaway"])).toMatchObject({ outcome: "done" });
    expect(settings.get(counters)).toEqual({ deaths: 3 });
    const left = settings.get(profilesArea).stored["p-1"];
    expect(left?.counters?.data).toEqual({ deaths: 4 });
    expect(left?.hotkeys?.data).toEqual({ mine: true, saved: "while stopping" });
    expect(left?.["overlay-theme"]?.data).toEqual({ keptBack: 7 });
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

  it("a set-up from a file has what it lacks from the one in use, and nothing that every profile shares; the one in use is never deleted", async () => {
    const { settings, profiles } = await open();
    await settings.set(hotkeys, { mine: true });
    const shared = { schemaVersion: 1, data: { no: true } };
    await profiles.add("Friday night", { counters: { schemaVersion: 1, data: { friday: 1 } }, updates: shared });
    const stored = settings.get(profilesArea).stored["p-1"];
    expect([stored?.counters?.data, stored?.hotkeys?.data, stored?.updates]).toEqual([{ friday: 1 }, { mine: true }, undefined]);
    expect(await profiles.remove("main")).toMatchObject({ outcome: "refused", reason: expect.stringMatching(/in use/) as unknown });
  });

  it("says every animation a profile not in use plays: in a step, a variation of an alert and a theme's pick", async () => {
    const { settings, profiles } = await open();
    // Main plays "party-mine" from a command's step and a variation of an alert, and one of its themes picks one for an alert.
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
    await settings.set(themes, { theme: "marquee", tweaks: {}, picks: { cosy: { r2: "picked-mine" } } });
    await profiles.create("Charity weekend");
    // The profile in use plays none of them: only Main, now not in use, keeps them.
    await settings.set(rules, { rules: [] });
    await settings.set(themes, { theme: "marquee", tweaks: {}, picks: {} });
    const byAnimation = (a: { animation: string }, b: { animation: string }) => a.animation.localeCompare(b.animation);
    expect(profiles.animationUses().sort(byAnimation)).toEqual([
      { animation: "loud-mine", id: "main", name: "Main" },
      { animation: "marquee-follow", id: "main", name: "Main" },
      { animation: "party-mine", id: "main", name: "Main" },
      { animation: "picked-mine", id: "main", name: "Main" },
    ]);

    // Once Main is deleted nothing keeps it.
    await profiles.remove("main");
    expect(profiles.animationUses()).toEqual([]);
  });
});
