import { isDocument, type SettingsDocument } from "./area.js";
import { SettingsError } from "./errors.js";

/**
 * A profile is every settings area in one plain JSON file:
 *   { "format": "showsteward-profile", "formatVersion": 1, "exportedAt": "<ISO>",
 *     "areas": { "app": { "schemaVersion": 2, "data": { ... } }, ... } }
 * Secrets are never in it: they live in the SecretStore, not in settings.
 */
export const PROFILE_FORMAT = "showsteward-profile";
export const PROFILE_FORMAT_VERSION = 1;
export const PROFILE_EXTENSION = ".showsteward-profile";
export const DEFAULT_MAX_PROFILE_BYTES = 10 * 1024 * 1024;

export interface ProfileDocument {
  format: typeof PROFILE_FORMAT;
  formatVersion: number;
  exportedAt: string;
  areas: Record<string, SettingsDocument>;
}

/** Checks the outer shape only; each area is validated by its own definition afterwards. */
export function parseProfileText(text: string, maxBytes: number): ProfileDocument {
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new SettingsError("profile-too-large", `Profile is larger than ${maxBytes} bytes.`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SettingsError("profile-invalid", "Profile is not valid JSON.");
  }
  const p = raw as Partial<ProfileDocument> | null;
  if (p === null || typeof p !== "object" || p.format !== PROFILE_FORMAT) {
    throw new SettingsError("profile-invalid", "Not a ShowSteward profile.");
  }
  if (!Number.isInteger(p.formatVersion) || (p.formatVersion as number) < 1) {
    throw new SettingsError("profile-invalid", "Profile has no valid format version.");
  }
  if ((p.formatVersion as number) > PROFILE_FORMAT_VERSION) {
    throw new SettingsError("profile-too-new", "This profile was made by a newer version of ShowSteward.");
  }
  const areas = p.areas;
  if (areas === null || typeof areas !== "object" || Array.isArray(areas)) {
    throw new SettingsError("profile-invalid", "Profile has no areas.");
  }
  const bad = Object.entries(areas)
    .filter(([, doc]) => !isDocument(doc))
    .map(([name]) => name);
  if (bad.length > 0) throw new SettingsError("profile-invalid", "Profile has malformed areas.", bad);
  return p as ProfileDocument;
}
