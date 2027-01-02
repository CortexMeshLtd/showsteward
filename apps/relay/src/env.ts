import type { DonationAccount } from "./account.js";
import type { Install } from "./install.js";
import type { ModChannel } from "./modview/channel.js";
import type { ModPerson } from "./modview/person.js";
import type { TicketKey } from "./modview/ticket-key.js";
import type { SoundsPage } from "./sounds.js";

/** What wrangler.jsonc gives the Worker. */
export interface Env {
  INSTALLS: DurableObjectNamespace<Install>;
  /** One for each Twitch account with an install, named after its user id. */
  DONATION_ACCOUNTS: DurableObjectNamespace<DonationAccount>;
  /** One for each channel with a list page of sounds, named after the channel. */
  SOUNDS: DurableObjectNamespace<SoundsPage>;
  /** The mod view (decision record 64): one for each channel, named after its login, and one for each mod, named after their user id. */
  MOD_CHANNELS: DurableObjectNamespace<ModChannel>;
  MOD_PEOPLE: DurableObjectNamespace<ModPerson>;
  /** The one key tickets are signed with (modview/ticket-key.ts). */
  TICKET_KEY: DurableObjectNamespace<TicketKey>;
  /** "on": Ko-fi, Patreon, Fourthwall, Throne, Buy Me a Coffee and every sign-in through the relay work. Anything else, or nothing: they are refused (`donationsOn`). */
  DONATIONS?: string;
  ADDRESS_LIMIT: RateLimit;
  REGISTER_LIMIT: RateLimit;
  WEBHOOK_LIMIT: RateLimit;
  SIGN_IN_LIMIT: RateLimit;
  /** Patreon's and Fourthwall's token routes: Fourthwall's keys last minutes, so the app renews often (decision record 65). */
  TOKEN_LIMIT: RateLimit;
  /** Reading a list page of sounds, and sending or removing one with its key (sounds.ts). Nothing else goes through these. */
  SOUNDS_READ_LIMIT: RateLimit;
  SOUNDS_SEND_LIMIT: RateLimit;
  /** Secrets. Until both are set, Tiltify's sign-in says it is not set up. */
  TILTIFY_CLIENT_ID?: string;
  TILTIFY_CLIENT_SECRET?: string;
  /** Tests only: a stand-in for Tiltify on this computer. Any other address is refused (sign-in.ts). */
  TILTIFY_TEST_URL?: string;
  /** ShowSteward's Twitch client ID (public, in wrangler.jsonc). Until it is set, no list page can be claimed and no install made. */
  TWITCH_CLIENT_ID?: string;
  /** Tests only: a stand-in for Twitch on this computer: id.twitch.tv, and api.twitch.tv for the mod view's page. Any other address is refused (twitch.ts). */
  TWITCH_TEST_URL?: string;
  /** Secrets, as Tiltify's (decision record 65). Until both are set, Streamlabs' sign-in says it is not set up. */
  STREAMLABS_CLIENT_ID?: string;
  STREAMLABS_CLIENT_SECRET?: string;
  /** Tests only: a stand-in for Streamlabs on this computer. Any other address is refused (sign-in.ts). */
  STREAMLABS_TEST_URL?: string;
  /** Secrets for Patreon's and Fourthwall's sign-ins (sign-in.ts). Until both of a pair are set, that sign-in says it is not set up. */
  PATREON_CLIENT_ID?: string;
  PATREON_CLIENT_SECRET?: string;
  FOURTHWALL_CLIENT_ID?: string;
  FOURTHWALL_CLIENT_SECRET?: string;
  /**
   * Secret: the key in Fourthwall's app settings that signs webhooks, if it is one key for the whole app. Which key
   * signs is not settled yet (research 20); a webhook's own key, when Fourthwall gives one, is tried too.
   */
  FOURTHWALL_WEBHOOK_KEY?: string;
  /** Tests only: stand-ins for Patreon and Fourthwall on this computer, for both sign-in pages and tokens. */
  PATREON_TEST_URL?: string;
  FOURTHWALL_TEST_URL?: string;
}

/** Only "on" is on, so a word mistyped, or no setting at all, leaves donations off (lesson 54). */
export const donationsOn = (env: Pick<Env, "DONATIONS">): boolean => env.DONATIONS === "on";
