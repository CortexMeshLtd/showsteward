/** The players that connect: an address that runs out, reports that come late, and what never goes to the stream. */

import { describe, expect, it } from "vitest";
import { fakeTrack } from "./fakes.js";
import { createHarness } from "./harness.js";

const tracks = (...ids: string[]) => ids.map((id) => fakeTrack(id));
const inOrder = { shuffle: false, afterQueue: "stop" } as const;
const audioCommands = new Set(["load", "play", "pause", "seek"]);

describe("music clients: resync and reports (C1-C3)", () => {
  it("carries the sound settings to the players, and their changes", async () => {
    const h = await createHarness({ music: { ...inOrder, crossfadeSec: 4, levelling: true } });
    const obs = h.attach("obs", "stream");
    const sound = { crossfadeSec: 4, levelling: true, duckBy: 0.6, duckFadeSec: 0.3 };
    expect(obs.client.last("idle")).toMatchObject({ sound, cardMode: "change" });
    h.music.addToQueue(tracks("a"));
    await h.music.play();
    expect(obs.client.last("load")?.sound).toEqual(sound);

    h.music.setPreferences({ duckBy: 0.4, card: { always: true } });
    expect(obs.client.last("sound")).toEqual({ type: "sound", sound: { ...sound, duckBy: 0.4 } });
    expect(obs.client.last("card")).toEqual({ type: "card", cardMode: "always" });
  });

  it("gets a fresh address for a joining player when the old one is about to run out", async () => {
    const h = await createHarness({ music: inOrder, expiresInMs: 120_000 });
    const first = h.attach("listen", "listen");
    h.music.addToQueue(tracks("a"));
    await h.music.play();
    await h.time.advance(100_000);
    const sent = first.client.commands.length;

    const late = h.attach("listen-2", "listen");
    await h.time.settle();
    expect(h.provider.resolved).toEqual(["a", "a"]);
    expect(late.client.last("load")).toMatchObject({ url: "fake://fake/a?n=2", positionSec: 100 });
    expect(first.client.commands).toHaveLength(sent); // the player already playing is left alone
  });

  it("ignores a late report about an old track, and reports from a player that does not lead", async () => {
    const h = await createHarness({ music: inOrder });
    const listen = h.attach("listen", "listen");
    const other = h.attach("listen-2", "listen");
    h.music.addToQueue(tracks("a", "b", "c"));
    await h.music.play();
    const oldSeq = listen.seq();
    await h.music.next();
    await h.time.advance(5_000);

    listen.connection.report({ type: "ended", seq: oldSeq });
    listen.connection.report({ type: "position", seq: oldSeq, positionSec: 170 });
    listen.connection.report({ type: "error", seq: oldSeq });
    await h.time.settle();
    expect(h.music.state().nowPlaying).toMatchObject({ track: { id: "b" }, positionSec: 5, status: "playing" });

    other.report("ended"); // not the leader
    await h.time.settle();
    expect(h.nowId()).toBe("b");

    listen.report("position", { positionSec: 12, durationSec: 200 });
    expect(h.music.state().nowPlaying).toMatchObject({ positionSec: 12, durationSec: 200 });

    // The leader leaves: the other player takes over.
    listen.connection.detach();
    expect(other.client.last("role")?.leader).toBe(true);
    await h.finish(other);
    expect(h.nowId()).toBe("c");
  });
});

describe("music clients: labels, volumes, ducking and now-playing (50, V1, D1)", () => {
  it("never sends a track labelled Do not stream to the stream player", async () => {
    const h = await createHarness({ music: inOrder });
    const obs = h.attach("obs", "stream");
    const listen = h.attach("listen", "listen");
    const secret = fakeTrack("own-music", { source: "private" });
    h.music.addToQueue([fakeTrack("a"), secret, fakeTrack("b")]);
    await h.music.play();
    expect(obs.client.last("load")?.track.title).toBe("Track a");
    expect(obs.client.last("role")?.leader).toBe(true);

    // Labelled while it plays: OBS goes quiet at once, Listen carries on without a reload and leads. And back again.
    await h.time.advance(10_000);
    const loads = listen.client.commands.filter((c) => c.type === "load").length;
    h.label("a", "listen-only");
    expect(obs.client.last("idle")?.reason).toBe("listen-only");
    expect(listen.client.last("role")?.leader).toBe(true);
    expect(h.music.state().nowPlaying.onStream).toBe(false);
    h.label("a", "stream");
    expect(obs.client.last("load")).toMatchObject({ positionSec: 10, track: { title: "Track a" } });
    expect(listen.client.commands.filter((c) => c.type === "load")).toHaveLength(loads);

    // One source kept for listening: OBS goes idle for it whatever happens meanwhile.
    h.label("private", "listen-only");
    const before = obs.client.commands.length;
    await h.finish(obs);
    expect(h.nowId()).toBe("own-music");
    h.music.pause();
    await h.music.play();
    h.music.seek(20);
    h.music.stop();
    await h.music.play();
    const during = obs.client.commands.slice(before);
    expect(during.filter((c) => audioCommands.has(c.type))).toEqual([]);
    expect(JSON.stringify(obs.client.commands)).not.toContain("own-music");
    expect(listen.client.last("seek")?.positionSec).toBe(20);
    expect(h.events).toContainEqual({ type: "track-started", track: secret, onStream: false });

    await h.finish(listen); // Listen leads a track that isn't for the stream
    expect(obs.client.last("load")?.track.title).toBe("Track b");
  });

  it("refuses a volume that is not from 0 to 1, rather than playing 40 at full volume", async () => {
    const h = await createHarness({ music: inOrder });
    for (const wrong of [40, -0.1, Number.NaN]) expect(() => h.music.setVolumeFraction("listen", wrong)).toThrow(/must be from 0 \(silent\) to 1 \(full\)/);
  });
});
