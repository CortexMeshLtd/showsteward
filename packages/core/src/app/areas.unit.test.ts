import { describe, expect, it } from "vitest";
import {
  exportPartAreas,
  EXPORT_PARTS,
  isRestorableArea,
  NEVER_EXPORTED,
  NEVER_IN_BACKUP,
  PROFILE_AREAS,
  RESTORABLE_AREAS,
  SHARED_AREAS,
  settingsAreaLabel,
  WINDOW_WRITABLE_AREAS,
  type Prediction,
} from "@showsteward/protocol";
import { BUNDLE_LEFT_OUT } from "../app-pages/index.js";
import { countersArea } from "../counters/index.js";
import { ruleStatsArea } from "../engine/index.js";
import { pollsArea } from "../polls/index.js";
import { encodeDocument, interpret } from "../settings/index.js";
import { builtinCommandsArea } from "../stream-info/index.js";
import { appearanceArea, coreAreas, windowsArea } from "./areas.js";

const names = coreAreas.map((area) => area.name);

describe("every settings area the Core keeps", () => {
  it("has plain words, for the lists of what a set-up file holds", () => {
    expect(names.filter((name) => settingsAreaLabel(name) === name)).toEqual([]);
  });

  it("keeps what ShowSteward would open or sign in to by itself out of set-up files", () => {
    const exported = EXPORT_PARTS.flatMap((part) => exportPartAreas(part, names));
    for (const name of ["music-library", "plex", "remote", "assistants"]) {
      expect(names).toContain(name);
      expect(exported).not.toContain(name);
    }
    expect(isRestorableArea("music-library")).toBe(true);
  });

  it("can put back from a backup every area a set-up file can replace (FIXC3-1)", () => {
    const exported = EXPORT_PARTS.flatMap((part) => exportPartAreas(part, names));
    expect(exported.filter((name) => !isRestorableArea(name))).toEqual([]);
    expect(exported).toEqual(expect.arrayContaining(["chat-filters", "shows", "hotkeys", "rule-stats"]));
    // And only those, apart from the music folders; none that is no longer there.
    expect(Object.keys(RESTORABLE_AREAS).filter((name) => !exported.includes(name))).toEqual(["music-library"]);
  });

  it("lets windows write whole only areas the Core keeps that act on nothing by themselves (IPC5-1)", () => {
    expect(WINDOW_WRITABLE_AREAS.filter((name) => !names.includes(name))).toEqual([]);
    // What never leaves this PC is what acts by itself here; window positions are the one written by the window program.
    expect(WINDOW_WRITABLE_AREAS.filter((name) => NEVER_EXPORTED.includes(name))).toEqual(["windows"]);
    for (const name of ["rules", "web-and-programs", "hue", "home-assistant", "music-library", "twitch", "remote", "assistants", "overlay", "obs"])
      expect(WINDOW_WRITABLE_AREAS, name).not.toContain(name);
  });

  it("keeps the accounts, windows and OBS sources of this PC out of set-up files", () => {
    const exported = EXPORT_PARTS.flatMap((part) => exportPartAreas(part, names));
    for (const name of ["twitch", "windows", "obs-sources"]) {
      expect(names).toContain(name);
      expect(exported).not.toContain(name);
    }
  });

  it("keeps viewers' names out of set-up files and support bundles", () => {
    const exported = EXPORT_PARTS.flatMap((part) => exportPartAreas(part, names));
    const aboutViewers = [
      "seen-chatters",
      "overlay-events",
      "overlay-latest",
      "stream-tops",
      "donation-log",
      "music-session",
      "music-history",
      "settings-import",
      "viewer-records",
    ];
    for (const name of aboutViewers) {
      expect(names).toContain(name);
      expect(exported).not.toContain(name);
      expect(BUNDLE_LEFT_OUT).toContain(name);
    }

    // The two with viewers' names that do travel are asked for by name.
    for (const part of EXPORT_PARTS) {
      const held = exportPartAreas(part, names).filter((name) => BUNDLE_LEFT_OUT.includes(name));
      expect(held).toEqual(part === "viewers" ? ["quotes", "viewer-points"] : []);
    }
  });

  it("takes viewers' names out of what it exports from a counter, the last prediction and who ran what (FIXC3-2)", () => {
    const run = { runs: 1_204, lastRunAt: 5, lastBy: "PixelWarden" };
    const stats = ruleStatsArea.parse({ rules: { hug: run } });
    expect(stats.rules.hug).toMatchObject({ runs: 1_204, lastBy: "PixelWarden" });
    expect(ruleStatsArea.forExport!(stats).rules.hug).toEqual({ ...stats.rules.hug, lastBy: null });
    const title = { uses: 7, lastUsed: { by: "PixelWarden", at: 5 } };
    const builtins = builtinCommandsArea.parse({ commands: { title } });
    expect(builtins.commands.title).toMatchObject(title);
    expect(builtinCommandsArea.forExport!(builtins).commands.title).toEqual({ ...builtins.commands.title, lastUsed: null });
    const last = { kind: "add", delta: 1, to: 4, by: "PixelWarden", via: "chat", at: 1 } as const;
    const counter = { ...countersArea.parse({ counters: [{ id: "deaths", name: "Deaths" }] }).counters[0]!, last };
    expect(countersArea.forExport!({ counters: [counter] }).counters[0]!.last).toEqual({ ...last, by: null });
    const prediction = { id: "p1", biggestWin: { name: "PixelWarden", points: 2_300 } } as Prediction;
    expect(pollsArea.forExport!({ ...pollsArea.defaults, prediction }).prediction).toEqual({ id: "p1", biggestWin: null });
  });
});

