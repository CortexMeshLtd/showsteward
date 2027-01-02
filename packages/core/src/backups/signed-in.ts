/**
 * X-22 "Back on air": which services are signed in now, each judged by its own state, so the walk-through ticks each one
 * by itself once it is signed in again, as it always did Twitch. Pure, so the judges are tested alone.
 */
import {
  BACKUP_SIGN_INS,
  donationConnected,
  type BackupSignIn,
  type DiscordState,
  type DonationsState,
  type HaState,
  type HueState,
  type PlexState,
  type TwitchAuthState,
} from "@showsteward/protocol";

export interface SignedInLook {
  twitch: Pick<TwitchAuthState, "broadcaster">;
  plex: Pick<PlexState, "account">;
  donations: Pick<DonationsState, "services">;
  /** Discord's hook is kept in the settings, so it comes back with a backup: only its address in the secure store says it is signed in. */
  discord: Pick<DiscordState, "hook" | "needs">;
  discordAddressKept: boolean;
  hue: Pick<HueState, "health">;
  homeAssistant: Pick<HaState, "auth" | "health">;
}

/**
 * The services signed in now. A donation service counts once it has answered and listens (or listens and has trouble reaching it), not
 * while it waits for the streamer ("needs-you", "connecting"). One says "on" from the settings alone until its sign-in is looked at
 * for the first time, and a backup brings the settings without the sign-in. Hue and Home Assistant once they answer. OBS is never named:
 * its step checks the overlay too.
 */
export function signedInNow(look: SignedInLook): BackupSignIn[] {
  const now = new Set<string>();
  if (look.twitch.broadcaster.status === "signed-in") now.add("twitch");
  if (look.plex.account.status === "signed-in") now.add("plex");
  for (const service of look.donations.services)
    if (donationConnected(service) && ((service.status === "on" && service.checkedAt !== null) || service.status === "trouble")) now.add(service.provider);
  if (look.discord.hook !== null && look.discord.needs === null && look.discordAddressKept) now.add("discord");
  if (look.hue.health === "connected") now.add("hue");
  if (look.homeAssistant.auth !== null && look.homeAssistant.health === "connected") now.add("home-assistant");
  return BACKUP_SIGN_INS.filter((name) => name !== "obs" && now.has(name));
}
