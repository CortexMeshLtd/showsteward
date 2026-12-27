export type OverlayErrorCode = "unknown-widget" | "unknown-layout" | "unknown-group" | "duplicate-widget" | "invalid";

/** The only error the overlay's changes throw. The message is plain words for the streamer. */
export class OverlayError extends Error {
  readonly code: OverlayErrorCode;
  constructor(code: OverlayErrorCode, message: string) {
    super(message);
    this.name = "OverlayError";
    this.code = code;
  }
}