/**
 * Decision 67: every settings area is either left out of a scheduled backup (NEVER_IN_BACKUP: this PC, sign-ins and
 * what is running now) or deliberately backed up, named here. A new area fails this test until it is put in one list.
 */
const BACKED_UP: readonly string[] = [
  // How ShowSteward looks and runs.
  "app",
  "appearance",
  "features",
  "overlay",
  "updates",
  "notifications",
  "guidance",
  "dashboard-layout",
  "main-icons",
  // Music: the player's settings, what played (with who asked), the apps it names, the folders and Plex libraries with their labels.
  "music",
  "music-history",
  "other-apps",
  "music-library",
  // Decision 81: the mixer's sounds. Whether it is on stays as this PC has it.
  "mixer",
  // OBS: whether it was found, and what ShowSteward made in it, for the walk-through's OBS check (X-22).
  "obs",
  "obs-sources",
  "obs-built",
  // Rules, commands, chat filters and what they count.
  "rules",
  "rule-stats",
  "seen-chatters",
  "starter-rules",
  "commands",
  "chat-filters",
  "family-friendly",
  "builtin-commands",
  "counters",
  "scheduler",
  // The overlay and its widgets, the latest and top lists included.
  "overlay-layout",
  "overlay-latest",
  "overlay-events",
  "stream-tops",
  "twitch-goals",
  "overlay-theme",
  "overlay-views",
  "overlay-own-themes",
  "widget-looks",
  // The media library's index (the files go in the backup beside it) and how imports convert.
  "assets",
  "media-import",
  // AI assistants, without keys and switched off when they come back.
  "assistants",
  // Viewers: quotes, points, the copy Reset everyone keeps, regulars, roles and notes, what was brought across.
  "quotes",
  "viewer-points",
  "viewer-points-reset",
  "settings-import",
  "quote-settings",
  "regulars",
  "viewer-roles",
  "viewer-records",
  "games",
  // Giveaways (decision 68): the saved ones and their settings, and History with who entered the last 20.
  "giveaways",
  "giveaway-history",
  // Sounds and how often each was played; the sounds page's switch.
  "sounds",
  "sound-plays",
  "sounds-page",
  "polls",
  "read-aloud",
  // Hotkeys, decks and remote controls by name (their keys are in the secure store).
  "hotkeys",
  "remote",
  "deck",
  // Live tools: panic's choices, the pre-show list, the running orders and which goes with each stream.
  "panic",
  "preshow",
  "shows",
  "schedule",
  "warnings",
  "raid-welcome",
  "raids",
  "wheels",
  "recaps",
  "recap-settings",
  // Connections without their sign-ins.
  "discord",
  "hue",
  "home-assistant",
  "plex",
  "web-player",
  "donations",
  "donation-log",
  "supporters",
  "charities",
  // S-02 Profiles: the profiles not in use, so a restore brings them back.
  "profiles",
  // D-35: "Show other channels" on the shared chat bar.
  "shared-chat",
];

