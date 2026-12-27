/**
 * Starter alerts (roadmap 6.5, alerts part; S-09): one Marquee alert per alert type on the overlay
 * with no setup, installed once and then the streamer's own, plus the older per-event "test alert" buttons.
 */
export { starterRulesArea, type StarterRulesSettings } from "./area.js";
export { STARTER_ALERT_IDS, STARTER_TAG, starterRules } from "./rules.js";
export {
  createStarterRules,
  eventConditions,
  isTestAlertKind,
  showsAlert,
  TEST_ALERT_EVENTS,
  TEST_ALERT_KINDS,
  TEST_EVENT_SOURCE,
  type StarterInstallResult,
  type StarterRules,
  type StarterRulesDeps,
  type TestAlertKind,
  type TestAlertResult,
} from "./starter-rules.js";
