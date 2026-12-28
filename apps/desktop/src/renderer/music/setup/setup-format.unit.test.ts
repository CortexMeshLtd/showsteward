import { describe, expect, it } from "vitest";
import { MUSIC_SETTINGS_DEFAULTS, type MixerState, type MusicRouting, type MusicSource, type PlexState } from "@showsteward/protocol";
import { lengthWords, timeWords } from "../shared.js";
import { isPlexPage, plexStep } from "./plex-steps.js";
import {
  agoWords,
  codeGroups,
  codeLeft,
  codeSpent,
  includedWords,
  libraryAlbums,
  libraryLook,
  librarySize,
  readingWords,
  routeWords,
  serverChoice,
} from "./plex-format.js";
import { crossfadeWords, duckLine, fadeWords, missingSourceText, scenesWords, silentScenes, sourceLook } from "./settings-format.js";
import {
  foldersLook,
  otherNow,
  otherSound,
  siteAddress,
  sourceCount,
  sourceDetail,
  sourceWords,
  starterCount,
  starterWords,
  webNow,
} from "./sources-format.js";

/** In this PC's own time, as the days in the words are. */
const NOW = new Date(2026, 11, 19, 20, 45).getTime();
const MINUTE = 60_000;
type Library = PlexState["libraries"][number];
const library = (change: Partial<Library>): Library => ({
  key: "1",
  name: "Music",
  included: true,
  tracks: 8412,
  artists: 612,
  albums: 731,
  label: "stream",
  sync: { state: "idle" },
  ...change,
});

describe("Plex words (S-M08, S-M09)", () => {
  it("says how long ago, and how much of the code's time has gone", () => {
    expect([0, 1, 59, 60, 23 * 60].map((m) => agoWords(NOW - m * MINUTE, NOW))).toEqual([
      "just now",
      "1 minute ago",
      "59 minutes ago",
      "1 hour ago",
      "23 hours ago",
    ]);
    expect(agoWords(NOW - 48 * 60 * MINUTE, NOW)).toBe("on 17 December");
    expect([30, 15, 0, -5].map((m) => codeSpent(NOW + m * MINUTE, NOW))).toEqual([0, 0.5, 1, 1]);
  });

  it("puts the sign-in code in groups to compare, losing nothing, and says how long is left", () => {
    const code = "k7qf2m9xw3r8t5z1c6v4b0n7j";
    expect(codeGroups(code)).toEqual(["k7qf2", "m9xw3", "r8t5z", "1c6v4", "b0n7j"]);
    expect(codeGroups("K7QF").join("")).toBe("K7QF");
    expect([27, 1, 0.5].map((m) => codeLeft(NOW + m * MINUTE, NOW))).toEqual(["27 more minutes", "less than a minute", "less than a minute"]);
  });

  it("says what each library is doing, and keeps the last sync's figures while the server is away", () => {
    const syncing = library({ sync: { state: "syncing", done: 220, total: 1356 } });
    expect(libraryLook(syncing, true, NOW)).toMatchObject({ text: "Syncing · 220 of 1,356 tracks", progress: 220 / 1356 });
    expect(libraryLook(syncing, false, NOW).text).toBe("Can't be reached · sync stopped at 220 of 1,356 and will pick up where it left off");
    const synced = library({ sync: { state: "synced", at: NOW - 6 * MINUTE } });
    expect(libraryLook(synced, true, NOW).text).toBe("In sync · 8,412 tracks · 612 artists · last synced 6 minutes ago");
    expect(libraryLook(synced, false, NOW).text).toBe("Can't be reached · 8,412 tracks at the last sync");
    expect(libraryLook(library({ included: false }), false, NOW).text).toBe("Not included · 8,412 tracks");
    expect(includedWords([synced, library({ tracks: 356 }), library({ included: false })])).toBe("2 of 3 included · 8,768 tracks");
    expect(readingWords(8768)).toContain("about a minute");
    expect(readingWords(48_000)).toContain("about 5 minutes");
  });

  it("says whose server it is, and leaves out libraries not counted yet", () => {
    const server = { id: "a", name: "Attic", owned: true, local: true, online: true, lastSeenAt: null, musicLibraries: 1 };
    expect(serverChoice(server)).toBe("Your server · on your home network · 1 music library");
    expect(serverChoice({ ...server, owned: false, local: false, musicLibraries: null })).toBe("Shared with you · outside your home network");
    // The way it is reached now says more than where it was listed.
    const inUse = { ...server, connection: "connected" as const, nextAttemptAt: null };
    expect([undefined, null, "outside" as const, "relay" as const].map((route) => routeWords({ ...inUse, route }))).toEqual([
      "on your home network",
      "on your home network",
      "outside your home network",
      "reached through Plex's own servers, which is slow",
    ]);
  });

  it("counts a library's albums on W-13 and its artists on S-M09, and leaves out a count Plex hasn't given", () => {
    expect(libraryAlbums(library({ tracks: 3214, albums: 268 }))).toBe("3,214 tracks · 268 albums");
    expect(libraryAlbums(library({ tracks: 1, albums: 1 }))).toBe("1 track · 1 album");
    // Kept from before albums were counted: the tracks only, until the next count.
    expect(libraryAlbums(library({ albums: 0 }))).toBe("8,412 tracks");
    expect(librarySize(library({}))).toBe("8,412 tracks · 612 artists");
  });

  it("opens only Plex's own pages", () => {
    expect(isPlexPage("https://app.plex.tv/auth#?code=K7QF")).toBe(true);
    for (const url of ["http://app.plex.tv/", "https://plex.tv.example/", "https://notplex.tv/", "javascript:alert(1)", ""])
      expect(isPlexPage(url), url).toBe(false);
  });
});

