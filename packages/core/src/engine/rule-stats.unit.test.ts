/** Rule counts: a save that failed is tried again, and counts brought back from a backup or an import are the ones that count. */
import { expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createRuleStats, ruleStatsArea } from "./rule-stats.js";

const ID = "11111111-1111-4111-8111-111111111111";
const clock = { now: () => new Date(1_000) };

it("tries a failed save again, and drops its own counts when the area is replaced", async () => {
  const settings = createSettings({ root: "/data/settings", areas: [ruleStatsArea], fs: createMemoryFileSystem(), clock, logger: silentLogger });
  await settings.open();
  let refuse = true;
  const timers: (() => void)[] = [];
  const stats = createRuleStats({
    settings: { ...settings, set: (area, value) => (refuse ? Promise.reject(new Error("locked")) : settings.set(area, value)) },
    ruleIds: () => [ID],
    clock,
    logger: silentLogger,
    setTimer: (fn) => {
      timers.push(fn);
      return () => undefined;
    },
  });
  stats.started(ID, 1, "tin_can_tom");
  await stats.flush();
  expect(settings.get(ruleStatsArea).rules[ID]).toBeUndefined();
  refuse = false;
  timers.at(-1)!();
  await settings.flush();
  expect(settings.get(ruleStatsArea).rules[ID]?.runs).toBe(1);

  const imported = { runs: 1204, lastRunAt: 5, lastBy: null, lastResult: null };
  await settings.set(ruleStatsArea, { rules: { [ID]: imported } });
  expect(stats.runs(ID)).toBe(1204);
  stats.started(ID, 2, null);
  await stats.stop();
  expect(settings.get(ruleStatsArea).rules[ID]?.runs).toBe(1205);
});
