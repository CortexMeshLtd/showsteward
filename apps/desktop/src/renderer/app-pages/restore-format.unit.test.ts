import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { BACKUP_SIGN_INS, type BackupAfterRestore, type OverlayLayoutsState } from "@showsteward/protocol";
import {
  backupDateWords,
  backupListWhen,
  extrasWords,
  fileLine,
  firstOpenStep,
  foundWhere,
  lookPlace,
  madeByWords,
  obsWalk,
  otherChannelWords,
  restoredWords,
  SIGN_IN_LOOK,
  signInsToMake,
  sizeWords,
  stepSettled,
  warningWords,
} from "./restore-format.js";

/** The Core's own words, which nothing outside the Core needs but this test. */
const restoreFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../packages/core/src/backups/restore.ts");
const { LOOK_LINES } = (await import(pathToFileURL(restoreFile).href)) as { LOOK_LINES: Readonly<Record<string, (value: number | string) => string>> };

type Restore = NonNullable<BackupAfterRestore["restore"]>;
const restore = (over: Partial<Restore> = {}): Restore => ({
  at: "2026-12-23T10:00:00.000Z",
  madeAt: "2026-12-22T23:14:00",
  channel: "comedymonkey",
  otherPc: true,
  fromSetup: false,
  signIns: ["twitch", "plex"],
  done: [],
  later: [],
  look: [],
  undoable: true,
  undo: false,
  ...over,
});

describe("the warning and the preview's words", () => {
  it("says the owner's one warning with the date and channel", () => {
    expect(warningWords({ madeAt: "2026-12-22T23:14:00", channel: "comedymonkey" })).toEqual({
      title: "This replaces everything in ShowSteward with this backup from 22 December 2026, 23:14 (comedymonkey).",
      text: "ShowSteward first saves a whole backup of what is here now, so you can undo it.",
    });
    // No channel in the backup: no empty brackets.
    expect(warningWords({ madeAt: "2026-12-22T23:14:00", channel: "" }).title).toBe(
      "This replaces everything in ShowSteward with this backup from 22 December 2026, 23:14.",
    );
  });

  it("never shows a broken date", () => {
    expect(backupDateWords("not a date")).toBe("an unknown date");
  });

  it("names the list's days from midnight, not 24 hours (lesson 163)", () => {
    const now = new Date(2026, 11, 23, 0, 30).getTime();
    expect(backupListWhen(new Date(2026, 11, 23, 0, 5).toISOString(), now)).toBe("Today, 00:05");
    expect(backupListWhen(new Date(2026, 11, 22, 23, 14).toISOString(), now)).toBe("Yesterday, 23:14");
    expect(backupListWhen(new Date(2026, 11, 20, 22, 58).toISOString(), now)).toBe("Sunday 20 December, 22:58");
    expect(backupListWhen(new Date(2025, 11, 20, 22, 58).toISOString(), now)).toBe("Saturday 20 December 2025, 22:58");
  });

  it("words sizes and each file's line", () => {
    expect(sizeWords(640 * 1024 ** 2)).toBe("640 MB");
    expect(sizeWords(1.3 * 1024 ** 3)).toBe("1.3 GB");
    expect(sizeWords(2 * 1024 ** 3)).toBe("2 GB");
    expect(sizeWords(10)).toBe("1 KB");
    expect(fileLine({ bytes: 640 * 1024 ** 2, channel: "comedymonkey", ours: true })).toBe("640 MB · comedymonkey");
    expect(fileLine({ bytes: 640 * 1024 ** 2, channel: "", ours: false })).toBe("640 MB · not made by this copy");
  });

  it("says who made it, and what comes back besides settings", () => {
    expect(madeByWords({ version: "2.0.4", channel: "comedymonkey", otherPc: true })).toBe("Made by ShowSteward 2.0.4 for comedymonkey, on another PC.");
    expect(madeByWords({ version: "2.0.4", channel: "", otherPc: false })).toBe("Made by ShowSteward 2.0.4.");
    expect(extrasWords({ files: 212, filesBytes: 590 * 1024 ** 2, animations: 1 })).toEqual(["212 of your files, 590 MB", "1 animation of your own"]);
    expect(extrasWords({ files: 0, filesBytes: 0, animations: 0 })).toEqual([]);
  });

  it("asks about another channel only when both are known and differ", () => {
    expect(otherChannelWords({ channel: "comedymonkey", otherChannel: "comedymonkey_alt" })?.body).toContain("signed in here as comedymonkey_alt");
    expect(otherChannelWords({ channel: "comedymonkey", otherChannel: null })).toBeNull();
    expect(otherChannelWords({ channel: "", otherChannel: "someone" })).toBeNull();
  });

  it("labels where a backup was found by its folder only", () => {
    expect(foundWhere("C:\\Users\\a\\OneDrive\\ShowSteward backups\\x.showsteward-backup")).toBe("OneDrive");
    expect(foundWhere("C:\\Users\\a\\OneDrive - Contoso\\ShowSteward backups\\x.showsteward-backup")).toBe("OneDrive");
    expect(foundWhere("C:\\Users\\a\\Dropbox\\ShowSteward backups\\x.showsteward-backup")).toBe("Dropbox");
    expect(foundWhere("G:\\My Drive\\ShowSteward backups\\x.showsteward-backup")).toBe("Google Drive");
    expect(foundWhere("C:\\Users\\a\\Documents\\ShowSteward backups\\x.showsteward-backup")).toBe("Documents");
  });
});

