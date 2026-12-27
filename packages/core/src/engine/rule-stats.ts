/**
 * How often each rule ran and who started it last (S-13 "Used 1,204 times. Last used by
 * tin_can_tom at 20:43.", S-16 "ran 4 times", S-17 "Ran 4 times. Last run: Tuesday at 21:14"),
 * kept in the `rule-stats` settings area. Test runs are not counted.
 *
 * Counting happens in memory at once; saving waits a few seconds so a busy chat does not write
 * the file on every command. Stats of rules that no longer exist are dropped on the next save. A
 * save that failed is tried again. When the area is replaced (a restored backup, an imported
 * set-up), what it holds is what counts from then on.
 */
import type { Clock, Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";
import type { RunReport, RunStatus } from "./actions.js";
import type { RuleStatsPort } from "./engine.js";
import { isRuleId } from "./rules.js";

export interface RuleStats {
  runs: number;
  lastRunAt: number | null;
  lastBy: string | null;
  lastResult: { status: RunStatus; actionsRun: number; failures: number } | null;
}

export interface RuleStatsSettings {
  rules: Record<string, RuleStats>;
}

const STATUSES: readonly RunStatus[] = ["completed", "completed-with-failures", "cancelled"];
const MAX_ENTRIES = 1000;
/** How long counting waits before it saves. */
export const STATS_SAVE_DELAY_MS = 10_000;

const EMPTY: RuleStats = { runs: 0, lastRunAt: null, lastBy: null, lastResult: null };

function count(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function parseStats(value: unknown): RuleStats {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ...EMPTY };
  const s = value as Record<string, unknown>;
  const r = s.lastResult;
  let lastResult: RuleStats["lastResult"] = null;
  if (typeof r === "object" && r !== null && !Array.isArray(r)) {
    const o = r as Record<string, unknown>;
    if (STATUSES.includes(o.status as RunStatus)) lastResult = { status: o.status as RunStatus, actionsRun: count(o.actionsRun), failures: count(o.failures) };
  }
  return {
    runs: count(s.runs),
    lastRunAt: typeof s.lastRunAt === "number" && Number.isInteger(s.lastRunAt) && s.lastRunAt >= 0 ? s.lastRunAt : null,
    lastBy: typeof s.lastBy === "string" ? s.lastBy.slice(0, 64) : null,
    lastResult,
  };
}

/** The `rule-stats` settings area. Registered with the Core's other areas in app/areas.ts. */
export const ruleStatsArea = defineArea<RuleStatsSettings>({
  name: "rule-stats",
  version: 1,
  defaults: { rules: {} },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("rule stats must be an object");
    const raw = (data as { rules?: unknown }).rules ?? {};
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("rules must be an object");
    const rules: Record<string, RuleStats> = {};
    for (const [id, value] of Object.entries(raw).slice(0, MAX_ENTRIES)) if (isRuleId(id)) rules[id] = parseStats(value);
    return { rules };
  },
  forExport: ({ rules }) => ({ rules: Object.fromEntries(Object.entries(rules).map(([id, stats]) => [id, { ...stats, lastBy: null }])) }),
});

export interface RuleStatsStore extends RuleStatsPort {
  get(ruleId: string): RuleStats;
  /** Saves now what is counted so far. */
  flush(): Promise<void>;
  /** Called after counting changes (not on every save). */
  subscribe(listener: (ruleId: string) => void): () => void;
  stop(): Promise<void>;
}

export interface RuleStatsDeps {
  settings: Settings;
  /** Which rules exist, so stats of removed rules are dropped. */
  ruleIds: () => readonly string[];
  clock: Clock;
  logger: Logger;
  /** Default: setTimeout. */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

export function createRuleStats(deps: RuleStatsDeps): RuleStatsStore {
  const log = deps.logger.child("rule-stats");
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      return () => clearTimeout(t);
    });
  let memory: Record<string, RuleStats> | null = null;
  let cancelSave: (() => void) | null = null;
  let dirty = false;
  let writing = false;
  let stopped = false;
  let unsubscribe: (() => void) | null = null;
  const listeners = new Set<(ruleId: string) => void>();

  /** Settings open after the Core is built, so the counts are read (and watched) on first use. */
  function all(): Record<string, RuleStats> {
    unsubscribe ??= deps.settings.subscribe(ruleStatsArea, () => {
      if (writing) return;
      memory = null;
      dirty = false;
      cancelSave?.();
      cancelSave = null;
    });
    return (memory ??= { ...deps.settings.get(ruleStatsArea).rules });
  }

  async function save(): Promise<void> {
    cancelSave?.();
    cancelSave = null;
    if (!memory || !dirty) return;
    const keep = new Set(deps.ruleIds());
    const rules: Record<string, RuleStats> = {};
    for (const [id, stats] of Object.entries(memory)) if (keep.has(id)) rules[id] = stats;
    memory = rules;
    dirty = false;
    writing = true;
    const saving = deps.settings.set(ruleStatsArea, { rules });
    writing = false;
    await saving.catch((err: unknown) => {
      log.warn("could not save rule stats; trying again", { error: err instanceof Error ? err.message : String(err) });
      dirty = true;
      if (!stopped) saveSoon();
    });
  }

  const saveSoon = (): void => {
    cancelSave ??= setTimer(() => void save(), STATS_SAVE_DELAY_MS);
  };

  function changed(ruleId: string): void {
    dirty = true;
    saveSoon();
    for (const listener of [...listeners]) {
      try {
        listener(ruleId);
      } catch (err) {
        log.warn("a rule stats subscriber failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  return {
    get: (ruleId) => ({ ...(all()[ruleId] ?? EMPTY) }),
    runs: (ruleId) => all()[ruleId]?.runs ?? 0,
    started(ruleId, at, by) {
      const stats = all();
      const current = stats[ruleId] ?? EMPTY;
      stats[ruleId] = { ...current, runs: current.runs + 1, lastRunAt: at, lastBy: by };
      changed(ruleId);
    },
    finished(ruleId, report: RunReport) {
      const stats = all();
      const current = stats[ruleId];
      if (!current) return;
      stats[ruleId] = { ...current, lastResult: { status: report.status, actionsRun: report.actionsRun, failures: report.failures.length } };
      changed(ruleId);
    },
    flush: save,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async stop() {
      stopped = true;
      await save();
      unsubscribe?.();
      unsubscribe = null;
      listeners.clear();
    },
  };
}
