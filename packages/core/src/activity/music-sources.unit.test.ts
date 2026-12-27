/**
 * D-01: a Plex server or a music folder that goes away and comes back, in Activity. The watch and the real
 * Activity list together, as the Core joins them, so "one line per drop-out" is tested where it is decided.
 */
import type { MusicSource, PlexState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, type MemoryFileSystem } from "../settings/index.js";
import { createActivity, createMusicSourceWatch } from "./index.js";

const start = Date.UTC(2026, 11, 22, 19, 0);

function plexState(connection: "connecting" | "connected" | "offline" | null, account: PlexState["account"]["status"] = "signed-in", id = "abc123"): PlexState {
  return {
    account:
      account === "signed-in"
        ? { status: account, name: "comedymonkey" }
        : account === "needs-sign-in"
          ? { status: account, name: "comedymonkey", reason: "Ended." }
          : { status: "signed-out" },
    servers: null,
    server:
      connection === null
        ? null
        : {
            id,
            name: "Attic",
            owned: true,
            local: true,
            online: connection === "connected",
            lastSeenAt: null,
            musicLibraries: 1,
            connection,
            nextAttemptAt: null,
            route: null,
          },
    libraries: [],
    tellPlex: true,
    showPlaylists: true,
    problem: null,
  };
}

const folder = (status: MusicSource["status"], id = "local/f1", name = "E:\\Music\\Lo-fi"): MusicSource => ({
  id,
  provider: "local",
  name,
  label: "stream",
  note: "",
  tracks: 12,
  status,
  network: false,
  unplayable: 0,
});

async function setUp(fs: MemoryFileSystem = createMemoryFileSystem(), rehearsing = false) {
  let now = start;
  let n = 0;
  const activity = createActivity({
    dataRoot: "/data",
    fs,
    clock: { now: () => new Date(now) },
    logger: silentLogger,
    newId: () => `id${++n}`,
    rehearsing: () => rehearsing,
  });
  await activity.load();
  const watch = createMusicSourceWatch((note) => activity.noteMusicSource(note), now);
  const lines = () => activity.list().map((e) => [e.words.map((w) => w.text).join(""), e.offer, e.test] as const);
  return { activity, watch, lines, fs, later: (ms: number) => (now += ms) };
}

describe("music sources in Activity (D-01)", () => {
  it("lists a Plex server going offline once with Fix, and its return, and the Fix goes when it is back", async () => {
    const t = await setUp(createMemoryFileSystem(), true);
    t.watch.plex(plexState("connecting"));
    t.watch.plex(plexState("connected"));
    expect(t.lines()).toEqual([]); // nothing was wrong
    t.later(60_000);
    t.watch.plex(plexState("offline"));
    // Retried every 30 seconds, and connecting again by hand: still the one line.
    t.watch.plex(plexState("offline"));
    t.watch.plex(plexState("connecting"));
    t.watch.plex(plexState("offline"));
    // Real, during a rehearsal too (lesson 140).
    expect(t.lines()).toEqual([['Plex server "Attic" went offline. Its tracks were skipped.', "plex", false]]);
    expect(t.activity.list()[0]).toMatchObject({ group: "system", tone: "err", icon: "alert" });
    t.later(60_000);
    t.watch.plex(plexState("connected"));
    expect(t.lines()).toEqual([
      ['Plex server "Attic" is back.', null, false],
      ['Plex server "Attic" went offline. Its tracks were skipped.', null, false],
    ]);
    // A sign-in that ended is not the server going offline.
    t.watch.plex(plexState("offline", "needs-sign-in"));
    expect(t.lines()).toHaveLength(2);
  });

  it("does not list a drop-out again after a restart, lists its return, and signing out takes the Fix away", async () => {
    const first = await setUp();
    first.watch.plex(plexState("offline"));
    await first.activity.stop();
    // ShowSteward starts again with the server still away: no second line.
    const second = await setUp(first.fs);
    second.watch.plex(plexState("connecting"));
    second.watch.plex(plexState("offline"));
    expect(second.lines()).toEqual([['Plex server "Attic" went offline. Its tracks were skipped.', "plex", false]]);
    second.later(1000);
    second.watch.plex(plexState("connected"));
    expect(second.lines()[0]).toEqual(['Plex server "Attic" is back.', null, false]);

    second.later(1000);
    second.watch.plex(plexState("offline"));
    second.watch.plex(plexState(null, "signed-out"));
    expect(second.lines()).toHaveLength(3);
    expect(second.lines()[0]).toEqual(['Plex server "Attic" went offline. Its tracks were skipped.', null, false]);
    // Signed in again later and the server is there: it was never "back" from a drop-out still on the list.
    second.watch.plex(plexState("connected"));
    expect(second.lines()).toHaveLength(3);
  });

  it("lists a music folder that can't be reached with why and a Fix to its page, and nothing before it was looked at", async () => {
    const t = await setUp();
    // From the last run: says nothing either way.
    t.watch.sources([folder({ state: "ready", checkedAt: start - 3_600_000, addedToday: 0 })]);
    t.watch.sources([folder({ state: "scanning", done: 0, total: null })]);
    expect(t.lines()).toEqual([]);
    t.watch.sources([folder({ state: "unreachable", why: "The drive isn't plugged in." })]);
    t.watch.sources([folder({ state: "unreachable", why: "The folder isn't there any more." })]);
    expect(t.lines()).toEqual([['Music folder "E:\\Music\\Lo-fi" can\'t be reached. Its tracks were skipped.', "music-folder", false]]);
    expect(t.activity.list()[0]).toMatchObject({ detail: "The drive isn't plugged in.", source: "local/f1" });
    t.later(1000);
    t.watch.sources([folder({ state: "scanning", done: 3, total: 12 })]);
    t.watch.sources([folder({ state: "ready", checkedAt: start + 1000, addedToday: 0 })]);
    expect(t.lines().slice(0, 2)).toEqual([
      ['Music folder "E:\\Music\\Lo-fi" is back.', null, false],
      ['Music folder "E:\\Music\\Lo-fi" can\'t be reached. Its tracks were skipped.', null, false],
    ]);

    // Away again, then removed: its Fix goes, and nothing more is said.
    const long = `\\\\nas\\${"share\\".repeat(30)}Lo-fi`;
    t.later(1000);
    t.watch.sources([
      folder({ state: "unreachable", why: "The network folder can't be reached." }),
      folder({ state: "unreachable", why: "Gone." }, "local/f2", long),
    ]);
    expect(t.lines()[0]?.[0]).toBe(`Music folder "…${long.slice(-79)}" can't be reached. Its tracks were skipped.`);
    t.watch.sources([folder({ state: "unreachable", why: "The network folder can't be reached." })]);
    expect(
      t
        .lines()
        .slice(0, 2)
        .map(([, offer]) => offer),
    ).toEqual([null, "music-folder"]);
    expect(t.lines()).toHaveLength(4);
  });
});
