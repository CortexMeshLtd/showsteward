/**
 * Alerts (mock-ups S-09, S-10, S-11): alert rules read and written through the alert editor's form,
 * with variations by amount, tests and previews. The IPC side is ../alerts-ipc.
 */
export {
  createAlerts,
  rangeWords,
  switchAnimation,
  type Alerts,
  type AlertsDeps,
  type AlertSoundFiles,
  type AlertTestResult,
  type ForgottenAnimationChange,
  type OwnAlertSets,
  type UseSetResult,
} from "./alerts.js";
export {
  ALERT_TAG,
  alertRuleInput,
  alertRuleParts,
  AlertsError,
  ALERTS_GROUP,
  alertTypeOf,
  alertTypeTag,
  animationEntry as alertAnimationEntry,
  BUILT_IN_ALERT_IDS,
  builtInCatalogue,
  checkAlert,
  DEFAULT_ALERT_CURRENCY,
  DEFAULT_ALERT_VOLUME,
  defaultAlert,
  firstAnimationIn,
  readAlert,
  numberVariations,
  typeInfo,
  VARIATION_FIELDS,
  type AlertCatalogue,
} from "./compile.js";
export { ALERT_SAMPLE_SOURCE, alertSampleEvent } from "./samples.js";
