import { describe, expect, it } from "vitest";
import type { BackupsState } from "@showsteward/protocol";
import {
  folderNoteLine,
  homeLine,
  keepLine,
  lastLine,
  nextLine,
  parseKeep,
  parseTime,
  passwordProblem,
  passwordReady,
  problemLook,
  runLook,
  whenLine,
  wholeCopyTitle,
} from "./scheduled-backups-format.js";

const as = <T>(value: unknown): T => value as T;
// Monday 21 December 2026, evening (a test's "today" is worked out from midnight, lesson 163).
const NOW = new Date(2026, 11, 21, 18, 30).getTime();
const MB = 1024 * 1024;
const schedule = (over: Partial<BackupsState["schedule"]> = {}): BackupsState["schedule"] => ({
  on: true,
  folder: "E:\\ShowSteward backups",
  folderNote: null,
  when: "after-stream",
  time: "04:00",
  day: "monday",
  keep: 10,
  locked: false,
  passwordStored: false,
  passwordSetAt: null,
  ...over,
});

describe("scheduled backups' words (decision 67, S-60)", () => {
  it("says when, for each choice", () => {
    expect(whenLine(schedule())).toBe("2 minutes after each stream ends. If ShowSteward is closed then, the backup is made when it next starts.");
    expect(whenLine(schedule({ when: "daily" }))).toBe(
      "Every day at 04:00. If you're live then, it waits until your stream ends. If ShowSteward is closed, the backup is made when it next starts.",
    );
    expect(whenLine(schedule({ when: "weekly", day: "thursday", time: "21:30" }))).toMatch(/^Every Thursday at 21:30\. /);
  });

  it("says in its title how often, once there is a folder to make them in", () => {
    expect(wholeCopyTitle(schedule({ when: "weekly" }))).toBe("A whole copy to a folder, every week");
    expect(wholeCopyTitle(schedule({ when: "after-stream" }))).toBe("A whole copy to a folder, after each stream");
    expect(wholeCopyTitle(schedule({ folder: null }))).toBe("A whole copy to a folder");
  });

  it("works out the room the kept backups take", () => {
    expect(keepLine(10, 640 * MB)).toBe(
      "The newest 10 that ShowSteward made in this folder. About 640 MB each, so about 6.3 GB in all. Files it didn't make are never removed.",
    );
    expect(keepLine(1, null)).toBe("The newest one that ShowSteward made in this folder. Files it didn't make are never removed.");
  });

  it("reads what is typed for how many to keep and the time, and refuses the rest", () => {
    expect([parseKeep("1"), parseKeep(" 100 "), parseKeep("0"), parseKeep("101"), parseKeep("1.5"), parseKeep("")]).toEqual([1, 100, null, null, null, null]);
    expect([parseTime("4:05"), parseTime("04.05"), parseTime("23:59"), parseTime("24:00"), parseTime("4:5"), parseTime("four")]).toEqual([
      "04:05",
      "04:05",
      "23:59",
      null,
      null,
      null,
    ]);
  });

  it("names the cloud service, and its terms, only for a cloud folder", () => {
    const cloud = folderNoteLine("C:\\Users\\me\\OneDrive\\ShowSteward backups", { kind: "cloud", service: "OneDrive", freeBytes: null });
    expect(cloud).toBe("This folder is in OneDrive. OneDrive's own app copies it to the cloud, and OneDrive's own terms cover it there.");
    expect(folderNoteLine("e:\\ShowSteward backups", { kind: "removable", service: null, freeBytes: null })).toMatch(/^E: is a removable drive\./);
    expect(folderNoteLine("D:\\Backups", { kind: "local", service: null, freeBytes: null })).toBeNull();
    for (const kind of ["removable", "network", "same-disk", "local", "unknown"] as const)
      expect(folderNoteLine("D:\\Backups", { kind, service: null, freeBytes: null }) ?? "").not.toMatch(/terms/);
  });

  it("says a mapped network drive is on another computer, and never calls a drive it couldn't tell an ordinary one", () => {
    expect(folderNoteLine("Z:\\Backups", { kind: "network", service: null, freeBytes: null })).toBe(
      "This folder is on another computer on your network. Backups are made only while this computer can reach it.",
    );
    expect(folderNoteLine("f:\\Backups", { kind: "unknown", service: null, freeBytes: null })).toBe(
      "ShowSteward couldn't tell what kind of drive F: is. If it's a removable or network drive, backups are made only while this computer can reach it.",
    );
  });

  it("says which password a locked file needs, by its date", () => {
    const last = { at: new Date(2026, 11, 21, 0, 14).toISOString(), ok: true, name: "x", bytes: 640 * MB, locked: true, reason: null, code: null };
    const set = new Date(2026, 11, 20, 12).toISOString();
    expect(lastLine(as<BackupsState>({ last, lastGoodAt: last.at, schedule: schedule({ locked: true, passwordSetAt: set }) }), NOW)).toBe(
      "Today at 00:14 · 640 MB · locked with the password set on 20 December · read back and checked · saved to the folder",
    );
    const later = new Date(2026, 11, 21, 12).toISOString();
    expect(lastLine(as<BackupsState>({ last, lastGoodAt: last.at, schedule: schedule({ locked: true, passwordSetAt: later }) }), NOW)).toContain(
      "locked with an earlier password",
    );
    expect(lastLine(as<BackupsState>({ last: null, lastGoodAt: null, schedule: schedule() }), NOW)).toBe("None yet.");
  });

  it("says a due backup waits for the stream to end", () => {
    const waiting = nextLine(as<BackupsState>({ schedule: schedule({ when: "daily", time: "21:00" }), nextAt: "x", waiting: "live" }), NOW);
    expect(waiting).toEqual({ text: "Due at 21:00 · waits until your stream ends", waiting: true });
    expect(nextLine(as<BackupsState>({ schedule: schedule(), nextAt: null, waiting: null }), NOW).text).toBe("After your next stream");
    // Ahead, within the week, by its day (it said "24 December" for a Thursday two days off).
    const weekly = schedule({ when: "weekly", day: "thursday", time: "21:30" });
    const thursday = new Date(2026, 11, 24, 21, 30).toISOString();
    expect(nextLine(as<BackupsState>({ schedule: weekly, nextAt: thursday, waiting: null }), NOW).text).toBe("Thursday at 21:30");
    const tomorrow = new Date(2026, 11, 22, 4, 0).toISOString();
    expect(nextLine(as<BackupsState>({ schedule: weekly, nextAt: tomorrow, waiting: null }), NOW).text).toBe("Tomorrow at 04:00");
  });

  it("shows a run's progress, and that it runs slowly while live", () => {
    const look = runLook({ phase: "writing", doneBytes: 310 * MB, totalBytes: 640 * MB, slow: true, by: "now" });
    expect(look.title).toBe("Saving a backup…");
    expect(look.value).toBeCloseTo(310 / 640);
    expect(look.line).toBe("310 MB of 640 MB · It runs slowly while you're live, so your stream isn't touched.");
  });

  it("is amber when the streamer can put it right, red when ShowSteward's own file failed its check", () => {
    const lastGoodAt = new Date(2026, 11, 19, 23, 40).toISOString();
    const away = problemLook(
      as<BackupsState>({ problem: { reason: "E:\\ShowSteward backups can't be found.", code: "folder-missing", missed: 2, attention: true }, lastGoodAt }),
      NOW,
    );
    expect(away).toEqual({
      tone: "warn",
      title: "The last 2 backups weren't made",
      text: "E:\\ShowSteward backups can't be found. Your last backup is from Saturday at 23:40.",
      other: "choose-folder",
    });
    const check = problemLook(
      as<BackupsState>({ problem: { reason: "It didn't read back.", code: "check-failed", missed: 1, attention: false }, lastGoodAt: null }),
      NOW,
    );
    expect(check).toMatchObject({ tone: "bad", title: "This backup wasn't made", other: null });
  });

  it("puts backups on Home only once the Core says they need attention", () => {
    const problem = { reason: "The folder can't be reached.", code: "folder-missing", missed: 1, attention: false };
    expect(homeLine(as<BackupsState>({ problem, lastGoodAt: null }), NOW)).toBeNull();
    expect(homeLine(as<BackupsState>({ problem: { ...problem, attention: true }, lastGoodAt: null }), NOW)).toBe("None made yet. The folder can't be reached.");
  });

  it("asks for the password twice, at least 8 characters", () => {
    expect(passwordProblem("short", "")).toEqual({ first: "At least 8 characters, please.", second: null });
    expect(passwordProblem("lantern-otter-27", "lantern-otter-72")).toEqual({ first: null, second: "The two aren't the same." });
    expect(passwordReady("lantern-otter-27", "lantern-otter-72")).toBe(false);
    expect(passwordReady("1234567", "1234567")).toBe(false);
    expect(passwordReady("lantern-otter-27", "lantern-otter-27")).toBe(true);
  });
});