describe("Sources' words (S-M10)", () => {
  const source: MusicSource = {
    id: "local/a",
    provider: "local",
    name: "D:\\Music\\Stream music",
    label: "stream",
    note: "",
    tracks: 412,
    status: { state: "ready", checkedAt: null, addedToday: 0 },
    network: false,
    unplayable: 0,
  };
  it("describes a folder, with the note in place of the reminder that it is skipped", () => {
    expect(sourceWords(source)).toBe("412 tracks");
    expect(sourceWords({ ...source, label: "listen-only" })).toBe("412 tracks · skipped while you're live");
    expect(sourceWords({ ...source, label: "listen-only", note: "Mine", network: true, unplayable: 1 })).toBe(
      '412 tracks · 1 file can\'t be played · network folder · your note: "Mine"',
    );
    expect(sourceWords({ ...source, status: { state: "scanning", done: 1200, total: null } })).toBe("Reading · 1,200 tracks so far");
    expect(sourceWords({ ...source, status: { state: "unreachable", why: "The drive isn't plugged in." } })).toBe(
      "412 tracks · can't be reached: The drive isn't plugged in.",
    );
  });

  it("puts the count in its own column and the rest under the name (UX-092)", () => {
    expect([sourceCount(source), sourceDetail(source)]).toEqual(["412 tracks", ""]);
    expect([sourceCount({ ...source, label: "listen-only" }), sourceDetail({ ...source, label: "listen-only" })]).toEqual([
      "412 tracks",
      "skipped while you're live",
    ]);
    const reading: MusicSource = { ...source, status: { state: "scanning", done: 61, total: 96 } };
    expect([sourceCount(reading), sourceDetail(reading)]).toEqual(["", "Reading · 61 of 96 tracks"]);
  });

  it("sums the folders up on one chip", () => {
    const lost: MusicSource = { ...source, status: { state: "unreachable", why: "" } };
    const reading: MusicSource = { ...source, status: { state: "scanning", done: 0, total: null } };
    expect([[], [source], [source, reading], [source, lost], [lost]].map((f) => foldersLook(f).text)).toEqual([
      "No folders yet",
      "Connected",
      "Reading",
      "1 can't be reached",
      "Can't be reached",
    ]);
  });

  it("puts https:// on a bare address and leaves any other scheme for the Core to refuse", () => {
    expect(["radio.example", " https://radio.example/a ", "http://radio.example", "file:///c:/", ""].map(siteAddress)).toEqual([
      "https://radio.example",
      "https://radio.example/a",
      "http://radio.example",
      "file:///c:/",
      "",
    ]);
  });

  it("says what the web player and other apps play now", () => {
    const site = { id: "e", name: "Epidemic Sound", url: "https://www.epidemicsound.com/", preset: true, withdrawn: null, label: "stream" as const, hint: "" };
    const web = { on: true, sites: [site], open: "e", playing: true, title: "Greenhouse", artist: null, controls: true, noControls: null, problem: null };
    expect(webNow(web)).toBe("Epidemic Sound · playing Greenhouse");
    expect(webNow({ ...web, on: false })).toBe("");
    const apps = {
      available: true,
      why: null,
      on: true,
      follow: [{ id: "p", name: "Pretzel" }],
      found: [],
      now: { app: "Pretzel", title: "Tidewater", artist: "", playing: true },
    };
    expect(otherNow(apps)).toEqual({ live: true, text: "Tidewater · Pretzel" });
    expect(otherNow({ ...apps, now: { ...apps.now, playing: false } }).live).toBe(false);
  });

  it("says where the sound of the followed apps goes (decision 84)", () => {
    const known = { id: "Spotify.exe", name: "Spotify", exe: "spotify.exe" };
    const apps = { available: true, why: null, on: true, follow: [known], found: [], now: null };
    const mixer = (change: object): MixerState => ({ supported: true, on: true, channels: [], ...change }) as unknown as MixerState;
    expect(otherSound(apps, mixer({}))).toEqual({ text: "The sound goes to Music in the mixer.", link: "Open the mixer" });
    expect(otherSound(apps, mixer({ channels: [{ kind: "app", apps: [known] }] }))!.text).toBe("The sound goes to the mixer.");
    expect(otherSound({ ...apps, follow: [known, { id: "a!b", name: "Tunes" }, { id: "c!d", name: "Radio" }] }, mixer({}))!.text).toContain("Tunes and Radio");
    expect(otherSound(apps, mixer({ on: false }))!.text).toContain("The mixer is off");
    expect(otherSound(apps, mixer({ supported: false }))!.link).toBeNull();
    expect([otherSound({ ...apps, on: false }, mixer({})), otherSound({ ...apps, follow: [] }, mixer({})), otherSound(apps, null)]).toEqual([null, null, null]);
  });

  it("says what the starter music is, and how many of its tracks are in the library", () => {
    expect(starterWords()).toBe("61 lo-fi tracks · about 3 hours");
    expect(starterCount({ on: true, tracks: 61 })).toBe("61 tracks");
    // Switched on and not read yet: the row waits rather than saying none.
    expect(starterCount({ on: true, tracks: 0 })).toBe("");
    expect(starterCount({ on: false, tracks: 0 })).toBe("Off");
  });
});