describe("what a scheduled backup holds (decision 67)", () => {
  it("names every area in NEVER_IN_BACKUP or BACKED_UP, and never in both", () => {
    expect(names.filter((name) => !NEVER_IN_BACKUP.includes(name) && !BACKED_UP.includes(name))).toEqual([]);
    expect(BACKED_UP.filter((name) => NEVER_IN_BACKUP.includes(name))).toEqual([]);
    // Neither list names an area that is no longer there.
    expect([...NEVER_IN_BACKUP, ...BACKED_UP].filter((name) => !names.includes(name))).toEqual([]);
    expect(new Set(BACKED_UP).size).toBe(BACKED_UP.length);
  });

  it("never holds the mod view, the backup schedule, this PC or a sign-in", () => {
    for (const name of ["mod-view", "mod-view-held", "backup-schedule", "windows", "setup", "twitch", "web-and-programs"]) {
      expect(names).toContain(name);
      expect(NEVER_IN_BACKUP).toContain(name);
    }
  });

  it("keeps the backup schedule out of set-up files and away from windows", () => {
    expect(NEVER_EXPORTED).toContain("backup-schedule");
    expect(WINDOW_WRITABLE_AREAS).not.toContain("backup-schedule");
  });
});

/**
 * S-02 Profiles: every settings area is part of a profile's set-up (PROFILE_AREAS) or shared by every profile
 * (SHARED_AREAS). A new area fails this test until it is put in one list (lesson 134's pattern).
 */
describe("what a profile holds (S-02)", () => {
  it("names every area as part of a profile or shared, and never both", () => {
    expect(names.filter((name) => !PROFILE_AREAS.includes(name) && !SHARED_AREAS.includes(name))).toEqual([]);
    expect(PROFILE_AREAS.filter((name) => SHARED_AREAS.includes(name))).toEqual([]);
    expect([...PROFILE_AREAS, ...SHARED_AREAS].filter((name) => !names.includes(name))).toEqual([]);
    expect(new Set([...PROFILE_AREAS, ...SHARED_AREAS]).size).toBe(PROFILE_AREAS.length + SHARED_AREAS.length);
  });

  it("holds what the mock-up names, and shares sign-ins, the music library, viewers and this PC", () => {
    // "alerts, commands, overlays, layouts and hotkeys"
    for (const name of ["rules", "commands", "overlay-layout", "overlay-theme", "dashboard-layout", "deck", "hotkeys"]) expect(PROFILE_AREAS).toContain(name);
    for (const name of ["twitch", "music-library", "music", "quotes", "viewer-points", "viewer-records", "windows", "backup-schedule", "mod-view", "profiles"])
      expect(SHARED_AREAS).toContain(name);
  });

  it("keeps the set-up of a profile only in areas a set-up file can carry, and none that is about viewers or runs now", () => {
    const exported = EXPORT_PARTS.flatMap((part) => exportPartAreas(part, names));
    expect(PROFILE_AREAS.filter((name) => !exported.includes(name))).toEqual([]);
    expect(PROFILE_AREAS.filter((name) => NEVER_IN_BACKUP.includes(name) || BUNDLE_LEFT_OUT.includes(name))).toEqual([]);
  });

  it("keeps the profiles on this PC: never in a set-up file or a support bundle, never written whole by a window, and in a whole backup", () => {
    expect(NEVER_EXPORTED).toContain("profiles");
    expect(BUNDLE_LEFT_OUT).toContain("profiles");
    expect(WINDOW_WRITABLE_AREAS).not.toContain("profiles");
    expect(NEVER_IN_BACKUP).not.toContain("profiles");
  });
});

