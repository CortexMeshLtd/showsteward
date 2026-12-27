/**
 * Starter alerts out of the box (roadmap 6.5) and the "test alert" button.
 *
 * install(): adds the starter alerts the first time, and any new starter alert a later version
 * ships. Never overwrites, re-adds or duplicates: each starter id is offered once (area.ts), and a
 * starter is not added when the streamer already has an overlay alert for that event (an imported
 * V1 pack, say), so nothing alerts twice. Membership, Shop order and Commission (decision record 51) come in straight after the
 * Donation alert, as S-09 lists them, and look like the alerts the streamer already has: the
 * Donation animation of the set their Donation alert plays, or the animation of their own it plays.
 *
 * testAlert(kind): runs the streamer's own alert rules for that event against the catalogue's
 * sample event, as a test run (task 5.5), so the alert shows on the overlay with its "Test" tag.
 * It goes through the engine and the queues like a real event. Nothing reaches Twitch or OBS: in a
 * test run those actions only say what they would have done, and a chat line goes to the chat log
 * as a test entry. The sample is never published on the bus, so no other rule (a chat thank-you, a
 * scene switch) sees it.
 */
import { randomUUID } from "node:crypto";
import {
  ALERT_TYPES,
  DONATION_EVENTS,
  DONOR_ALERT_KEYS,
  eventCatalogue,
  setAnimationFor,
  TEST_ALERT_KINDS,
  type AnyAlertKey,
  type StreamEvent,
  type TestAlertKind,
} from "@showsteward/protocol";
import { builtInCatalogue, firstAnimationIn, type AlertCatalogue } from "../alerts/index.js";
import {
  actionNamesIn,
  evaluateConditions,
  rulesArea,
  triggerMatches,
  RULE_SET_FORMAT,
  RULES_SCHEMA_VERSION,
  type Condition,
  type Engine,
  type Rule,
  type RuleSetDocument,
  type RuleStore,
} from "../engine/index.js";
import { ANIMATION_ACTION_NAME, findAnimation } from "../overlay/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { starterRulesArea } from "./area.js";
import { STARTER_ALERT_IDS, starterRule, starterRules } from "./rules.js";

export { TEST_ALERT_KINDS, type TestAlertKind };

/** The event each test kind simulates. "gift" is several subs at once, the usual gift. */
export const TEST_ALERT_EVENTS: Readonly<Record<TestAlertKind, string>> = {
  follow: "twitch.follow",
  sub: "twitch.sub",
  resub: "twitch.resub",
  gift: "twitch.gift.batch",
  "gift-single": "twitch.gift.single",
  cheer: "twitch.cheer",
  raid: "twitch.raid",
  ...DONATION_EVENTS,
};

const KIND_WORDS: Readonly<Record<TestAlertKind, string>> = {
  follow: "new followers",
  sub: "new subscribers",
  resub: "resubscriptions",
  gift: "gifted subs",
  "gift-single": "a single gifted sub",
  cheer: "cheers",
  raid: "raids",
  donation: "donations",
  membership: "memberships",
  "shop-order": "shop orders",
  commission: "commissions",
  "chat-gift": "gifts to chat",
};

/** The `source` of every sample event, so logs and the activity view can tell it from a real one. */
export const TEST_EVENT_SOURCE = "test";

export function isTestAlertKind(value: unknown): value is TestAlertKind {
  return typeof value === "string" && (TEST_ALERT_KINDS as readonly string[]).includes(value);
}

export interface StarterInstallResult {
  /** Starter alerts added this time. */
  added: string[];
  /** Starter rules offered this time but not added, and why. */
  skipped: { id: string; reason: string }[];
  /** Why nothing could be saved (rules saved by a newer ShowSteward, a full disk). Null when all went well. */
  problem: string | null;
}

export interface TestAlertResult {
  kind: TestAlertKind;
  /** The sample event's id. */
  eventId: string;
  /** Rules that were played as a test. */
  played: { ruleId: string; name: string }[];
  /** Alert rules for this event that were not played, and why. */
  skipped: { ruleId: string; name: string; reason: string }[];
  /** One plain sentence for the window. */
  message: string;
}

export interface StarterRulesDeps {
  /** Open, with `starterRulesArea` registered. */
  settings: Settings;
  rules: Pick<RuleStore, "list" | "importRules">;
  engine: Pick<Engine, "runRule">;
  clock: Clock;
  logger: Logger;
  /** Where the streamer's own animations are found. Default: the built-in ones only. */
  catalogue?: AlertCatalogue;
  /** Sample event ids. Default: random UUIDs. */
  newId?: () => string;
}