describe("Settings' and routing's words (S-M12, S-M13, S-18)", () => {
  it("words the sliders and the Queues page's line", () => {
    expect([crossfadeWords(0), crossfadeWords(4), fadeWords(0), fadeWords(0.30000000000000004)]).toEqual(["Off", "4 s", "At once", "0.3 s"]);
    expect(duckLine(MUSIC_SETTINGS_DEFAULTS)).toBe("On: it goes down by 60%, then comes back up by itself.");
    expect(duckLine({ duck: false, duckBy: 0.6 })).toBe("Off: the music stays as loud as it was.");
  });

  it("names the scenes with the source and the ones without it", () => {
    expect([[], ["A"], ["A", "B"], ["A", "B", "C", "D"]].map(scenesWords)).toEqual([
      "It isn't in any of your scenes yet, so nobody hears it.",
      'In the scene "A".',
      'In the scenes "A" and "B".',
      'In the scene "A" and 3 others.',
    ]);
    const routing: MusicRouting = { source: "connected", scenes: ["A"], missingScenes: ["B", "C"], monitoring: false, listening: true, problem: null };
    expect(silentScenes(routing)).toBe('It isn\'t in "B" and "C", so the music can\'t be heard there.');
    // In no scene at all, or gone: the card says that already.
    expect(silentScenes({ ...routing, scenes: [] })).toBeNull();
    expect(silentScenes({ ...routing, source: "missing" })).toBeNull();
    // Music Home (UX-027): the source in none of the scenes, named.
    expect(missingSourceText({ ...routing, source: "missing", scenes: [], missingScenes: ["Starting Soon", "Live Scene", "BRB"] })).toBe(
      'The "ShowSteward Music" source isn\'t in any of your scenes ("Starting Soon", "Live Scene", "BRB"), so viewers hear nothing. You still hear it.',
    );
    expect(missingSourceText({ ...routing, source: "missing", scenes: [], missingScenes: ["A", "B", "C", "D", "E"] })).toMatch(/\("A", "B", "C" and 2 more\)/);
    expect(missingSourceText(routing)).toBeNull();
    expect(sourceLook({ ...routing, scenes: [] }).tone).toBe("warn");
    expect(sourceLook({ ...routing, source: "unknown" }).action).toBeNull();
  });
});

it("writes times and lengths", () => {
  expect([timeWords(72), timeWords(0), timeWords(3725)]).toEqual(["1:12", "0:00", "1:02:05"]);
  expect(lengthWords(0)).toBe("");
  expect(lengthWords(211_000)).toBe("3:31");
});

it("takes Connect Plex to the step the sign-in is at", () => {
  const plex: PlexState = { account: { status: "signed-out" }, servers: null, server: null, libraries: [], tellPlex: true, showPlaylists: true, problem: null };
  const signedIn = { ...plex, account: { status: "signed-in" as const, name: "mossy_owl" } };
  const attic = {
    id: "a",
    name: "Attic",
    owned: true,
    local: true,
    online: true,
    lastSeenAt: null,
    musicLibraries: 1,
    connection: "connected" as const,
    nextAttemptAt: null,
  };
  expect(plexStep(plex)).toBe("start");
  expect(plexStep({ ...plex, account: { status: "awaiting-approval", code: "K7QF", url: "https://app.plex.tv/auth", expiresAt: NOW } })).toBe("approve");
  expect(plexStep(signedIn)).toBe("server");
  expect(plexStep({ ...signedIn, server: attic, libraries: [library({ included: false })] })).toBe("libraries");
  expect(plexStep({ ...signedIn, server: attic, libraries: [library({})] })).toBe("connected");
  // Signed out by Plex: back to the start, whatever was set up.
  expect(plexStep({ ...plex, account: { status: "needs-sign-in", name: "mossy_owl", reason: "" }, server: attic, libraries: [library({})] })).toBe("start");
});
