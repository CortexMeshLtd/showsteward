import { Linter } from "eslint";
import { expect, it } from "vitest";
import rules from "./test-rules.mjs";

const found = (code) =>
  new Linter()
    .verify(code, [{ languageOptions: { ecmaVersion: 2024, sourceType: "module" }, plugins: { t: rules }, rules: { "t/no-real-waiting": "error" } }])
    .map((m) => m.messageId ?? m.message);

it.each([
  ["a page's own", "await page.waitForTimeout(500);", ["wait"]],
  ["a promise and a timer", "await new Promise((r) => setTimeout(r, 300));", ["wait"]],
  ["one that only calls it", "const sleep = (ms) => new Promise((done) => { setTimeout(() => done(1), ms); });", ["wait"]],
  ["Node's own", 'import { setTimeout as sleep } from "node:timers/promises";', ["wait"]],
  ["time measured", "expect(performance.now() - started).toBeLessThan(200);", ["elapsed"]],
  ["a loop until a time", "while (Date.now() < end) look();", ["elapsed"]],
  ["a press nobody could make", "await page.getByRole('button').click({ force: true });", ["force"]],
])("refuses %s", (_name, code, says) => expect(found(code)).toEqual(says));

it.each([
  ["a time in the past", "const at = Date.now() - 60_000; const old = Date.now() - DAY;"],
  ["a pretend clock's time", "vi.useFakeTimers(); expect(Date.now() - started).toBe(5_000);"],
  ["a turn of the event loop", 'import { setImmediate as breath } from "node:timers/promises";'],
  ["a timer that gives up", "const t = setTimeout(() => reject(new Error('too long')), 5_000);"],
  ["a promise that gives up", "await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('too long')), 5_000); heard = ok; });"],
  ["a folder removed", "rmSync(dir, { recursive: true, force: true });"],
])("lets through %s", (_name, code) => expect(found(code)).toEqual([]));
