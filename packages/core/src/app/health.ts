import type { HealthReport, HealthState } from "@showsteward/protocol";
import type { HealthReport as CheckResult } from "../diagnostics/index.js";
import type { Settings } from "../settings/index.js";
import type { HealthCheck, HealthStatus } from "../diagnostics/index.js";

/** "off" (not set up, switched off) is no fault: it never makes the overall state worse than "ok". */
const RANK: Record<HealthState, number> = { ok: 0, off: 0, degraded: 1, failed: 2 };

/** Diagnostics' check list as the `diagnostics.health` payload. Fields map one to one; only absurd lengths are cut. */
export function toHealthReport(checks: readonly CheckResult[], now: Date): HealthReport {
  let overall: HealthState = "ok";
  for (const check of checks) if (RANK[check.state] > RANK[overall]) overall = check.state;
  return {
    overall,
    checks: checks.slice(0, 100).map((c) => ({
      name: c.name.slice(0, 64),
      state: c.state,
      reason: c.reason.slice(0, 1000),
      ...(c.fix ? { fix: c.fix } : {}),
      ...(c.off ? { off: c.off } : {}),
    })),
    checkedAt: now.getTime(),
  };
}

/**
 * Degraded while any area was restored, reset, can't be read or saved, or is read-only, so the window
 * can say what happened. `others` adds the same for the files that are not settings areas.
 */
export function settingsHealth(settings: Settings, isOpen: () => boolean, others: () => readonly string[] = () => []): HealthCheck {
  return () => {
    if (!isOpen()) return { state: "degraded", reason: "Settings are loading." };
    const notes: string[] = [];
    for (const name of settings.areaNames()) {
      const status = settings.status(name);
      if (status.state === "restored") notes.push(`${name} settings were damaged and have been restored from a backup`);
      if (status.state === "reset") notes.push(`${name} settings were damaged and have been reset to defaults`);
      if (status.state === "too-new") notes.push(`${name} settings are from a newer ShowSteward and are read-only`);
      if (status.state === "unreadable")
        notes.push(
          `${name} settings could not be read, so the file is left as it is and ${status.backup ? "the last backup is in use" : "the defaults are in use"}; changes can't be saved until it can be read, and ShowSteward keeps trying`,
        );
    }
    for (const name of settings.unsavedAreas()) notes.push(`${name} settings could not be saved, and ShowSteward keeps trying`);
    notes.push(...others());
    return notes.length === 0 ? { state: "ok", reason: "Settings loaded." } : { state: "degraded", reason: `${notes.join("; ")}.` };
  };
}

/**
 * OBS's check as the windows see it (decision 62, UX-006): OBS closed, or not found yet, is "off" (grey) while the streamer is
 * offline, and a warning while live or rehearsing, when alerts can't reach the stream. Amber, never red
 * (lesson 74): OBS needs the streamer, not a fix in ShowSteward.
 */
export function obsHealthWhileOnAir(status: HealthStatus, onAir: boolean): HealthStatus {
  if (!onAir || status.state !== "off" || status.off === "switched-off") return status;
  return { state: "degraded", reason: `${status.reason ?? "OBS isn't running."} Alerts can't reach your stream until it is open.` };
}
