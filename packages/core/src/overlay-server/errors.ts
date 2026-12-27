/** Every failure the overlay server reports to its callers. */
export type OverlayServerErrorCode =
  | "invalid-config" // a mount name or folder is malformed, or a name is used twice (programming error)
  | "already-started" // start() called while running
  | "not-started" // a URL asked for before start() finished
  | "port-unavailable" // the preferred port and every fallback port were in use or forbidden
  | "listen-failed"; // binding failed for another reason

export class OverlayServerError extends Error {
  readonly code: OverlayServerErrorCode;
  /** Plain facts such as the ports tried. */
  readonly details: readonly string[];

  constructor(code: OverlayServerErrorCode, message: string, details: readonly string[] = []) {
    super(message);
    this.name = "OverlayServerError";
    this.code = code;
    this.details = details;
  }
}
