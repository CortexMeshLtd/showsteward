import type { HealthReport } from "./health.js";
import { REDACTION_RULES, type Redactor } from "./redact.js";

export const BUNDLE_FORMAT = "showsteward-support-bundle";
export const BUNDLE_FORMAT_VERSION = 1;

export interface BundleSection {
  section: "app" | "system" | "health" | "settings" | "logs" | "window-logs" | "extra";
  description: string;
  /** Entries in the section, where counting makes sense. */
  count?: number;
}

export interface BundleManifest {
  format: typeof BUNDLE_FORMAT;
  formatVersion: number;
  product: string;
  createdAt: string;
  /** Shown first in the file, for the person deciding whether to send it. */
  readMe: string;
  contents: BundleSection[];
  /** Where the logs came from: the log files on disk, or memory when files could not be read. */
  logSource: "files" | "memory";
  redaction: { rules: { id: string; description: string }[]; runtimeSecretsRegistered: number };
}

export interface BuildBundleInput {
  now: Date;
  productName: string;
  app: Record<string, unknown>;
  system: Record<string, unknown>;
  health: HealthReport[];
  settingsSnapshot: unknown;
  extra: Record<string, unknown> | undefined;
  /** Log lines as stored (JSON text) or entries already in memory. */
  logs: readonly (string | object)[];
  logSource: "files" | "memory";
  /** The window process's log lines as stored (JSON text), oldest first: errors nobody caught there. */
  windowLogs?: readonly string[];
  redactor: Redactor;
}

export interface BuiltBundle {
  fileName: string;
  content: string;
  manifest: BundleManifest;
}

const stamp = (d: Date): string =>
  d
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/[-:]/g, "")
    .replace("T", "-")
    .replace("Z", "");

/**
 * One JSON file, pretty-printed so it opens readably in Notepad. Everything is redacted again here
 * (logs read back from older files, the settings snapshot, extra), then the serialised text gets a
 * last pass for runtime secrets in any escaped form.
 */
export function buildSupportBundle(input: BuildBundleInput): BuiltBundle {
  const { redactor } = input;
  const parse = (line: string | object): unknown => {
    if (typeof line !== "string") return line;
    try {
      return JSON.parse(line) as unknown;
    } catch {
      return { unparsed: line };
    }
  };
  const logs = input.logs.map(parse);
  const windowLogs = (input.windowLogs ?? []).map(parse);

  const manifest: BundleManifest = {
    format: BUNDLE_FORMAT,
    formatVersion: BUNDLE_FORMAT_VERSION,
    product: input.productName,
    createdAt: input.now.toISOString(),
    readMe:
      `This is a ${input.productName} support bundle. It is plain text: read it before you send it. ` +
      "Tokens, passwords, keys, email addresses, postal addresses, phone numbers and your Windows user name have been removed. " +
      "Your viewers' points, quotes, your regulars and your notes on them, and the lists of who followed, subscribed, gave or chatted are left out. " +
      "Chat messages, donor names and donation messages that were logged are still in it.",
    contents: [
      { section: "app", description: "App name, version and build" },
      { section: "system", description: "Operating system, CPU count, memory, Node/Electron versions. No computer or user name" },
      { section: "health", description: "Each module's current health", count: input.health.length },
      { section: "settings", description: "Settings at the time of the bundle, secrets removed" },
      {
        section: "logs",
        description: `Recent log entries, oldest first (from ${input.logSource === "files" ? "the log files" : "memory"})`,
        count: logs.length,
      },
      {
        section: "window-logs",
        description: "Errors nobody caught in ShowSteward's windows, oldest first (from the windows' own log files)",
        count: windowLogs.length,
      },
      ...(input.extra ? [{ section: "extra" as const, description: "Extra details added by the app when the bundle was made" }] : []),
    ],
    logSource: input.logSource,
    redaction: { rules: REDACTION_RULES.map((r) => ({ ...r })), runtimeSecretsRegistered: input.redactor.secretCount() },
  };

  const body = {
    manifest,
    app: input.app,
    system: input.system,
    health: input.health,
    settings: input.settingsSnapshot ?? null,
    logs,
    windowLogs,
    ...(input.extra ? { extra: input.extra } : {}),
  };

  // Rules text in the manifest names key words (token, password) but holds no values; redacting it
  // would only mangle it, so it is put back after the final pass.
  const redacted = redactor.value({ ...body, manifest: { ...manifest, redaction: null } }) as Record<string, unknown>;
  redacted.manifest = { ...(redacted.manifest as object), redaction: manifest.redaction };
  const content = redactor.secretsOnly(JSON.stringify(redacted, null, 2));

  return { fileName: `showsteward-support-${stamp(input.now)}.json`, content, manifest };
}
