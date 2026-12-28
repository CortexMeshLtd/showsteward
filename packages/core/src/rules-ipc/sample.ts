/**
 * The sample event for "Test this rule" (S-17): the event catalogue's example for one of the rule's
 * triggers, with the window's sample values put in and the trigger's own options (command name,
 * reward, timer) filled so the trigger matches. Checked against the catalogue, so a test is always
 * an event that could really arrive.
 */
import { withoutEnds, type Result, type RuleSample, type StreamEvent, type Trigger } from "@showsteward/protocol";
import type { Rule } from "../engine/index.js";

/** The `source` of every sample event, so logs and Activity can tell it from a real one. */
export const RULE_SAMPLE_SOURCE = "test";

export interface SampleCatalogue {
  example(type: string): Result<unknown>;
  check(type: string, payload: unknown): Result<unknown>;
  label(type: string): string | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** A Twitch-like login from a display name: "Mossy Owl" -> "mossy_owl". */
function loginOf(name: string): string {
  const login = withoutEnds(name.toLowerCase().replace(/[^a-z0-9_]+/g, "_"), "_").slice(0, 25);
  return login || "sample_viewer";
}

function applySample(payload: Obj, sample: RuleSample): void {
  const user = sample.user?.trim();
  if (user) {
    if (isObj(payload.user)) payload.user = { ...payload.user, displayName: user.slice(0, 64), login: loginOf(user) };
    if (typeof payload.donorName === "string") payload.donorName = user.slice(0, 100);
  }
  if (sample.amount !== undefined) {
    const whole = Math.max(1, Math.round(sample.amount));
    for (const key of ["bits", "count", "viewers"]) if (typeof payload[key] === "number") payload[key] = whole;
    if (isObj(payload.amount)) payload.amount = { ...payload.amount, value: Math.round(sample.amount * 100) / 100 };
  }
  if (sample.currency && isObj(payload.amount)) payload.amount = { ...payload.amount, currency: sample.currency };
  if (sample.message !== undefined) {
    if (typeof payload.message === "string") payload.message = sample.message.slice(0, 1000);
    else if (typeof payload.text === "string") payload.text = sample.message.slice(0, 500);
    else if (typeof payload.input === "string") payload.input = sample.message.slice(0, 500);
  }
}

function applyTrigger(payload: Obj, trigger: Trigger, rule: Pick<Rule, "id">, sample: RuleSample): void {
  if (trigger.command) {
    payload.command = trigger.command.name;
    const argsText = (sample.input ?? "").trim().slice(0, 500);
    payload.argsText = argsText;
    payload.args = argsText ? argsText.split(/\s+/).slice(0, 50) : [];
  }
  if (trigger.reward?.id && isObj(payload.reward)) payload.reward = { ...payload.reward, id: trigger.reward.id };
  if (trigger.timer) payload.timerId = rule.id;
  if (trigger.from) payload.provider = trigger.from;
  if (trigger.before !== undefined) payload.before = trigger.before;
  if (trigger.event === "manual.fired") payload.ruleId = rule.id;
  // The running order's events (decision record 55): the show and part the trigger names, so the rule matches its sample.
  if (trigger.show && isObj(payload.show)) payload.show = { ...payload.show, id: trigger.show };
  if (trigger.part && isObj(payload.part)) payload.part = { ...payload.part, id: trigger.part };
}

/** The sample event, or why there is none in plain words. */
export function ruleSampleEvent(
  rule: Pick<Rule, "id" | "triggers">,
  sample: RuleSample,
  catalogue: SampleCatalogue,
  ids: { id: string; now: number },
): { ok: true; event: StreamEvent } | { ok: false; eventType: string; reason: string } {
  const index = sample.trigger ?? 0;
  const trigger = rule.triggers[index];
  if (!trigger) return { ok: false, eventType: "", reason: `This rule has no trigger ${index + 1}.` };
  const label = catalogue.label(trigger.event) ?? trigger.event;
  const example = catalogue.example(trigger.event);
  if (!example.ok || !isObj(example.value)) {
    return { ok: false, eventType: trigger.event, reason: `There is no sample for "${label}" yet, so this rule cannot be tested.` };
  }
  const payload = example.value;
  applySample(payload, sample);
  applyTrigger(payload, trigger, rule, sample);
  const checked = catalogue.check(trigger.event, payload);
  if (!checked.ok)
    return { ok: false, eventType: trigger.event, reason: "Those sample values do not make an event that could arrive. Check them and try again." };
  return { ok: true, event: { id: ids.id, type: trigger.event, timestamp: ids.now, source: RULE_SAMPLE_SOURCE, payload: checked.value } };
}
