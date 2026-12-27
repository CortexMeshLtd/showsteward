/** X-01's "delayed", X-04's "has disconnected" and Plex cards, what is still working, and D-04's own rows for them. */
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
  RemoteApiState,
  TwitchAuthState,
  TwitchConnectionState,
} from "@showsteward/protocol";
import { healthFix } from "../app-pages/app-pages-format.js";
import { connectionRows, serviceRows } from "../shell/shell-format.js";
import { pillLook } from "../shell/pill-format.js";
import { signInLook, twitchDownLook } from "./connections-format.js";
import { donationCards, localTracks, plexCardLook, removePlexWords, stillWorking, type WorkingFacts } from "./provider-cards-format.js";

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

describe("what is still working", () => {
  it("names only what works now, leaving out what the card is about", () => {
    expect(stillWorking(facts())).toEqual(["Twitch alerts", "Chat", "Overlays", "Music", "OBS", "Ko-fi donations", "Twitch charity"]);
    // Twitch down: nothing that comes through Twitch, Twitch charity included.
    expect(stillWorking(facts({ live: live("reconnecting") }), ["twitch"])).toEqual(["Overlays", "Music", "OBS", "Ko-fi donations"]);
    // OBS closed and no music: neither is named.
    expect(stillWorking(facts({ obs: { status: "waiting" } as WorkingFacts["obs"], music: null }), ["kofi"])).toEqual([
      "Twitch alerts",
      "Chat",
      "Overlays",
      "Twitch charity",
    ]);
  });

  it("is what X-01 and X-02 say for Twitch, not a fixed list", () => {
    const down = twitchDownLook(live("reconnecting"), auth, facts({ live: live("reconnecting") }));
    expect(down?.works).toEqual(["Overlays", "Music", "OBS", "Ko-fi donations"]);
    const needs = { ...auth, broadcaster: { status: "needs-sign-in", reason: "ended" } } as unknown as TwitchAuthState;
    expect(signInLook(needs, new Set(), facts({ auth: needs }))?.works).toEqual(["Overlays", "Music", "OBS", "Ko-fi donations"]);
  });
});

describe("X-01 and X-04 for a donation service", () => {
  it("says Ko-fi donations are delayed in the Core's words, with Try now and what is known in Details", () => {
    const state = services({
      kofi: {
        status: "trouble",
        problem: "ShowSteward can't reach its relay just now.",
        last: {
          id: "d",
          provider: "kofi",
          kind: "donation",
          at: NOW - 52 * MIN,
          donorName: "DeeDeeBricks",
          amount: { value: 5, currency: "GBP" },
          message: "",
          outcome: "played",
          reason: null,
          test: false,
        },
      },
    });
    const [card] = donationCards(state, facts({ donations: state }), NOW);
    expect(card).toMatchObject({
      variant: "delayed",
      title: "Ko-fi donations are delayed",
      text: "ShowSteward can't reach its relay just now.",
      action: { kind: "retry", label: "Try now" },
      works: ["Twitch alerts", "Chat", "Overlays", "Music", "OBS"],
    });
    expect(card!.details).toContain("last donation received 19:58 (£5.00, DeeDeeBricks)");
  });

  it("says Tiltify has disconnected, with Reconnect Tiltify; the others open their page or connect again", () => {
    const state = services({
      tiltify: { status: "needs-you", needs: "sign-in", problem: "Tiltify ended ShowSteward's sign-in." },
      donordrive: { status: "needs-you", needs: "page", problem: "That fundraising page has gone." },
      kofi: { status: "needs-you", needs: "connect-again", problem: "Choose Connect again." },
    });
    const cards = donationCards(state, facts({ donations: state }), NOW);
    expect(cards.map((c) => [c.title, c.action.label])).toEqual([
      ["Ko-fi has disconnected", "Connect again"],
      ["Tiltify has disconnected", "Reconnect Tiltify"],
      ["DonorDrive has disconnected", "Open DonorDrive"],
    ]);
    expect(cards[1]!.text).toBe(
      "Tiltify ended ShowSteward's sign-in. Until then, donations through Tiltify don't show as alerts. Tiltify still takes them, so nothing is lost on their side.",
    );
    expect(cards[2]!.action).toEqual({ kind: "open", label: "Open DonorDrive", route: "#integrations/donordrive" });
  });

  it("leaves Twitch charity to X-02 while Twitch needs signing in, and shows nothing while all works", () => {
    const state = services({ "twitch-charity": { status: "needs-you", needs: "allow", problem: "Allow it on Twitch." } });
    const needs = { ...auth, broadcaster: { status: "needs-sign-in" } } as unknown as TwitchAuthState;
    expect(donationCards(state, facts({ auth: needs, donations: state }), NOW)).toEqual([]);
    expect(donationCards(services({ kofi: { status: "on" } }), facts(), NOW)).toEqual([]);
  });

  it("counts on the top pill", () => {
    const state = services({ kofi: { status: "trouble", problem: "Away." } });
    const look = pillLook({
      health: { overall: "degraded", checks: [], checkedAt: 0 },
      warnings: [],
      obs: null,
      sources: null,
      auth,
      live: live("connected"),
      status,
      perLayout: false,
      onAir: false,
      obsNotSetUp: false,
      donations: state,
    });
    expect(look).toMatchObject({ label: "Ko-fi delayed", tone: "warn" });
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
  it("gives each donation service set up its own line, Plex and Decks, and takes them out of ShowSteward's row", () => {
    const donations = services({
      kofi: {
        status: "on",
        last: {
          id: "d",
          provider: "kofi",
          kind: "donation",
          at: NOW - 9 * MIN,
          donorName: "D",
          amount: { value: 5, currency: "GBP" },
          message: "",
          outcome: "played",
          reason: null,
          test: false,
        },
      },
      tiltify: { status: "needs-you", needs: "sign-in", problem: "Tiltify ended the sign-in." },
    });
    const remote = {
      problem: null,
      clients: [{ kind: "device" }, { kind: "app" }],
      localApps: [{ id: "stream-deck", connected: true }],
    } as unknown as RemoteApiState;
    const rows = serviceRows({ donations, plex: plexState("offline"), remote, now: NOW });
    expect(rows.map((r) => [r.title, r.tone, r.text, r.fix?.what.kind ?? null])).toEqual([
      ["Ko-fi", "good", "Listening · last donation 9 minutes ago", null],
      ["Tiltify", "warn", "Tiltify ended the sign-in.", "open-studio"],
      ["Plex", "warn", '"Attic" is offline. Its tracks are skipped until it\'s back.', "plex-card"],
      ["Decks", "good", "Stream Deck, and 1 phone paired", null],
    ]);
    const checks = [
      { name: "twitch", state: "ok" as const, reason: "" },
      { name: "Tiltify", state: "degraded" as const, reason: "Tiltify ended the sign-in." },
      { name: "Plex", state: "degraded" as const, reason: "Attic offline" },
      { name: "rules", state: "ok" as const, reason: "" },
    ];
    const all = connectionRows({ overall: "degraded", checks, checkedAt: 0 }, null, null, null, { donations, plex: plexState("offline"), remote, now: NOW });
    expect(all.map((r) => r.key)).toEqual(["twitch", "donation-kofi", "donation-tiltify", "plex", "decks", "app"]);
    // ShowSteward's own row no longer takes the amber of a service that has a row of its own.
    expect(all.find((r) => r.key === "app")).toMatchObject({ tone: "good" });
  });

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
