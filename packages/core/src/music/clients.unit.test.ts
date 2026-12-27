/**
 * Playback clients: what V1's page and server did to stay in step, and the two labels.
 *
 * | Row | V1 behaviour                                                                  | ShowSteward                                                                         |
 * |-----|-------------------------------------------------------------------------------|-------------------------------------------------------------------------------------|
 * | C1  | Reports about an old track (by trackSeq) are ignored                          | Same, and position reports are checked too (V1 did not)                             |
 * | C2  | A source that joins mid-song starts where the music is (resync)               | Same, with the position worked out from the clock; an address about to run out is  |
 * |     |                                                                               | resolved again for the joining player only                                          |
 * | C3  | Only one player's reports count; an OBS source leads over Listen              | Same; a reconnecting player replaces its old connection; Listen leads a listen-only |
 * |     |                                                                               | track                                                                               |
 * | V1  | Separate Stream and Listen volumes, clamped; unreadable becomes 0.5           | Same                                                                                |
 * | D1  | Ducking, when switched on, goes to every music player                         | Same; overlapping alerts are counted, so music comes back after the last one        |
 * | 50  | (new) Nothing labelled "Do not stream" reaches the stream player, and nothing |                                                                                     |
 * |     | at all does with "Send music to stream" off                                   |                                                                                     |
 */
import { playbackCommandSchema } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { fakeTrack } from "./fakes.js";
import { createHarness } from "./harness.js";

const tracks = (...ids: string[]) => ids.map((id) => fakeTrack(id));
const inOrder = { shuffle: false, afterQueue: "stop" } as const;
const audioCommands = new Set(["load", "play", "pause", "seek"]);

describe("music clients: resync and reports (C1-C3)", () => {
  it("brings a player that joins or reconnects mid-track in at the live position, once", async () => {
    const h = await createHarness({ music: inOrder });
    const obs = h.attach("obs", "stream");
    h.music.addToQueue(tracks("a", "b"));
    await h.music.play();
    await h.time.advance(30_000);

    const listen = h.attach("listen", "listen");
    expect(listen.client.commands.map((c) => c.type)).toEqual(["role", "load"]);
    expect(listen.client.last("load")).toMatchObject({ seq: obs.seq(), positionSec: 30, playing: true });
    expect(listen.client.last("role")?.leader).toBe(false); // OBS leads

    // OBS reloads its browser source: same id, new connection. It gets one load where the music is.
    const obsAgain = h.attach("obs", "stream");
    expect(obsAgain.client.last("load")).toMatchObject({ positionSec: 30, playing: true });
    expect(obsAgain.client.last("role")?.leader).toBe(true);
    obs.report("ended"); // the old connection is gone: ignored
    await h.time.settle();
    expect(h.nowId()).toBe("a");

    // Paused: a joining player loads and stays paused.
    h.music.pause();
    expect(h.attach("listen-2", "listen").client.last("load")).toMatchObject({ playing: false, positionSec: 30 });
    expect(h.music.state().clients).toEqual({ stream: 1, listen: 2 });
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

  it("sends nothing to the stream with Send music to stream off, while Listen carries on", async () => {
    const h = await createHarness({ music: { ...inOrder, sendToStream: false } });
    const obs = h.attach("obs", "stream");
    const listen = h.attach("listen", "listen");
    h.music.addToQueue(tracks("a", "b"));
    await h.music.play();
    await h.finish(listen);
    expect(listen.client.last("load")?.track.title).toBe("Track b");
    expect(obs.client.commands.filter((c) => audioCommands.has(c.type))).toEqual([]);

    h.music.setSendToStream(true);
    expect(obs.client.last("load")?.track.title).toBe("Track b");
    h.music.setSendToStream(false);
    expect(obs.client.last("idle")?.reason).toBe("listen-only");
    expect(h.music.state().nowPlaying).toMatchObject({ status: "playing", onStream: false });
  });

  it("carries the sound settings to the players, and their changes", async () => {
    const h = await createHarness({ music: { ...inOrder, crossfadeSec: 4, levelling: true } });
    const obs = h.attach("obs", "stream");
    const sound = { crossfadeSec: 4, levelling: true, duckBy: 0.6, duckFadeSec: 0.3 };
    expect(obs.client.last("idle")).toMatchObject({ sound, cardMode: "change" });
    h.music.addToQueue(tracks("a"));
    await h.music.play();
    expect(obs.client.last("load")?.sound).toEqual(sound);
    expect(playbackCommandSchema.parse(obs.client.last("load"))).toEqual(obs.client.last("load"));

    h.music.setPreferences({ duckBy: 0.4, card: { always: true } });
    expect(obs.client.last("sound")).toEqual({ type: "sound", sound: { ...sound, duckBy: 0.4 } });
    expect(obs.client.last("card")).toEqual({ type: "card", cardMode: "always" });
    expect(h.music.state().settings.card).toMatchObject({ always: true, seconds: 8 });
    expect(() => h.music.setPreferences({ crossfadeSec: 99 })).toThrow("can't be used");
  });

  it("sends each player its own volume and counts overlapping ducks", async () => {
    const h = await createHarness({ music: inOrder });
    const obs = h.attach("obs", "stream");
    const listen = h.attach("listen", "listen");
    h.music.setVolumeFraction("stream", 0.8);
    // 40 is not 40%: refused, rather than played at full volume.
    for (const wrong of [40, -0.1, Number.NaN]) expect(() => h.music.setVolumeFraction("listen", wrong)).toThrow(/must be from 0 \(silent\) to 1 \(full\)/);
    h.music.setVolumeFraction("listen", 1);
    expect(obs.client.commands.filter((c) => c.type === "volume")).toEqual([{ type: "volume", volume: 0.8 }]);
    expect(listen.client.commands.filter((c) => c.type === "volume")).toEqual([{ type: "volume", volume: 1 }]);

    h.music.duck("alert-1");
    h.music.duck("alert-2");
    h.music.restore("alert-1");
    expect(h.attach("late", "listen").client.last("idle")).toMatchObject({ ducked: true, volume: 1 });
    h.music.restore("alert-2");
    expect(obs.client.commands.filter((c) => c.type === "duck")).toEqual([
      { type: "duck", ducked: true },
      { type: "duck", ducked: false },
    ]);

    h.music.setPreferences({ duck: false });
    h.music.duck();
    expect(listen.client.commands.filter((c) => c.type === "duck")).toHaveLength(2);
    // The setting is about alerts: a "lower music" key held by hand still lowers it.
    h.music.duck("key", { always: true });
    expect(listen.client.last("duck")).toMatchObject({ ducked: true });
    h.music.restore("key");
    expect(listen.client.last("duck")).toMatchObject({ ducked: false });
  });

  it("publishes now-playing state and events for other modules", async () => {
    const h = await createHarness({ music: inOrder });
    const seen: string[] = [];
    h.music.subscribe((s) => seen.push(`${s.nowPlaying.status}:${s.nowPlaying.track?.id ?? "-"}`));
    const obs = h.attach("obs", "stream");
    h.music.addToQueue(tracks("a", "b"));
    await h.music.play();
    obs.report("position", { positionSec: 3 });
    await h.finish(obs);

    expect(seen).toContain("loading:-");
    expect(seen).toContain("playing:a");
    expect(seen.at(-1)).toBe("playing:b");
    expect(h.music.state().nowPlaying).toMatchObject({ sourceName: "Test music", onStream: true, durationSec: 180 });
    expect(h.events.map((e) => e.type)).toEqual(["queue-changed", "queue-changed", "track-started", "track-ended", "queue-changed", "track-started"]);
  });
});
