/**
 * ShowSteward's Twitch app ID ("client ID"), the one place it is set.
 *
 * A public client ID: Twitch treats client IDs as public, and a public-type app needs no client
 * secret for the device code flow or for refreshing tokens. There is no client secret anywhere.
 *
 * Registered 2026-12-17 on dev.twitch.tv as "ShowSteward", client type Public.
 * It must never change: rewards ShowSteward creates belong to this ID.
 */
export const SHIPPED_TWITCH_CLIENT_ID = "cpei0aofcrv2u5y66i86ohbovu4rbw";

/** Development and test override. Never needed by users. The value "none" switches Twitch sign-in off, so tests that start a real Core can never reach Twitch. */
export const TWITCH_CLIENT_ID_ENV = "SHOWSTEWARD_TWITCH_CLIENT_ID";

/** Twitch client IDs are short lower-case letters and digits (30 today); anything else is a typo. */
const CLIENT_ID = /^[a-z0-9]{10,64}$/;

/** The client ID to use: the override when it is set, else the shipped value. null when there is none. */
export function resolveTwitchClientId(env: Record<string, string | undefined>, shipped: string = SHIPPED_TWITCH_CLIENT_ID): string | null {
  const override = env[TWITCH_CLIENT_ID_ENV]?.trim();
  if (override === "none") return null;
  const value = override || shipped.trim();
  return CLIENT_ID.test(value) ? value : null;
}

/** Shown when there is no usable client ID. */
export const NO_CLIENT_ID_REASON = "Twitch sign-in is not available in this copy of ShowSteward yet. It arrives in an update.";
