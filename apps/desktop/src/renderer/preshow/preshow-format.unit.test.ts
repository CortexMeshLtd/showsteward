import { describe, expect, it } from "vitest";
import { PRESHOW_LIMITS, type PreshowCheck, type PreshowLine, type PreshowSettings } from "@showsteward/protocol";
import {
  addReminder,
  alertsLookText,
  checkFor,
  checkSummary,
  checkLook,
  microphoneChoices,
  moveReminder,
  othersFine,
  problemLines,
  reminderProblem,
  removeReminder,
  renameReminder,
} from "./preshow-format.js";

const NOW = 1_800_000_000_000;
const line = (id: string, level: PreshowLine["level"]): PreshowLine => ({ id, kind: "obs", level, title: id, detail: null, fix: null });
const check = (lines: PreshowLine[], more: Partial<PreshowCheck> = {}): PreshowCheck => ({ phase: "done", at: NOW - 5_000, show: null, lines, ...more });
const settings = (...texts: string[]): PreshowSettings => ({
  looksAt: { obs: true, microphone: true, "stream-info": true, alerts: true, music: true, donations: true },
  microphone: null,
  reminders: texts.map((text) => ({ id: `rm-${text.toLowerCase()}0000`, text })),
});
const texts = (s: PreshowSettings): string[] => s.reminders.map((r) => r.text);

describe("what the check says of itself", () => {
  it("is ready only when every line is fine", () => {
    expect(checkLook(check([line("a", "ok"), line("b", "ok")]), settings(), NOW)).toMatchObject({
      kind: "ready",
      title: "You are ready",
      text: "2 of 2 fine · checked just now",
    });
    expect(checkLook(check([line("a", "ok"), line("b", "look")]), settings(), NOW)).toMatchObject({
      kind: "look",
      title: "Have a look",
      text: "1 to look at · checked just now",
    });
    expect(checkLook(check([line("a", "bad"), line("b", "look"), line("c", "look")]), settings(), NOW)).toMatchObject({
      kind: "not-ready",
      title: "Not ready yet",
      text: "1 to fix, 2 to look at · checked just now",
    });
  });

  it("says to say something while it listens, also after the check", () => {
    expect(checkLook(check([line("a", "waiting")], { phase: "running" }), settings(), NOW)).toMatchObject({ kind: "running", title: "Checking" });
    expect(checkLook(check([line("a", "listening")]), settings(), NOW)).toMatchObject({ kind: "running", title: "Say something" });
  });

  it("does not say ready from an old check, another show's, or with nothing to look at", () => {
    const fine = check([line("a", "ok")], { show: "sh-friday01" });
    expect(checkFor(fine, "sh-monday01")).toBeNull();
    expect(checkFor(fine, "sh-friday01")).toBe(fine);
    expect(checkLook(null, null, NOW)).toMatchObject({ kind: "idle", title: "Ready to check?" });
    expect(checkLook({ ...fine, stale: true, at: NOW - 40 * 60_000 }, settings(), NOW)).toMatchObject({ kind: "idle", title: "Check again?" });
    const off = { looksAt: { obs: false, microphone: false, "stream-info": false, alerts: false, music: false, donations: false } };
    expect(checkLook(null, off, NOW)).toMatchObject({ kind: "idle", title: "Nothing to check" });
    // Only music is on, and there is none: nothing was looked at, so nothing is called ready.
    expect(checkLook({ ...fine, lines: [] }, { looksAt: { ...off.looksAt, music: true } }, NOW)).toMatchObject({ kind: "idle", title: "Nothing to check" });
  });

  it("puts red before amber, each in its own order", () => {
    expect(problemLines([line("a", "look"), line("b", "ok"), line("c", "bad"), line("d", "look")]).map((l) => l.id)).toEqual(["c", "a", "d"]);
    expect([othersFine(1), othersFine(3)]).toEqual(["1 other is fine", "3 others are fine"]);
  });
});

