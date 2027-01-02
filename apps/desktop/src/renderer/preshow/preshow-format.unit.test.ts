import { describe, expect, it } from "vitest";
import { type PreshowCheck, type PreshowLine, type PreshowSettings } from "@showsteward/protocol";
import { checkFor, checkLook, microphoneChoices, moveReminder, problemLines, putReminderBack, removeReminder, renameReminder } from "./preshow-format.js";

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
  it("does not say ready from another show's check", () => {
    const fine = check([line("a", "ok")], { show: "sh-friday01" });
    expect(checkFor(fine, "sh-monday01")).toBeNull();
    expect(checkFor(fine, "sh-friday01")).toBe(fine);
  });

  it("is ready only when every line is fine, and never while it still looks or listens", () => {
    const said = (lines: PreshowLine[], phase: PreshowCheck["phase"] = "done"): string => {
      const { title, text } = checkLook(check(lines, { phase }), settings(), NOW);
      return `${title}: ${text}`;
    };
    expect(said([line("a", "ok"), line("b", "look")])).toBe("Have a look: 1 to look at · checked just now");
    expect(said([line("a", "bad"), line("b", "look"), line("c", "look")])).toBe("Not ready yet: 1 to fix, 2 to look at · checked just now");
    expect(said([line("a", "waiting")], "running")).toMatch(/^Checking: /);
    expect(said([line("a", "listening")])).toMatch(/^Say something: /);
  });

  it("puts red before amber, each in its own order", () => {
    expect(problemLines([line("a", "look"), line("b", "ok"), line("c", "bad"), line("d", "look")]).map((l) => l.id)).toEqual(["c", "a", "d"]);
  });
});

describe("the reminders", () => {
  const [water, phone] = settings("Water", "Phone", "Lights").reminders as [PreshowSettings["reminders"][0], PreshowSettings["reminders"][0]];
  const all = settings("Water", "Phone", "Lights");

  it("go back where they were, whichever goes back first", () => {
    const order = all.reminders.map((r) => r.id);
    const neither = removeReminder(phone.id)(removeReminder(water.id)(all));
    expect(texts(putReminderBack(phone, order)(putReminderBack(water, order)(neither)))).toEqual(["Water", "Phone", "Lights"]);
    expect(texts(putReminderBack(water, order)(putReminderBack(phone, order)(neither)))).toEqual(["Water", "Phone", "Lights"]);
  });

  it("that have gone meanwhile stay gone", () => {
    const less = removeReminder(water.id)(all);
    expect(moveReminder(water.id, 1)(less)).toEqual(less);
    expect(renameReminder(water.id, "Tea")(less)).toEqual(less);
  });
});

describe("the list of microphones", () => {
  const labels = (...args: Parameters<typeof microphoneChoices>): string[] => microphoneChoices(...args).map((c) => c.label);
  it("has the chosen one by its own name, also when OBS no longer has it", () => {
    expect(labels("Old mic", "Mic/Aux", ["Mic/Aux"])).toEqual(["Mic/Aux (found in OBS)", "Old mic (not in OBS now)"]);
  });
});
