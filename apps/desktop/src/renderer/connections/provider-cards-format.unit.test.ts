/** The donation services' and Plex's cards, and D-04's Fix for them: the cases no scenario has. */
import { describe, expect, it } from "vitest";
import type {
  AppStatus,
  DonationService,
  DonationsState,
  MusicQueue,
  MusicSource,
  MusicStateView,
  MusicTrack,
  PlexState,
  TwitchAuthState,
  TwitchConnectionState,
} from "@showsteward/protocol";
import { healthFix } from "../app-pages/app-pages-format.js";
import { donationCards, localTracks, plexCardLook, removePlexWords, type WorkingFacts } from "./provider-cards-format.js";

const NOW = new Date(2026, 11, 22, 20, 50).getTime();
const MIN = 60_000;

const shared = { changes: 0, problem: null, account: "", checkedAt: NOW - MIN, connectedAt: null, last: null, thisMonth: 0, smallest: 0, playAlerts: true };
const services = (over: Partial<Record<DonationService["provider"], Partial<DonationService>>> = {}): DonationsState => ({
  currency: "GBP",
  waiting: 0,
  comingSoon: [],
  services: [
    { ...shared, provider: "kofi", status: "off", relay: "idle", relayReady: true, heardFrom: false, ...over.kofi } as DonationService,
    { ...shared, provider: "tiltify", status: "off", relayReady: true, campaigns: null, campaign: null, ...over.tiltify } as DonationService,
    { ...shared, provider: "donordrive", status: "off", campaign: null, ...over.donordrive } as DonationService,
    { ...shared, provider: "twitch-charity", status: "off", allowed: true, campaign: null, ...over["twitch-charity"] } as DonationService,
    { ...shared, provider: "patreon", status: "off", ...over.patreon } as DonationService,
  ],
});

const signedIn = { status: "signed-in" } as TwitchAuthState["broadcaster"];
const auth = { available: true, broadcaster: signedIn, bot: { status: "signed-out" } } as unknown as TwitchAuthState;
const live = (state: TwitchConnectionState["state"]): TwitchConnectionState =>
  ({ state, attempts: 3, reason: null, nextAttemptAt: null }) as unknown as TwitchConnectionState;
const status = { overlay: { port: 8317 } } as unknown as AppStatus;
const music = { hasMusic: true, problem: null, status: "playing", track: null } as unknown as MusicStateView;

const facts = (over: Partial<WorkingFacts> = {}): WorkingFacts => ({
  live: live("connected"),
  auth,
  obs: { status: "connected" } as WorkingFacts["obs"],
  status,
  music,
  donations: services({ kofi: { status: "on" }, "twitch-charity": { status: "on" } }),
  ...over,
});

describe("X-01 and X-04 for a donation service", () => {
  it("says a service needs me, not that it has disconnected, while its donations still arrive or may, or there is nothing to arrive", () => {
    // Bug: one ignored pretend message made it say that donations through Ko-fi don't show as alerts, and they may.
    const ignored = "One message to your Ko-fi link had the wrong verification token and was ignored.";
    const ended = '"Cats in hats" has ended on Tiltify, so no more donations come from it. Choose another campaign when you start one.';
    const state = services({
      kofi: { status: "needs-you", needs: "new-link", problem: ignored, arriving: "not-known" },
      tiltify: { status: "needs-you", needs: "campaign", problem: ended },
      patreon: { status: "needs-you", needs: "sign-in", problem: "What already arrives still does.", arriving: "yes" },
    });
    const cards = donationCards(state, facts({ donations: state }), NOW);
    expect(cards.map((c) => [c.title, c.text, c.action.label])).toEqual([
      ["Ko-fi needs you", ignored, "Open Ko-fi"],
      ["Tiltify needs you", ended, "Open Tiltify"],
      ["Patreon needs you", "What already arrives still does.", "Open Patreon"],
    ]);
    // Whether Ko-fi's token was changed or a stranger sent it can't be told: neither "still arriving" nor "stopped".
    expect(cards.map((c) => c.details.split(" · ")[0])).toEqual([
      "Ko-fi: some messages were ignored, and it needs you",
      "Tiltify: waiting for you to choose another campaign",
      "Patreon: still arriving, but it needs you",
    ]);
  });
});

const track = (): MusicTrack => ({ provider: "plex", id: "t", title: "Low Tide", artist: "Northern Rooms", available: false }) as MusicTrack;
const plexState = (connection: "offline" | "connected"): PlexState =>
  ({
    account: { status: "signed-in", name: "sam" },
    servers: null,
    server: {
      id: "s1",
      name: "Attic",
      owned: true,
      local: true,
      online: false,
      lastSeenAt: NOW - 19 * MIN,
      musicLibraries: 1,
      connection,
      nextAttemptAt: null,
    },
    libraries: [{ key: "1", name: "Music", included: true, tracks: 1204 }],
    tellPlex: false,
    showPlaylists: true,
    problem: null,
  }) as unknown as PlexState;

describe("X-04 Plex server offline", () => {
  const sources = [
    { provider: "local", tracks: 400, status: { state: "ready" } },
    { provider: "local", tracks: 12, status: { state: "ready" } },
    { provider: "local", tracks: 90, status: { state: "unreachable", why: "unplugged" } },
    { provider: "plex", tracks: 1204, status: { state: "ready" } },
  ] as unknown as MusicSource[];

  it("names the server, what plays, the Plex tracks skipped, and the local music still playing", () => {
    const queue = {
      items: [
        { key: "q1", track: track(), skipped: false },
        { key: "q2", track: { ...track(), provider: "local", title: "Paperweight Waltz" }, skipped: false },
      ],
    } as unknown as MusicQueue;
    const playing = { ...music, track: { provider: "local", title: "Paperweight Waltz", artist: "Hold Music Heroes" } } as unknown as MusicStateView;
    const look = plexCardLook(plexState("offline"), { music: playing, queue, sources, status }, NOW);
    expect(look).toMatchObject({
      title: 'Your Plex server "Attic" is offline',
      playing: { title: "Paperweight Waltz", from: "Hold Music Heroes · from Local music" },
      skipped: [{ key: "q1", title: "Low Tide", artist: "Northern Rooms" }],
      works: ["Local music (412 tracks)", "Now-playing overlay"],
      tracks: 1204,
    });
    expect(look!.details).toBe("Attic · on your home network · last reachable 20:31");
    expect(localTracks(sources)).toBe(412);
    expect(removePlexWords(look!).text).toBe(
      "Its 1,204 tracks leave your library. Nothing is deleted from Plex itself, you stay signed in, and you can add the server again later.",
    );
    expect(plexCardLook(plexState("connected"), { music, queue, sources, status }, NOW)).toBeNull();
  });
});

describe("D-04's own rows and their Fix", () => {
  it("gives S-23 and S-01 a Fix for a donation service and for Plex", () => {
    const donations = services({ kofi: { status: "trouble", problem: "Away." } });
    expect(healthFix({ name: "Ko-fi relay", state: "degraded", reason: "Away." }, null, null, { donations })).toEqual({
      kind: "donation-retry",
      provider: "kofi",
      says: "Try Ko-fi again",
    });
    expect(healthFix({ name: "Plex", state: "degraded", reason: "Offline" }, null, null, { plex: plexState("offline") })).toMatchObject({ kind: "plex-card" });
    // Without the service's own state there is no guessing.
    expect(healthFix({ name: "Plex", state: "degraded", reason: "Offline" }, null, null)).toBeNull();
  });
});