describe("what it looks at", () => {
  it("says the alerts line for one shared source, or for each scene's layout source (decision 61)", () => {
    expect(alertsLookText(false)).toBe("The overlay is in OBS and answering; alerts aren't paused or muted");
    expect(alertsLookText(true)).toBe("Each scene in the show has its layout's overlay source, answering; alerts aren't paused or muted");
  });
});

describe("the reminders", () => {
  const [water, phone, lights] = settings("Water", "Phone", "Lights").reminders as [
    PreshowSettings["reminders"][0],
    PreshowSettings["reminders"][0],
    PreshowSettings["reminders"][0],
  ];
  const all = settings("Water", "Phone", "Lights");

  it("are added once, where they were, and never past the limit", () => {
    expect(texts(addReminder(phone, 1)(removeReminder(phone.id)(all)))).toEqual(["Water", "Phone", "Lights"]);
    expect(texts(addReminder(water)(all))).toEqual(["Water", "Phone", "Lights"]);
    const full = { ...all, reminders: Array.from({ length: PRESHOW_LIMITS.reminders }, (_, i) => ({ id: `rm-number${i}`, text: `${i}` })) };
    expect(addReminder(water)(full).reminders).toHaveLength(PRESHOW_LIMITS.reminders);
  });

  it("move and change, and one that has gone meanwhile stays gone", () => {
    expect(texts(moveReminder(lights.id, 0)(all))).toEqual(["Lights", "Water", "Phone"]);
    expect(texts(moveReminder(water.id, 2)(all))).toEqual(["Phone", "Lights", "Water"]);
    expect(texts(renameReminder(water.id, "Tea")(all))).toEqual(["Tea", "Phone", "Lights"]);
    const less = removeReminder(water.id)(all);
    expect(moveReminder(water.id, 1)(less)).toEqual(less);
    expect(renameReminder(water.id, "Tea")(less)).toEqual(less);
  });

  it("need words, and not too many", () => {
    expect(reminderProblem("Water")).toBeNull();
    expect(reminderProblem("  ")).toBe("Write the reminder, or remove it.");
    expect(reminderProblem("x".repeat(PRESHOW_LIMITS.reminder + 1))).toContain(`${PRESHOW_LIMITS.reminder} letters`);
  });
});

describe("the list of microphones", () => {
  const labels = (...args: Parameters<typeof microphoneChoices>): string[] => microphoneChoices(...args).map((c) => c.label);
  it("starts with the one found in OBS, once", () => {
    expect(labels(null, "Mic/Aux", ["Mic/Aux", "Headset"])).toEqual(["Mic/Aux (found in OBS)", "Headset"]);
  });
  it("has the chosen one by its own name, also when OBS no longer has it", () => {
    expect(microphoneChoices("Mic/Aux", "Mic/Aux", ["Mic/Aux"]).map((c) => c.value)).toEqual(["", "Mic/Aux"]);
    expect(labels("Old mic", "Mic/Aux", ["Mic/Aux"])).toEqual(["Mic/Aux (found in OBS)", "Old mic (not in OBS now)"]);
    expect(labels(null, null, [])).toEqual(["The one found in OBS"]);
  });
});

describe("S-37's Pre-show check card", () => {
  it("names what the check looks at, in its own order, and the reminders", () => {
    expect(checkSummary(settings(...Array.from({ length: 12 }, (_, i) => `R${i}`)))).toBe(
      "OBS and your scenes, the microphone, title and category, alerts and overlay, music, donations, and 12 reminders.",
    );
    expect(checkSummary(settings("Water"))).toMatch(/donations, and 1 reminder\.$/);
  });
  it("leaves out what is switched off, and says when nothing is left", () => {
    const off = { obs: false, microphone: true, "stream-info": false, alerts: false, music: true, donations: false };
    expect(checkSummary({ ...settings(), looksAt: off })).toBe("The microphone, and music.");
    expect(checkSummary({ ...settings(), looksAt: { ...off, music: false } })).toBe("The microphone.");
    expect(checkSummary({ ...settings(), looksAt: { ...off, microphone: false, music: false } })).toBe("Nothing: everything it can look at is switched off.");
  });
});
