/**
 * Rules as the rule editor sees them (S-17, advanced view): the `rules.*` methods. The rule store
 * checks every rule and writes its errors as sentences a streamer can read, so they cross IPC as
 * they are:
 *
 * - not-found, invalid-rule, too-many, secret-in-rule, read-only and the import errors: `bad_request`;
 * - write-failed: `internal`, with the store's words.
 *
 * Changes need no topic of their own: the Core publishes `settings.changed` for the area "rules"
 * after every save.
 *
 * `rules.test` runs the rule as a test run: the overlay plays, a chat line goes to the chat log as a
 * test entry (Activity), and actions that reach Twitch or OBS do nothing (they say what they would
 * have done). It answers when the run ends, or after TEST_WAIT_MS with the checks only.
 *
 * `rules.runNow` (D-22 "Run now") plays a command or rule as the streamer's own press: the engine's
 * manual.fired, from the dashboard. Its checks are skipped, as for a deck button; in test mode the
 * engine runs it as a test.
 */
import { randomUUID } from "node:crypto";
import type { AppMethodHandlers, RuleSample, RuleTestResult, RuleView } from "@showsteward/protocol";
import { ruleWords, wordTakenMessage, type CommandWords } from "../commands/index.js";
import type { ActionRegistry, Engine, Rule, RuleInput, RuleStatsStore, RuleStore, RunReport } from "../engine/index.js";
import { CHANGED_SINCE_TEXT, commandTrigger, RULE_LIMITS, RULE_KINDS, RuleStoreError } from "../engine/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { Clock } from "../ports/index.js";
import { ruleSampleEvent, type SampleCatalogue } from "./sample.js";

export type RulesMethod =
  | "rules.list"
  | "rules.get"
  | "rules.save"
  | "rules.putBack"
  | "rules.remove"
  | "rules.setEnabled"
  | "rules.move"
  | "rules.test"
  | "rules.runNow"
  | "rules.export"
  | "rules.import"
  | "rules.catalogue";

/** The longest `rules.test` waits for the run to end (the contract's "two minutes"). */
export const TEST_WAIT_MS = 120_000;

export interface RulesHandlerDeps {
  rules: RuleStore;
  engine: Pick<Engine, "runRule" | "explain" | "offReason" | "whenDone" | "fire">;
  actions: Pick<ActionRegistry, "check" | "list">;
  stats?: Pick<RuleStatsStore, "get">;
  /** Every command word in use, so a rule doesn't take one that is (a built-in stands aside: S-12 asks). */
  words?: Pick<CommandWords, "taken">;
  /** The bus's catalogue: types and labels for triggers, examples for test runs. */
  catalogue: SampleCatalogue & { types(): readonly string[] };
  clock: Clock;
  newId?: () => string;
  /** Tests pass a short one. */
  testWaitMs?: number;
}

/** RuleStoreError messages are plain words with no secrets in them, so they cross IPC as they are. */
export function rulesIpcError(err: unknown): unknown {
  if (!(err instanceof RuleStoreError)) return err;
  return new IpcMethodError(err.code === "write-failed" ? "internal" : "bad_request", err.message);
}

async function call<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw rulesIpcError(err);
  }
}

const NO_STATS = { runs: 0, lastRunAt: null, lastBy: null, lastResult: null };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** What a window sent as a rule, as the store takes it. The store checks every field. */
function toInput(sent: Record<string, unknown>): RuleInput {
  const { id: _id, meta, ...rest } = sent;
  const input = { ...rest } as Record<string, unknown>;
  if (isObj(meta)) {
    const kept: Record<string, unknown> = {};
    for (const key of ["description", "group", "tags"]) if (key in meta) kept[key] = meta[key];
    input.meta = kept;
  }
  return input as unknown as RuleInput;
}

/** The command words in triggers a window sent, before the store has checked them. Anything odd is left for the store to refuse. */
function sentWords(triggers: unknown): string[] {
  const word = (v: unknown): string[] => (typeof v === "string" ? [v.trim().replace(/^!/, "").toLowerCase()] : []);
  return (Array.isArray(triggers) ? triggers : []).flatMap((t) => {
    const command = isObj(t) ? t.command : null;
    return isObj(command) ? [...word(command.name), ...(Array.isArray(command.aliases) ? command.aliases.flatMap(word) : [])] : [];
  });
}

