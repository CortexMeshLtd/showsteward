/**
 * Diagnostics (task 1.7): the real Logger, redaction, rotating log files, an in-memory ring of
 * recent entries, a health registry and the support bundle. The redaction rule list is in
 * redact.ts; review it there.
 */
export {
  createDiagnostics,
  type AppInfo,
  type Diagnostics,
  type DiagnosticsDeps,
  type LogEntry,
  type LogLevel,
  type SupportBundle,
  type SupportBundleInput,
} from "./diagnostics.js";
export { createRedactor, REDACTION_RULES, type Redactor } from "./redact.js";
export type { HealthCheck, HealthFixCode, HealthOff, HealthReport, HealthState, HealthStatus } from "./health.js";
export type { LogStorage } from "./storage.js";
export type { BundleManifest, BundleSection } from "./bundle.js";