describe("X-22 Back on air", () => {
  it("has a page for every service a backup can name", () => {
    for (const s of BACKUP_SIGN_INS) expect(SIGN_IN_LOOK[s].route).toMatch(/^#/);
  });

  it("puts Twitch first and leaves OBS to its own step", () => {
    expect(signInsToMake({ signIns: ["plex", "obs", "twitch", "discord"] })).toEqual(["twitch", "plex", "discord"]);
  });

  it("opens on the first step not settled, and none when all are", () => {
    expect(firstOpenStep(restore())).toBe("sign-ins");
    expect(firstOpenStep(restore({ done: ["twitch"], later: ["plex"] }))).toBe("obs");
    expect(firstOpenStep(restore({ done: ["twitch", "plex", "obs"], look: ["AI assistants are switched off. Make a new key for each one you use."] }))).toBe(
      "look",
    );
    expect(firstOpenStep(restore({ done: ["sign-ins", "obs"] }))).toBeNull();
    // Scheduled backups off on this copy is a line of the last step, so it stays open until it is marked.
    expect(firstOpenStep(restore({ done: ["sign-ins", "obs"] }), true)).toBe("look");
    expect(stepSettled(restore({ done: ["sign-ins", "obs"], later: ["look"] }), "look", true)).toBe(true);
    // A sign-in left for later still settles its step; one not marked does not.
    expect(stepSettled(restore({ done: ["twitch"] }), "sign-ins")).toBe(false);
  });

  it("says what was restored, or that an undo put it back", () => {
    expect(restoredWords(restore())).toBe("Restored the backup from 22 December 2026, 23:14 (comedymonkey), made on another PC.");
    expect(restoredWords(restore({ undo: true }))).toBe("Everything is back as it was before the restore.");
  });

  describe("the OBS step", () => {
    const scene = (name: string, uuid: string, layout: string | null) => ({
      name,
      uuid,
      layout,
      inObs: true,
      hasOverlay: null,
      onAir: false,
      holds: [],
      through: null,
      leftOut: false,
      bothKept: false,
    });
    const obs = (over: Partial<NonNullable<OverlayLayoutsState["layouts"][number]["obs"]>> = {}) => ({
      source: "ShowSteward Overlay: Main",
      size: { width: 1920, height: 1080 },
      scenes: [{ name: "Gameplay", uuid: "u1", how: "placed" as const, via: null, hidden: false }],
      takenOut: [],
      muted: false,
      answering: true,
      ...over,
    });
    const state = (main: ReturnType<typeof obs> | null, chat: ReturnType<typeof obs> | null): OverlayLayoutsState => ({
      layouts: [
        { id: "main", name: "Main", number: 1, address: null, obs: main, widgets: 1, alerts: true, effects: true },
        { id: "chat", name: "Just Chatting", number: 2, address: null, obs: chat, widgets: 1, alerts: true, effects: true },
      ],
      defaultLayout: "main",
      showing: "main",
      hidden: false,
      scenes: [scene("Gameplay", "u1", "main"), scene("Just Chatting", "u2", "chat")],
      obsOpen: true,
      address: null,
      perLayout: true,
      swap: null,
    });

    it("says a layout that is there and showing is fine, and puts back one taken out (X-20's fix) or missing on this PC", () => {
      const taken = obsWalk(
        state(obs(), obs({ source: "ShowSteward Overlay: Just Chatting", scenes: [], takenOut: [{ name: "Just Chatting", uuid: "u2", since: null }] })),
        null,
      );
      expect(taken.rows.map((r) => [r.name, r.ok])).toEqual([
        ["ShowSteward Overlay: Main", true],
        ["ShowSteward Overlay: Just Chatting", false],
      ]);
      expect(taken.putBack.fixes).toEqual([{ layout: "chat", scene: { name: "Just Chatting", uuid: "u2" }, fix: "put-back" }]);
      expect(taken.missing).toBe(1);

      // A new PC: OBS has no source for it at all, so its scenes are given it again.
      const none = obsWalk(state(obs(), obs({ source: null, scenes: [], size: null })), null);
      expect(none.rows[1]).toMatchObject({ ok: false, text: "Not in OBS on this PC. Alerts skip Just Chatting until it is there." });
      expect(none.putBack.rescene).toEqual([{ layout: "chat", scenes: [{ name: "Just Chatting", uuid: "u2" }] }]);
      expect(none.noScenes).toBe(false);
    });

    it("checks and puts back the layouts of a group not in use too, with one line for a source two groups share", () => {
      const at = (name: string, uuid: string) => ({ name, uuid, how: "placed" as const, via: null, hidden: false });
      const chat = obs({ source: "ShowSteward Overlay: Just Chatting", scenes: [at("Just Chatting", "u2")] });
      const group = (first: ReturnType<typeof obs>, own: ReturnType<typeof obs>) => ({
        ...state(first, own),
        layouts: [
          { id: "b1", name: "Main", number: 1, address: null, obs: first, widgets: 1, alerts: true, effects: true },
          { id: "b2", name: "Talk", number: 3, address: null, obs: own, widgets: 1, alerts: true, effects: true },
        ],
        scenes: [scene("Gameplay", "u1", "b1"), scene("BRB", "u3", "b2")],
        group: "blocks",
        groupName: "Blocks",
        offStream: true,
      });
      const gone = obs({ source: null, scenes: [], size: null });
      const there = obs({ source: "ShowSteward Overlay: Blocks: Talk", scenes: [at("BRB", "u3")] });
      const walk = obsWalk(state(obs(), chat), null, [group(obs(), gone)]);
      expect(walk.rows.map((r) => [r.name, r.ok, r.text])).toEqual([
        ["ShowSteward Overlay: Main", true, "In Gameplay, and showing"],
        ["ShowSteward Overlay: Just Chatting", true, "In Just Chatting, and showing"],
        ["ShowSteward Overlay: Blocks: Talk", false, "Not in OBS on this PC. Blocks: Talk can't show until it is there."],
      ]);
      expect(walk.putBack.rescene).toEqual([{ layout: "b2", scenes: [{ name: "BRB", uuid: "u3" }] }]);
      expect(obsWalk(state(obs(), chat), null, [group(obs(), there)]).rows[2]!.text).toBe("In BRB, ready for when it is used");
      const lost = obsWalk(state(obs(), chat), null, [group(obs(), { ...there, takenOut: [{ name: "Ending", uuid: "u4", since: null }] })]);
      expect(lost.rows[2]).toMatchObject({ ok: false, text: "Not in Ending" });
      expect(lost.putBack.fixes).toEqual([{ layout: "b2", scene: { name: "Ending", uuid: "u4" }, fix: "put-back" }]);
      // Nothing of a shared source on this PC: one line, and both layouts are given their scenes.
      const none = obsWalk(state(gone, chat), null, [group(gone, there)]);
      expect(none.missing).toBe(1);
      expect(none.putBack.rescene.map((r) => r.layout)).toEqual(["main", "b1"]);
    });

    it("says nothing it doesn't know: OBS closed, or before it was read", () => {
      const closed = obsWalk({ ...state(null, null), obsOpen: false }, null);
      expect(closed.missing).toBe(0);
      expect(closed.rows.every((r) => r.ok === null)).toBe(true);
    });

    it("before the swap, puts the one shared source back into the scenes it left", () => {
      const check = {
        checkedAt: 1,
        connected: true,
        overlay: { status: "ok" as const, name: "ShowSteward Overlay", changes: [], message: null },
        inScenes: [{ sceneName: "Gameplay", sceneUuid: "u1" }],
        missing: [{ sceneName: "BRB", sceneUuid: "u3" }],
        repaired: null,
        error: null,
      };
      const walk = obsWalk({ ...state(null, null), perLayout: false }, check);
      expect(walk.rows).toEqual([{ key: "shared", name: "ShowSteward Overlay", ok: false, text: "Not in BRB any more" }]);
      expect(walk.putBack.legacy).toEqual([{ sceneUuid: "u3" }]);
      expect(obsWalk({ ...state(null, null), perLayout: false }, { ...check, missing: [] }).rows[0]).toMatchObject({
        ok: true,
        text: "In Gameplay, and showing",
      });
    });
  });

  it("offers a page for each of the Core's look lines, and none for one it doesn't know", () => {
    const pages: Record<string, string | null> = {
      steps: "#automation",
      webKey: "#automation",
      moreWebKeys: "#automation",
      html: "#overlay-themes",
      assistants: "#assistants",
      remotes: "#decks",
      foldersElsewhere: "#music/sources",
      foldersMissing: "#music/sources",
      foldersUnchecked: "#music/sources",
      // The files aren't here at all, so no page has them.
      filesLeft: null,
    };
    expect(Object.keys(LOOK_LINES).sort()).toEqual(Object.keys(pages).sort());
    for (const [what, line] of Object.entries(LOOK_LINES))
      for (const words of what === "webKey" ? [line('"Raid lights"')] : [line(1), line(2)]) expect(lookPlace(words)?.route ?? null, words).toBe(pages[what]);
    // A running order has a page of its own, and a profile that isn't in use has to be switched to first.
    expect(lookPlace(LOOK_LINES.webKey!('the running order "Friday"'))?.route).toBe("#running-order");
    expect(lookPlace(LOOK_LINES.webKey!('"Raid lights" in the profile "Charity"'))?.route).toBe("#import-export");
    expect(lookPlace(LOOK_LINES.webKey!('the running order "Friday" in the profile "Charity"'))?.route).toBe("#import-export");
    expect(lookPlace("Something new.")).toBeNull();
  });
});
