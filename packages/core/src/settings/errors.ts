import { keptWords } from "@showsteward/protocol";

/** Every failure the settings module reports to its callers. Messages never carry setting values. */
export type SettingsErrorCode =
  | "invalid-definition" // an area definition is malformed (programming error)
  | "not-open" // used before `open()` finished
  | "unknown-area" // no area registered under that name
  | "invalid-value" // the area's parse function rejected the value, or it is not JSON
  | "credential-in-settings" // the value holds something that looks like a secret; use the SecretStore
  | "read-only" // the file on disk is from a newer app version; it is left untouched
  | "unreadable" // the file on disk could not be read, so nothing is saved over it until it can be; the message is plain words
  | "write-failed" // the disk write failed; the value in memory is kept, and saving is tried again (KeptUnsavedError)
  | "profile-invalid" // not a ShowSteward profile, or an area in it fails validation
  | "profile-too-large"
  | "profile-too-new" // made by a newer app version
  | "backup-invalid"; // a backup that is missing, damaged, from a newer app version, or for an area this version does not know

export class SettingsError extends Error {
  readonly code: SettingsErrorCode;
  /** Area names or key paths, never values. */
  readonly details: readonly string[];

  constructor(code: SettingsErrorCode, message: string, details: readonly string[] = [], cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "SettingsError";
    this.code = code;
    this.details = details;
  }
}

/**
 * The disk wouldn't take a change, which is in use all the same, and is tried again by itself (decision 108). The message is
 * only why, for somebody who puts the change back and says so; `words` is what the streamer is told when it stays.
 */
export class KeptUnsavedError extends SettingsError {
  readonly words: string;

  constructor(area: string, cause: unknown) {
    // No room, or none left of what this person may use.
    const full = ["ENOSPC", "EDQUOT"].includes(String((cause as { code?: unknown } | null)?.code));
    super("write-failed", full ? "Your disk is full." : "ShowSteward couldn't write to your disk.", [area], cause);
    this.words = keptWords(full);
  }
}

/** What to say of a change that is in use and couldn't be saved; null for any other error. */
export const unsavedWords = (err: unknown): string | null => (err instanceof KeptUnsavedError ? err.words : null);
