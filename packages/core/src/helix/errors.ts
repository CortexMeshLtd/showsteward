import type { TwitchFeature, TwitchSlot } from "@showsteward/protocol";

export type TwitchApiErrorCode =
  /** No usable sign-in for the slot (signed out, session ended, or no Twitch in this copy). */
  | "not-signed-in"
  /** The slot's permissions do not cover the feature (`feature`, when known). Signing in again with it fixes this. */
  | "missing-permission"
  /** Twitch asked ShowSteward to slow down for longer than it is worth waiting. `retryAfterMs` says how long. */
  | "rate-limited"
  /** Twitch could not be reached, or answered with a server error twice. */
  | "twitch-unavailable"
  /** Twitch answered with another error. `status` and `detail` say which. */
  | "request-failed";

/** Features in plain words, for error messages. */
export const FEATURE_NAMES: Readonly<Record<TwitchFeature, string>> = {
  "chat-read": "reading chat",
  "chat-send": "sending chat messages",
  alerts: "alerts",
  chatters: "who is in chat",
  moderation: "moderation",
  vips: "adding and removing VIPs and moderators",
  raids: "raids",
  ads: "ads",
  rewards: "channel point rewards",
  shoutouts: "shout-outs",
  automod: "AutoMod's held messages",
  "stream-info": "changing your stream info",
  clips: "making clips",
  goals: "reading your creator goals",
  "shield-mode": "shield mode",
  polls: "polls and predictions",
  "blocked-terms": "reading your blocked terms",
  "blocked-terms-manage": "changing your blocked words",
  "automod-settings": "changing how strict AutoMod is",
  charity: "seeing donations to your charity campaign",
  schedule: "changing your schedule",
  "mod-view": "reading who your mods are",
  "moderated-channels": "reading the channels you mod for",
};

/**
 * The only error the Helix client throws. `message` is plain words for a person and never holds a
 * token. `detail` is Twitch's own message, for logs only.
 */
export class TwitchApiError extends Error {
  readonly code: TwitchApiErrorCode;
  readonly slot: TwitchSlot;
  /** The HTTP status Twitch answered with, when there was one. */
  readonly status: number | null;
  /** For "missing-permission": the feature to add, when the caller said which one the request needs. */
  readonly feature: TwitchFeature | null;
  /** For "rate-limited": how long Twitch asked to wait. */
  readonly retryAfterMs: number | null;
  readonly detail: string | null;
  /**
   * For "twitch-unavailable": a change was asked for and Twitch gave no clear answer, so it may have
   * happened. False when the request never left, or was only a read.
   */
  readonly unsure: boolean;
  constructor(
    code: TwitchApiErrorCode,
    message: string,
    options: {
      slot: TwitchSlot;
      status?: number | null;
      feature?: TwitchFeature | null;
      retryAfterMs?: number | null;
      detail?: string | null;
      unsure?: boolean;
    },
  ) {
    super(message);
    this.name = "TwitchApiError";
    this.code = code;
    this.slot = options.slot;
    this.status = options.status ?? null;
    this.feature = options.feature ?? null;
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.detail = options.detail ?? null;
    this.unsure = options.unsure ?? false;
  }
}

/** After a change Twitch gave no clear answer to: it may have happened, so nothing says it did not. */
export const UNSURE_MESSAGE = "Twitch did not answer, so ShowSteward cannot tell whether that happened. Check on Twitch before trying again.";

export const missingPermissionMessage = (feature: TwitchFeature | null): string =>
  feature
    ? `ShowSteward does not have Twitch's permission for ${FEATURE_NAMES[feature]} yet. Connect Twitch again and allow it.`
    : "ShowSteward does not have the Twitch permission this needs yet. Connect Twitch again and allow it.";
