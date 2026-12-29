/**
 * The starter alerts (roadmap 6.5; mock-up S-09): one alert per type S-09 lists, each playing what
 * the theme on stream has for it (decision 92), so a new streamer sees follows, subs, resubs, gifts, cheers, raids, payments
 * from donors and channel point redemptions on the overlay with no setup. Hype Train starts off (S-09); turned
 * on, it plays when a Hype Train begins, goes up a level and ends.
 *
 * They are the alerts module's own rules (../alerts, compile.ts), so the Alerts screens can edit
 * them, and ordinary rules in the engine's shape: the streamer can edit, turn off or delete them.
 * Ids are fixed so an install can tell which ones it already offered (area.ts).
 */
import { ALERT_TYPES, type AnyAlertKey } from "@showsteward/protocol";
import { alertRuleInput, BUILT_IN_ALERT_IDS, checkAlert, defaultAlert } from "../alerts/index.js";
import { parseRule, type Rule } from "../engine/index.js";

/** The tag every starter alert has, so the rule editor can tell them apart. */
export const STARTER_TAG = "starter";

/** The starter alerts' ids, by alert type. */
export const STARTER_ALERT_IDS: Readonly<Record<AnyAlertKey, string>> = BUILT_IN_ALERT_IDS;

/**
 * The starter alerts in the engine's normal form, stamped with `now` (milliseconds since the Unix
 * epoch), in S-09's order. Each goes through the engine's own parser, so a starter can never be a
 * rule the rule store would refuse.
 */
export function starterRules(now: number): Rule[] {
  return ALERT_TYPES.map((info) => starterRule(info.key, now));
}

function starterRule(type: AnyAlertKey, now: number): Rule {
  const id = BUILT_IN_ALERT_IDS[type];
  const alert = defaultAlert(type, id);
  const input = alertRuleInput(checkAlert(alert));
  const meta = {
    description: input.meta?.description ?? "",
    group: input.meta?.group ?? null,
    tags: [...(input.meta?.tags ?? []), STARTER_TAG],
    createdAt: now,
    updatedAt: now,
  };
  return parseRule({ ...input, id, meta }, `starter alert ${id}`, now);
}