export interface StarterRules {
  /** Adds starter rules not yet offered. Safe to call on every start; never throws. */
  install(): Promise<StarterInstallResult>;
  /** The sample event for a test kind, marked with the "test" source. */
  sampleEvent(kind: TestAlertKind): StreamEvent;
  /** Plays the alert rules for this kind of event as a test, on the overlay only. */
  testAlert(kind: TestAlertKind): TestAlertResult;
}

/** True when a rule shows an overlay alert. */
export function showsAlert(rule: Rule): boolean {
  return rule.kind === "alert" && actionNamesIn(rule.actions).includes(ANIMATION_ACTION_NAME);
}

/** True when a rule shows an overlay alert for any of these event types. */
function alertsOn(rule: Rule, eventTypes: readonly string[]): boolean {
  return rule.triggers.some((t) => eventTypes.includes(t.event)) && showsAlert(rule);
}

const donorAlert = (id: string): AnyAlertKey | undefined => DONOR_ALERT_KEYS.find((key) => STARTER_ALERT_IDS[key] === id);

/**
 * The animation a new Membership, Shop order or Commission alert starts with: the set's Donation
 * animation, for the set the streamer's Donation alert plays (or, failing that, their other alerts).
 * A Donation alert playing one of the streamer's own animations lends it as it is.
 */
export function donorAlertAnimation(type: AnyAlertKey, rules: readonly Rule[], catalogue: AlertCatalogue = builtInCatalogue): string | null {
  const alerts = rules.filter((r) => r.kind === "alert");
  const donation = alerts.find((r) => r.id === STARTER_ALERT_IDS.donation);
  for (const rule of donation ? [donation, ...alerts] : alerts) {
    const id = firstAnimationIn(rule.actions, catalogue);
    const entry = id === null ? undefined : findAnimation(id, catalogue)?.entry;
    if (entry && rule === donation && !catalogue.animations(entry.id)) return entry.id;
    const same = entry?.set && catalogue.animations(entry.id) ? setAnimationFor(entry.set, type) : undefined;
    if (same) return same.id;
  }
  return null;
}

/**
 * The conditions a sample can be judged by: who, how much, which text, which payload value.
 * Live, cooldown and chat activity depend on the moment, not the event, so a test ignores them
 * (an "any" or "not" that leans on one is ignored whole).
 */
