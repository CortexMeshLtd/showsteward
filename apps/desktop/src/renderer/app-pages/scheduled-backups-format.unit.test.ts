import { describe, expect, it } from "vitest";
import type { BackupsState } from "@showsteward/protocol";
import { folderNoteLine, lastLine, parseKeep, parseTime, problemLook, runLook, whenLine } from "./scheduled-backups-format.js";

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

  it("says when backups are made, for each choice", () => {
    expect(whenLine(schedule())).toMatch(/^2 minutes after each stream ends\. /);
    expect(whenLine(schedule({ when: "daily", day: "thursday" }))).toMatch(/^Every day at 04:00\. /);
    expect(whenLine(schedule({ when: "weekly", day: "thursday", time: "21:30" }))).toMatch(/^Every Thursday at 21:30\. /);
  });

  it("never calls a drive it couldn't tell an ordinary one", () => {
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
  });

  it("shows a run's progress, and that it runs slowly while live", () => {
    const running = { phase: "writing", doneBytes: 310 * MB, totalBytes: 640 * MB, slow: true, paused: false, by: "now" } as const;
    const look = runLook(running);
    expect(look.title).toBe("Saving a backup…");
    expect(look.value).toBeCloseTo(310 / 640);
    expect(look.line).toBe("310 MB of 640 MB · It runs slowly while you're live, so your stream isn't touched.");
    expect(runLook({ ...running, paused: true }).line).toBe("310 MB of 640 MB · Paused while OBS is dropping frames. It goes on by itself.");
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
});
