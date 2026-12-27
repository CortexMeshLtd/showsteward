/** Every failure the settings module reports to its callers. Messages never carry setting values. */
export type SettingsErrorCode =
  | "invalid-definition" // an area definition is malformed (programming error)
  | "not-open" // used before `open()` finished
  | "unknown-area" // no area registered under that name
  | "invalid-value" // the area's parse function rejected the value, or it is not JSON
  | "credential-in-settings" // the value holds something that looks like a secret; use the SecretStore
  | "read-only" // the file on disk is from a newer app version; it is left untouched
  | "unreadable" // the file on disk could not be read, so nothing is saved over it until it can be; the message is plain words
  | "write-failed" // the disk write failed; the value in memory is kept, and saving is tried again
  | "profile-invalid" // not a ShowSteward profile, or an area in it fails validation
  | "profile-too-large"
  | "profile-too-new" // made by a newer app version
  | "backup-invalid"; // a backup that is missing, damaged, from a newer app version, or for an area this version does not know

export class SettingsError extends Error {
  readonly code: SettingsErrorCode;
  /** Area names or key paths, never values. */
  readonly details: readonly string[];

  constructor(code: SettingsErrorCode, message: string, details: readonly string[] = []) {
    super(message);
    this.name = "SettingsError";
    this.code = code;
    this.details = details;
  }
}
