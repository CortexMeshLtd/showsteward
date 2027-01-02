/**
 * Wording for the cards a service that drops out puts under the dashboard's top bar, and for what the
 * connection cards say is still working (states.html):
 *
 *   X-01  "Ko-fi donations are delayed": a donation service that can't be reached for now ("trouble"). It keeps
 *         trying by itself; Try now asks it to straight away.
 *   X-04  "Tiltify has disconnected": a donation service that stopped until the streamer does something
 *         ("needs-you"), with the one thing that puts it right. And the Plex server that went offline: Retry,
 *         Remove this server, the Plex tracks it skips, and Details.
 *
 * "Still working" names only what really is working now (stillWorking), leaving out what the card is about.
 * Pure, so it is tested alone.
 */
import {
  DONATION_PROVIDER_WORDS,
  type AppStatus,
  type DonationProviderId,
  type DonationService,
  type DonationsState,
  type MusicQueue,
  type MusicSource,
  type MusicStateView,
  type ObsWindowState,
  type PlexState,
  type TwitchAuthState,
  type TwitchConnectionState,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { timeOfDay } from "../clock.js";
import { moneyWords, serviceRoute, thingsFrom } from "../donations/donations-format.js";
import { dateLocale } from "../language.js";

/** The dashboard's address that brings the Plex card up (S-M08's "Help me fix it", and Fix in D-04, S-23 and S-01). */
export const PLEX_CARD_ROUTE = "#dashboard/plex";

// ------------------------------------------------------------ what still works

export interface WorkingFacts {
  live: TwitchConnectionState | null;
  auth: TwitchAuthState | null;
  obs: ObsWindowState | null;
  status: AppStatus | null;
  music: MusicStateView | null;
  donations: DonationsState | null;
}

/** The parts a card can be about, and so leave out of its own "Still working". */
export type WorkingPart = "twitch" | "obs" | "overlays" | "music" | DonationProviderId;

/** A donation service's chip: "Ko-fi donations". Twitch charity says what it is already. */
const workingName = (provider: DonationProviderId): string =>
  provider === "twitch-charity" ? DONATION_PROVIDER_WORDS[provider] : `${DONATION_PROVIDER_WORDS[provider]} ${thingsFrom(provider)}`;

/** Twitch's live events are coming in for the signed-in channel. */
const twitchWorks = (facts: Pick<WorkingFacts, "live" | "auth">): boolean =>
  facts.auth?.broadcaster.status === "signed-in" && facts.live?.state === "connected";

/**
 * X-01, X-02 and X-04's "Still working": what is working now, in the cards' order, leaving out `leaveOut`.
 * Empty when nothing can be said, and then the card has no "Still working" line.
 */
export function stillWorking(facts: WorkingFacts, leaveOut: readonly WorkingPart[] = []): string[] {
  const out = new Set<WorkingPart>(leaveOut);
  const twitch = twitchWorks(facts) && !out.has("twitch");
  const works: string[] = [];
  if (twitch) works.push("Twitch alerts", "Chat");
  if (facts.status?.overlay && !out.has("overlays")) works.push("Overlays");
  if (facts.music?.hasMusic && !facts.music.problem && !out.has("music")) works.push("Music");
  if (facts.obs?.status === "connected" && !out.has("obs")) works.push("OBS");
  for (const service of facts.donations?.services ?? []) {
    if (service.status !== "on" || out.has(service.provider)) continue;
    // Twitch charity comes through Twitch, so it works only while Twitch does.
    if (service.provider === "twitch-charity" && !twitch) continue;
    works.push(workingName(service.provider));
  }
  return works;
}

// ------------------------------------------------------------ X-01 and X-04 for a donation service

/** What a donation card's main button does. */
export type DonationCardAction = { kind: "retry"; label: string } | { kind: "tiltify-sign-in"; label: string } | { kind: "open"; label: string; route: string };

export interface DonationCardLook {
  /** "donation-kofi": the card's identity, with its title, while it is put away with Not now. */
  key: string;
  provider: DonationProviderId;
  /** X-01's "delayed" (it keeps trying by itself) or X-04's "disconnected" (it waits for the streamer). */
  variant: "delayed" | "disconnected";
  icon: IconName;
  title: string;
  text: string;
  works: string[];
  details: string;
  action: DonationCardAction;
}

/** "20:47, 22 December" when not today. */
const when = (at: number, now: number): string =>
  new Date(at).toDateString() === new Date(now).toDateString()
    ? timeOfDay(at)
    : `${timeOfDay(at)}, ${new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "long" })}`;

/** "needs-you" when it hasn't simply stopped (DonationService.arriving). */
const ARRIVING_WORDS: Record<NonNullable<DonationService["arriving"]>, string> = {
  yes: "still arriving, but it needs you",
  "not-known": "some messages were ignored, and it needs you",
};

/** The Details line: what is known, never a key or an address the streamer can't use. */
function donationDetails(service: DonationService, now: number): string {
  const name = DONATION_PROVIDER_WORDS[service.provider];
  const standing =
    service.status === "trouble"
      ? "can't be reached, trying again by itself"
      : service.arriving
        ? ARRIVING_WORDS[service.arriving]
        : service.needs === "campaign"
          ? "waiting for you to choose another campaign"
          : "stopped until you put it right";
  const thing = thingsFrom(service.provider).slice(0, -1);
  // A wishlist gift that is fully funded is from nobody, and has no price.
  const what = service.last ? [moneyWords(service.last.amount), service.last.donorName].filter(Boolean).join(", ") : "";
  const parts = [
    `${name}: ${standing}`,
    service.account ? `connected to ${service.account}` : null,
    service.checkedAt !== null ? `last answered ${when(service.checkedAt, now)}` : null,
    service.last ? `last ${thing} received ${when(service.last.at, now)}${what && ` (${what})`}` : `no ${thing}s received yet`,
  ];
  return parts.filter((p): p is string => Boolean(p)).join(" · ");
}

/**
 * The cards for the donation services that dropped out, in the services' order. Twitch charity is left
 * out while Twitch itself needs signing in again: X-02 says that, and signing in puts both right.
 */
export function donationCards(state: DonationsState | null, facts: WorkingFacts, now: number): DonationCardLook[] {
  if (!state) return [];
  const cards: DonationCardLook[] = [];
  for (const service of state.services) {
    if (service.status !== "trouble" && service.status !== "needs-you") continue;
    if (service.provider === "twitch-charity" && facts.auth?.broadcaster.status === "needs-sign-in") continue;
    // Twitch itself is out of reach, and has a card that says so.
    if (service.provider === "twitch-charity" && service.status === "trouble" && facts.live?.state === "reconnecting") continue;
    const name = DONATION_PROVIDER_WORDS[service.provider];
    const works = stillWorking(facts, [service.provider]);
    if (service.status === "trouble") {
      cards.push({
        key: `donation-${service.provider}`,
        provider: service.provider,
        variant: "delayed",
        icon: "dollar",
        title: `${name} ${thingsFrom(service.provider)} are delayed`,
        // The Core's own words say why, and whether anything waits (lesson 51).
        text: service.problem ?? `ShowSteward can't reach ${name} just now. It keeps trying by itself.`,
        works,
        details: donationDetails(service, now),
        action: { kind: "retry", label: "Try now" },
      });
      continue;
    }
    const action: DonationCardAction =
      service.provider === "tiltify" && service.needs === "sign-in" && service.relayReady
        ? { kind: "tiltify-sign-in", label: "Reconnect Tiltify" }
        : service.needs === "connect-again"
          ? { kind: "retry", label: "Connect again" }
          : { kind: "open", label: `Open ${name}`, route: serviceRoute(service.provider) };
    // Nothing is cut off while donations still arrive (or may: that can't be told), or when the campaign they came from has ended: the Core's words say it all.
    const cutOff = !service.arriving && service.needs !== "campaign";
    const problem = service.problem ?? `${name} stopped working with ShowSteward.`;
    cards.push({
      key: `donation-${service.provider}`,
      provider: service.provider,
      variant: "disconnected",
      icon: "plug",
      title: cutOff ? `${name} has disconnected` : `${name} needs you`,
      text: cutOff
        ? `${problem} Until then, ${thingsFrom(service.provider)} through ${name} don't show as alerts. ${name} still takes them, so nothing is lost on their side.`
        : problem,
      works,
      details: donationDetails(service, now),
      action,
    });
  }
  return cards;
}

// ------------------------------------------------------------ X-04 Plex server offline

export interface PlexCardLook {
  key: string;
  server: string;
  title: string;
  text: string;
  /** What plays now, when something does. */
  playing: { title: string; from: string } | null;
  /** The Plex tracks in the queue, skipped while the server is away. */
  skipped: { key: string; title: string; artist: string }[];
  works: string[];
  details: string;
  /** For the Remove dialog: the tracks its included libraries hold. */
  tracks: number;
}

/** "Local music (412 tracks)": the folders that can be read now. 0 when there are none. */
export function localTracks(sources: readonly MusicSource[] | null): number {
  return (sources ?? []).filter((s) => s.provider === "local" && s.status.state !== "unreachable").reduce((sum, s) => sum + s.tracks, 0);
}

/** X-04's Plex card, while the server in use can't be reached. Null otherwise. */
export function plexCardLook(
  plex: PlexState | null,
  facts: { music: MusicStateView | null; queue: MusicQueue | null; sources: readonly MusicSource[] | null; status: AppStatus | null },
  now: number,
): PlexCardLook | null {
  const server = plex?.server;
  if (!plex || !server || server.connection !== "offline" || plex.account.status !== "signed-in") return null;
  const local = localTracks(facts.sources);
  const skipped = (facts.queue?.items ?? [])
    .filter((item) => item.track.provider === "plex")
    .map((item) => ({ key: item.key, title: item.track.title, artist: item.track.artist }));
  const track = facts.music?.track;
  const playing =
    track && facts.music?.status === "playing" && track.provider !== "plex"
      ? { title: track.title, from: [track.artist, track.provider === "local" ? "from Local music" : null].filter(Boolean).join(" · ") }
      : null;
  const works = [
    ...(local > 0 ? [`Local music (${local.toLocaleString("en-GB")} ${local === 1 ? "track" : "tracks"})`] : []),
    ...(facts.status?.overlay ? ["Now-playing overlay"] : []),
  ];
  return {
    key: `plex|${server.id}`,
    server: server.name,
    title: `Your Plex server "${server.name}" is offline`,
    text:
      local > 0
        ? "The computer that runs Plex may be asleep or switched off. ShowSteward skips the Plex tracks in your queue and carries on with your local music, so there is no silence on stream."
        : "The computer that runs Plex may be asleep or switched off. ShowSteward skips the Plex tracks in your queue until it is back.",
    playing,
    skipped,
    works,
    details: [
      server.name,
      server.local ? "on your home network" : "away from your home network",
      plex.problem,
      server.lastSeenAt !== null ? `last reachable ${when(server.lastSeenAt, now)}` : "not reached since ShowSteward started",
    ]
      .filter((p): p is string => Boolean(p))
      .join(" · "),
    tracks: plex.libraries.filter((l) => l.included).reduce((sum, l) => sum + l.tracks, 0),
  };
}

/** The Remove dialog's words: what goes, and what does not. */
export function removePlexWords(look: Pick<PlexCardLook, "server" | "tracks">): { title: string; text: string } {
  const tracks =
    look.tracks > 0
      ? `Its ${look.tracks.toLocaleString("en-GB")} ${look.tracks === 1 ? "track leaves" : "tracks leave"} your library.`
      : "Its music leaves your library.";
  return {
    title: `Remove the Plex server "${look.server}"?`,
    text: `${tracks} Nothing is deleted from Plex itself, you stay signed in, and you can add the server again later.`,
  };
}