describe("where the windows were", () => {
  const place = { x: 180, y: 200, width: 1200, height: 900, maximized: true, fullScreen: false, offEdge: false };
  const monitor = { id: 2528732444, label: "DELL U2720Q", x: 1920, y: 0, width: 2560, height: 1440, scale: 1.5 };

  it("keeps every place saved before the monitor was kept", () => {
    const old = {
      dashboard: { x: 5, y: 6, width: 900, height: 700, maximized: true },
      studio: null,
      compact: { x: -400, y: 16, width: 560, height: 250, maximized: false },
      compactMode: true,
    };
    const flags = { fullScreen: false, offEdge: false, monitor: null };
    expect(interpret(windowsArea, encodeDocument(1, old))).toEqual({
      kind: "ok",
      fromVersion: 1,
      value: { places: { dashboard: { ...old.dashboard, ...flags }, compact: { ...old.compact, ...flags } }, compactMode: true, openExtras: [] },
    });
    // From before the Studio and the strip.
    expect(interpret(windowsArea, encodeDocument(1, { dashboard: null }))).toMatchObject({ value: { places: {}, compactMode: false } });
  });

  it("keeps any window's place by its id, and one that can't be used takes no other with it", () => {
    const good = { ...place, monitor };
    const places = { "panels-1": good, studio: { ...good, width: "wide" }, dashboard: { ...good, monitor: { id: 1 } }, "Not an id": good };
    expect(windowsArea.parse({ places })).toEqual({ places: { "panels-1": good }, compactMode: false, openExtras: [] });
    const many = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`w${i}`, good]));
    const kept = Object.keys(windowsArea.parse({ places: many }).places);
    expect([kept.length, kept[0], kept.at(-1)]).toEqual([100, "w20", "w119"]);
  });

  it("keeps which extra windows were open, by ids only a window can have, each once", () => {
    const openExtras = ["window01", "../../x", "window02", 7, "window01"];
    expect(windowsArea.parse({ places: {}, openExtras }).openExtras).toEqual(["window01", "window02"]);
    expect(windowsArea.parse({ places: {}, openExtras: "window01" }).openExtras).toEqual([]);
    const many = Array.from({ length: 120 }, (_, i) => `window${i}`);
    expect(windowsArea.parse({ places: {}, openExtras: many }).openExtras).toEqual(many.slice(20));
  });

  it("refuses the older shape, which would clear every place", () => {
    expect(() => windowsArea.parse({ dashboard: null, studio: null, compact: null, compactMode: false })).toThrow("places");
  });

  it("a support bundle doesn't say which channels the streamer mods for", () => {
    const value = windowsArea.parse({ places: { studio: { ...place, monitor }, "mod-view:comedymonkey": { ...place, monitor } } });
    expect(Object.keys(windowsArea.forExport!(value).places)).toEqual(["studio"]);
  });
});

describe("S-19 Appearance's area", () => {
  it("fills in what is missing, keeps what is given, and refuses a value it can't be", () => {
    expect(appearanceArea.parse({})).toEqual(appearanceArea.defaults);
    expect(appearanceArea.parse({ theme: "light", accent: "cyan", textPercent: 115, reduceMotion: "on", dotNames: true, later: 1 })).toEqual({
      ...appearanceArea.defaults,
      theme: "light",
      accent: "cyan",
      textPercent: 115,
      reduceMotion: "on",
      dotNames: true,
    });
    expect(() => appearanceArea.parse({ theme: "purple" })).toThrow(/appearance theme/);
    expect(() => appearanceArea.parse({ textPercent: 400 })).toThrow(/appearance textPercent/);
    expect(() => appearanceArea.parse({ textPercent: 102 })).toThrow(/appearance textPercent/);
    expect(() => appearanceArea.parse(null)).toThrow();
  });

  it("makes a text size nobody had changed automatic, and keeps one that was picked (decision 98)", () => {
    const step = appearanceArea.migrations![0]!;
    expect([{ theme: "light", textPercent: 100 }, { textPercent: 115 }, {}].map((data) => step.migrate(data))).toEqual([
      { theme: "light", textPercent: "auto" },
      { textPercent: 115 },
      {},
    ]);
    expect(appearanceArea.parse({ textPercent: 100 }).textPercent).toBe(100);
  });
});
