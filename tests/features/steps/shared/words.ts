/** The words in curly brackets that every part's sentences can hold (tests/features/sentences.md). */
import { BOT, ME, PEOPLE, type Person } from "../../run/people.js";
import { shape, word } from "../../run/steps.js";

word<Person>("who", { ...PEOPLE, "my own account": ME, "my bot account": BOT });
word("switch", { on: true, off: false });

const SECONDS = { second: 1, minute: 60, hour: 3_600, day: 86_400, week: 604_800, year: 31_536_000 } as const;
/** "3 seconds", in milliseconds. */
export const msOf = (said: string): number => {
  const [count = "", unit = ""] = said.split(" ");
  return Number(count) * SECONDS[unit.replace(/s$/, "") as keyof typeof SECONDS] * 1_000;
};
shape("time", /\d+(?:\.\d+)? (?:second|minute|hour|day|week|year)s?/, msOf);
/** "3 hours, 12 minutes and 7 seconds", or as the clock in the top bar has it: "1:42" is an hour and 42 minutes. */
shape("duration", /\d+:\d\d|\d+ (?:second|minute|hour|day)s?(?:(?:, | and )\d+ (?:second|minute|hour)s?)*/, (said) => {
  const [hours, minutes] = said.split(":");
  if (minutes !== undefined) return msOf(`${hours} hours`) + msOf(`${minutes} minutes`);
  return said.split(/, | and /).reduce((all, part) => all + msOf(part), 0);
});