function reportView(report: RunReport): NonNullable<RuleTestResult["report"]> {
  return {
    runId: report.runId,
    test: report.test,
    status: report.status,
    failures: report.failures.slice(0, RULE_LIMITS.maxActionNodes).map((f) => ({ path: clip(f.path, 400), action: f.action, reason: clip(f.reason, 600) })),
    actionsRun: report.actionsRun,
    startedAt: report.startedAt,
    endedAt: report.endedAt,
    steps: report.steps.slice(0, RULE_LIMITS.maxActionNodes * 2).map((s) => ({
      ...s,
      path: clip(s.path, 400),
      note: s.note === null ? null : clip(s.note, 600),
      reason: s.reason === null ? null : clip(s.reason, 600),
    })),
  };
}

export function createRulesHandlers(deps: RulesHandlerDeps): Pick<AppMethodHandlers, RulesMethod> {
  const newId = deps.newId ?? randomUUID;
  const waitMs = deps.testWaitMs ?? TEST_WAIT_MS;

  const view = (rule: Rule): RuleView => ({
    rule,
    stats: deps.stats?.get(rule.id) ?? NO_STATS,
    problems: deps.actions
      .check(rule.actions)
      .slice(0, RULE_LIMITS.maxActionNodes)
      .map((p) => ({ path: clip(p.path, 400), action: clip(p.action, 64), reason: clip(p.reason, 600) })),
  });

  const find = (id: string): Rule => {
    const rule = deps.rules.get(id);
    if (!rule) throw new RuleStoreError("not-found", "That rule no longer exists.");
    return rule;
  };

  /** The words a rule would take that it doesn't answer to now must be free. */
  const checkWords = (words: readonly string[], before: Rule | null): void => {
    const had = before?.enabled ? ruleWords(before) : [];
    const taken = deps.words?.taken(
      words.filter((w) => !had.includes(w)),
      { ...(before ? { except: { kind: "rule", id: before.id } } : {}), kinds: ["command", "rule", "counter", "wheel"] },
    );
    if (taken) throw new IpcMethodError("bad_request", wordTakenMessage(taken));
  };

  async function test(id: string, sample: RuleSample): Promise<RuleTestResult> {
    const rule = find(id);
    const built = ruleSampleEvent(rule, sample, deps.catalogue, { id: newId(), now: deps.clock.now().getTime() });
    if (!built.ok) return { fired: false, reason: built.reason, eventType: built.eventType, checks: [], report: null, message: built.reason };
    const event = built.event;
    // Switched off, or its command group is: say so before any check (a group's off is the answer, not "Only for mods").
    const off = deps.engine.offReason(rule.id);
    if (off) return { fired: false, reason: off, eventType: event.type, checks: [], report: null, message: clip(`It would not run: ${off}`, 600) };
    const checks = deps.engine.explain(rule.id, event, sample.live === undefined ? {} : { live: sample.live });
    const failed = checks.find((c) => !c.pass);
    if (failed) {
      const reason = failed.reason ?? "A check did not pass.";
      return { fired: false, reason, eventType: event.type, checks, report: null, message: clip(`It would not run: ${reason}`, 600) };
    }
    const outcome = deps.engine.runRule(rule.id, event, { test: true, now: true, ...(sample.live === undefined ? {} : { live: sample.live }) });
    if (!outcome.fired) return { fired: false, reason: outcome.reason, eventType: event.type, checks, report: null, message: clip(outcome.reason, 600) };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const report = await Promise.race([
      deps.engine.whenDone(outcome.runId),
      new Promise<"waiting">((resolve) => {
        timer = setTimeout(() => resolve("waiting"), waitMs);
        timer.unref?.();
      }),
    ]);
    clearTimeout(timer);
    if (report === "waiting") {
      return {
        fired: true,
        reason: null,
        eventType: event.type,
        checks,
        report: null,
        message: "It is still running. The rest shows in Activity as it happens.",
      };
    }
    if (!report) return { fired: false, reason: "It did not start.", eventType: event.type, checks, report: null, message: "It did not start." };
    const seconds = Math.max(0, (report.endedAt - report.startedAt) / 1000).toFixed(1);
    const message =
      report.status === "cancelled"
        ? "The test run was stopped."
        : report.failures.length > 0
          ? `Ran in ${seconds} seconds, but ${report.failures.length === 1 ? "one action" : `${report.failures.length} actions`} failed.`
          : `Ran in ${seconds} seconds.`;
    return { fired: true, reason: null, eventType: event.type, checks, report: reportView(report), message };
  }

  /** D-22: "!hype" for a command, the rule's name otherwise. */
  const runName = (rule: Rule): string => {
    const command = commandTrigger(rule);
    return command ? `!${command.name}` : rule.name;
  };

  function runNow(id: string): { ok: boolean; message: string } {
    const rule = find(id);
    const name = runName(rule);
    if (!rule.enabled) return { ok: false, message: clip(`${name} is switched off. Switch it on to run it.`, 600) };
    const fired = deps.engine.fire(rule.id, { from: "dashboard" });
    if (!fired.ok) return { ok: false, message: clip(`${name} did not run: ${fired.error}`, 600) };
    return { ok: true, message: clip(`Playing ${name}`, 600) };
  }

  return {
    "rules.list": ({ kind }) => call(() => ({ rules: deps.rules.list(kind).map(view) })),
    "rules.get": ({ id }) => call(() => view(find(id))),
    "rules.save": ({ rule, readAt, asNew }) =>
      call(async () => {
        // A new one saved before, and in use without the disk, is that rule by now.
        const id = typeof rule.id === "string" && rule.id ? rule.id : asNew !== undefined && deps.rules.get(asNew) ? asNew : null;
        const input = toInput(rule);
        const before = id ? deps.rules.get(id) : null;
        if (input.enabled ?? before?.enabled ?? true) checkWords("triggers" in input ? sentWords(input.triggers) : before ? ruleWords(before) : [], before);
        if (id) return view(await deps.rules.update(id, input, readAt));
        return view(asNew === undefined ? await deps.rules.add(input) : (await deps.rules.addMany([{ ...input, id: asNew }]))[0]!);
      }),
    "rules.putBack": ({ rules }) =>
      call(async () => {
        for (const { rule, readAt } of rules) {
          const before = find(rule.id);
          if (before.meta.updatedAt !== readAt) throw new RuleStoreError("changed-since", CHANGED_SINCE_TEXT);
          if (rule.enabled) checkWords(ruleWords(rule), before);
        }
        await deps.rules.updateMany(rules.map(({ rule }) => rule));
        return null;
      }),
    "rules.remove": ({ id }) => call(() => deps.rules.remove(id)).then(() => null),
    "rules.setEnabled": ({ id, enabled }) =>
      call(async () => {
        const before = deps.rules.get(id);
        if (enabled && before) checkWords(ruleWords(before), before);
        return view(await deps.rules.setEnabled(id, enabled));
      }),
    "rules.move": ({ id, toIndex }) => call(() => deps.rules.move(id, toIndex)).then(() => null),
    "rules.test": ({ id, sample }) => call(() => test(id, sample ?? {})),
    "rules.runNow": ({ id }) => call(() => runNow(id)),
    "rules.export": ({ ids }) =>
      call(() => {
        const text = deps.rules.exportRulesText(ids);
        return { text, count: deps.rules.exportRules(ids).rules.length };
      }),
    "rules.import": ({ text, mode }) =>
      call(() =>
        deps.rules.importRules(text, {
          ...(mode ? { mode } : {}),
          // Added beside the rules there are: a rule that is on may not take a word one of them answers to.
          ...(mode === "add" ? { check: (incoming) => checkWords(incoming.filter((r) => r.enabled).flatMap(ruleWords), null) } : {}),
        }),
      ),
    "rules.catalogue": () =>
      call(() => ({
        kinds: [...RULE_KINDS],
        actions: deps.actions
          .list()
          .slice(0, 200)
          .map((a) => ({ ...a, label: clip(a.label, 200) })),
        events: deps.catalogue
          .types()
          .slice(0, 500)
          .map((type) => ({ type, label: clip(deps.catalogue.label(type) ?? type, 200) })),
        limits: {
          maxRules: RULE_LIMITS.maxRules,
          maxTriggers: RULE_LIMITS.maxTriggers,
          maxConditions: RULE_LIMITS.maxConditions,
          maxActionNodes: RULE_LIMITS.maxActionNodes,
          maxWaitMs: RULE_LIMITS.maxWaitMs,
          maxCooldownSeconds: RULE_LIMITS.maxCooldownSeconds,
        },
      })),
  };
}
