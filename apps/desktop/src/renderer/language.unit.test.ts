// S-02's Language in the windows: dates and times written in British or American English, through
// the one place that reads the setting (language.ts), and the clock's times with it.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { backupDateWords, backupListWhen } from "./app-pages/restore-format.js";
import { setClockStyle, timeOfDay, timeStyle } from "./clock.js";
import { dayWords } from "./giveaways/giveaways-format.js";
import { dateLocale, dayMonthWords, language, setDateLanguage, weekdayDate, weekdayDayMonthWords } from "./language.js";
import { longDate } from "./regulars/regulars-format.js";
import { dateWords } from "./rules/rule-words.js";

afterEach(() => {
  setDateLanguage("en-GB");
  setClockStyle("24h");
});

describe("dates and times in the chosen English", () => {
  it("start in British English", () => {
    expect(language()).toBe("en-GB");
    expect(dateLocale()).toBe("en-GB");
  });

  it("change the style a kept line is drawn by, with the language or the clock", () => {
    // Bug: a line kept with memo took only the clock, so it stayed in the old English until it changed.
    const styles = [timeStyle()];
    setDateLanguage("en-US");
    styles.push(timeStyle());
    setClockStyle("12h");
    styles.push(timeStyle());
    expect(new Set(styles).size).toBe(3);
    for (const file of ["chat/chat-view.tsx", "chat/chat-caught.tsx", "status/activity-panel.tsx", "modview-dash/mod-lines.tsx"]) {
      const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8");
      expect(source, file).toContain("memo(function");
      expect(source, file).toContain("clock: TimeStyle;");
    }
  });

  it("put the day and month in each one's order", () => {
    expect(dayMonthWords(23, "December")).toBe("23 December");
    expect(dayMonthWords(23, "December", 2026)).toBe("23 December 2026");
    expect(weekdayDayMonthWords("Wednesday", 23, "December", 2026)).toBe("Wednesday 23 December 2026");
    expect(weekdayDate(new Date(2026, 11, 23), { weekday: "long", day: "numeric", month: "long", year: "numeric" })).toBe("Wednesday 23 December 2026");
    setDateLanguage("en-US");
    expect(dayMonthWords(23, "December")).toBe("December 23");
    expect(dayMonthWords(23, "December", 2026)).toBe("December 23, 2026");
    expect(weekdayDayMonthWords("Wednesday", 23, "December", 2026)).toBe("Wednesday, December 23, 2026");
    expect(weekdayDate(new Date(2026, 11, 23), { weekday: "long", day: "numeric", month: "long", year: "numeric" })).toBe("Wednesday, December 23, 2026");
  });

  it("reach the pages' own formatters, both those that use Intl and those that build the words", () => {
    const at = new Date(2026, 11, 23, 21, 4).getTime();
    const now = new Date(2026, 11, 24, 12, 0).getTime();
    expect(longDate(at)).toBe("23 December 2026");
    expect(backupDateWords(new Date(at).toISOString())).toBe("23 December 2026, 21:04");
    expect(dayWords(at, now)).toBe("23 Dec");
    expect(dateWords("2027-01-31", now)).toBe("Sunday 31 January 2027");
    setDateLanguage("en-US");
    expect(longDate(at)).toBe("December 23, 2026");
    expect(backupDateWords(new Date(at).toISOString())).toBe("December 23, 2026, 21:04");
    expect(backupListWhen(new Date(new Date(2026, 11, 20, 22, 58).getTime()).toISOString(), now)).toBe("Sunday, December 20, 22:58");
    expect(dayWords(at, now)).toBe("Dec 23");
    expect(dateWords("2027-01-31", now)).toBe("Sunday, January 31, 2027");
  });

  it("write the clock's times in each one's words, and never 24:05 after midnight", () => {
    const evening = new Date(2026, 11, 23, 19, 2);
    const midnight = new Date(2026, 11, 23, 0, 5);
    setClockStyle("12h");
    expect(timeOfDay(evening)).toMatch(/^7:02\spm$/);
    setDateLanguage("en-US");
    expect(timeOfDay(evening)).toMatch(/^7:02\sPM$/);
    setClockStyle("24h");
    expect(timeOfDay(evening)).toBe("19:02");
    expect(timeOfDay(midnight)).toBe("00:05");
    setDateLanguage("en-GB");
    expect(timeOfDay(midnight)).toBe("00:05");
  });
});
