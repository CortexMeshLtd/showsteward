// S-02's Language in the windows: dates and times written in British or American English, through
// the one place that reads the setting (language.ts), and the clock's times with it.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { whenWords } from "./app-pages/app-pages-format.js";
import { backupDateWords, backupListWhen } from "./app-pages/restore-format.js";
import { setClockStyle, timeStyle } from "./clock.js";
import { dayWords } from "./giveaways/giveaways-format.js";
import { weekdayDayMonthWords, weekdayDate, dayMonthWords, setDateLanguage } from "./language.js";
import { dateWords } from "./rules/rule-words.js";

afterEach(() => {
  setDateLanguage("en-GB");
  setClockStyle("24h");
});

describe("dates and times in the chosen English", () => {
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

  it("reach the pages' own formatters, both those that use Intl and those that build the words", () => {
    const at = new Date(2026, 11, 23, 21, 4).getTime();
    const now = new Date(2026, 11, 24, 12, 0).getTime();
    expect(backupDateWords(new Date(at).toISOString())).toBe("23 December 2026, 21:04");
    expect(dayWords(at, now)).toBe("23 Dec");
    expect(dateWords("2027-01-31", now)).toBe("Sunday 31 January 2027");
    setDateLanguage("en-US");
    expect(backupDateWords(new Date(at).toISOString())).toBe("December 23, 2026, 21:04");
    expect(backupListWhen(new Date(new Date(2026, 11, 20, 22, 58).getTime()).toISOString(), now)).toBe("Sunday, December 20, 22:58");
    expect(dayWords(at, now)).toBe("Dec 23");
    expect(whenWords(new Date(2025, 11, 15, 23, 12).getTime(), now)).toBe("Monday, December 15, 2025, 23:12");
    expect(dateWords("2027-01-31", now)).toBe("Sunday, January 31, 2027");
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
});