export function eventConditions(conditions: readonly Condition[]): Condition[] {
  const keep = (c: Condition): Condition | null => {
    switch (c.kind) {
      case "live":
      case "cooldown":
      case "chatActivity":
        return null;
      case "all": {
        const inner = c.conditions.map(keep);
        return inner.every((x) => x === null) ? null : { kind: "all", conditions: inner.filter((x): x is Condition => x !== null) };
      }
      case "any": {
        const inner = c.conditions.map(keep);
        return inner.some((x) => x === null) ? null : { kind: "any", conditions: inner as Condition[] };
      }
      case "not": {
        const inner = keep(c.condition);
        return inner === null ? null : { kind: "not", condition: inner };
      }
      default:
        return c;
    }
  };
  return conditions.map(keep).filter((c): c is Condition => c !== null);
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createStarterRules(deps: StarterRulesDeps): StarterRules {
  const log = deps.logger.child("starter-rules");
  const newId = deps.newId ?? randomUUID;
  const now = (): number => deps.clock.now().getTime();
  let installing: Promise<StarterInstallResult> | null = null;

  async function installOnce(): Promise<StarterInstallResult> {
    const result: StarterInstallResult = { added: [], skipped: [], problem: null };
    // Its record cannot be read or written here, so nothing offered could be remembered: add nothing.
    if (deps.settings.status(starterRulesArea).state === "too-new") {
      result.problem = "Your starter alert records were saved by a newer ShowSteward, so no starter alerts were added. Update ShowSteward to get any new ones.";
      log.warn("starter alerts were not installed", { reason: "starter-rules settings are from a newer version" });
      return result;
    }
    // The same while either file can't be read: what is there isn't known yet, so the next start does it.
    if ([starterRulesArea, rulesArea].some((area) => deps.settings.status(area).state === "unreadable")) {
      result.problem = "ShowSteward couldn't read your rules yet, so no starter alerts were added. It looks again the next time it starts.";
      log.warn("starter alerts were not installed", { reason: "a settings file could not be read" });
      return result;
    }
    const offered = new Set(deps.settings.get(starterRulesArea).offered);
    const next: Rule[] = [...deps.rules.list()];
    const newlyOffered: string[] = [];

    for (const starter of starterRules(now())) {
      if (offered.has(starter.id)) continue;
      const donor = donorAlert(starter.id);
      const animation = donor ? donorAlertAnimation(donor, next, deps.catalogue) : null;
      const rule = donor && animation ? starterRule(donor, now(), animation, deps.catalogue) : starter;
      const type = ALERT_TYPES.find((t) => STARTER_ALERT_IDS[t.key] === rule.id);
      const events = type ? type.events : rule.triggers.map((t) => t.event);
      newlyOffered.push(rule.id);
      if (next.some((r) => r.id === rule.id)) {
        result.skipped.push({ id: rule.id, reason: "A rule with this id is already there." });
        continue;
      }
      if (next.some((r) => alertsOn(r, events))) {
        result.skipped.push({ id: rule.id, reason: "You already have an overlay alert for this event." });
      } else {
        // After the Donation alert and the ones that follow it; at the end without any.
        const before = donor ? next.findLastIndex((r) => r.id === STARTER_ALERT_IDS.donation || donorAlert(r.id) !== undefined) : -1;
        next.splice(before === -1 ? next.length : before + 1, 0, rule);
        result.added.push(rule.id);
      }
    }
    if (newlyOffered.length === 0) return result;

    try {
      if (result.added.length > 0) {
        const doc: RuleSetDocument = { format: RULE_SET_FORMAT, schemaVersion: RULES_SCHEMA_VERSION, exportedAt: new Date(now()).toISOString(), rules: next };
        // One all-or-nothing write of the whole list, so each alert has its place.
        await deps.rules.importRules(JSON.stringify(doc), { mode: "replace" });
      }
      // Recorded after the rules are saved: a crash in between leaves them in place, and the next
      // install sees their ids and only records them.
      await deps.settings.set(starterRulesArea, { offered: [...new Set([...offered, ...newlyOffered])] });
    } catch (err) {
      result.problem = messageOf(err);
      log.warn("starter alerts were not installed", { reason: result.problem });
      return result;
    }
    log.info("starter alerts offered", { added: result.added, skipped: result.skipped.map((s) => s.id) });
    return result;
  }
  function sampleEvent(kind: TestAlertKind): StreamEvent {
    const type = TEST_ALERT_EVENTS[kind];
    const example = eventCatalogue.example(type);
    if (!example.ok) throw new Error(`There is no sample for ${KIND_WORDS[kind]}.`);
    return { id: newId(), type, timestamp: now(), source: TEST_EVENT_SOURCE, payload: example.value };
  }

  function testAlert(kind: TestAlertKind): TestAlertResult {
    if (!isTestAlertKind(kind)) throw new Error(`"${String(kind).slice(0, 32)}" is not an alert that can be tested.`);
    const event = sampleEvent(kind);
    const played: TestAlertResult["played"] = [];
    const skipped: TestAlertResult["skipped"] = [];
    const at = now();
    for (const rule of deps.rules.list()) {
      if (!triggerMatches(rule, event) || !showsAlert(rule)) continue;
      const skip = (reason: string) => skipped.push({ ruleId: rule.id, name: rule.name, reason });
      if (!rule.enabled) {
        skip("This alert is turned off.");
        continue;
      }
      const check = evaluateConditions(eventConditions(rule.conditions), {
        event,
        ruleId: rule.id,
        now: at,
        state: { live: null, chatTimes: [], cooldowns: new Map(), lastRunAt: null, startedAt: at },
      });
      if (!check.pass) {
        skip(`The sample does not meet this alert's conditions: ${check.reason}`);
        continue;
      }
      const outcome = deps.engine.runRule(rule.id, event, { test: true });
      if (outcome.fired) played.push({ ruleId: rule.id, name: rule.name });
      else skip(outcome.reason);
    }
    const message =
      played.length > 1
        ? `${played.length} test alerts sent to the overlay.`
        : played.length === 1
          ? "Test alert sent to the overlay."
          : skipped[0]
            ? `No test alert was shown. ${skipped[0].reason}`
            : `There is no overlay alert for ${KIND_WORDS[kind]} yet, so there was nothing to test.`;
    log.info("test alert", { kind, played: played.map((p) => p.ruleId), skipped: skipped.map((s) => s.ruleId) });
    return { kind, eventId: event.id, played, skipped, message };
  }

  return {
    install() {
      installing ??= installOnce().finally(() => {
        installing = null;
      });
      return installing;
    },
    sampleEvent,
    testAlert,
  };
}
