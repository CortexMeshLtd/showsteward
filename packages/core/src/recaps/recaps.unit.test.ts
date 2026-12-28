import type { ShowsState } from "@showsteward/protocol";
import { describe, expect, it, vi } from "vitest";
import { recapNowArea, recapsArea } from "./area.js";
import { MIN, setupRecaps as setup, viewer, type RecapsHarness } from "./recaps.harness.js";
import { CREDITS_MS } from "./recaps.js";
import { quotesOf } from "./wild.js";

describe("recaps (S-45)", () => {
  it("counts a stream and says the recap is ready once the streamer ends it; private donations have no name", async () => {
    const t = await setup();
    t.goLive();
    await t.time.advance(30 * MIN);
    t.send("twitch.follow", { user: viewer("11", "mossy_owl") });
    t.send("twitch.follow", { user: viewer("12", "new_neighbour") });
    t.send("twitch.sub", { user: viewer("13", "Rookwood"), tier: 1, isGift: false });
    t.send("twitch.gift.batch", { user: viewer("14", "alexplays"), tier: 1, count: 5, cumulativeTotal: null });
    for (let i = 0; i < 5; i++) t.send("twitch.sub", { user: viewer(`2${i}`), tier: 1, isGift: true });
    t.send("donation.received", { provider: "kofi", donorName: "DeeDeeBricks", amount: { value: 20, currency: "GBP" }, message: "" });
    t.send("donation.received", { provider: "kofi", donorName: "Someone", amount: { value: 22, currency: "GBP" }, message: "" });
    t.send("twitch.cheer", { user: viewer("15", "tin_can_tom"), bits: 800, message: "" });
    t.send("twitch.raid", { user: viewer("16", "Kettle_Kat"), viewers: 42 });
    t.setViewers(143);
    await t.time.advance(MIN);
    await t.time.advance(150 * MIN);
    // The streamer ends it: OBS says its stream stopped, then Twitch says it ended.
    t.obsStopped();
    t.end();
    await t.time.settle();

    const { ready, recaps, live } = t.recaps.state();
    expect(live).toBe(false);
    expect(recaps).toHaveLength(1);
    expect(ready?.id).toBe(recaps[0]!.id);
    const recap = t.recaps.read(recaps[0]!.id)!;
    expect(recap).toMatchObject({
      followers: 2,
      subs: 6,
      gifted: 5,
      bits: 800,
      money: [{ currency: "GBP", value: 42 }],
      title: "Building the nether hub",
      category: "Minecraft",
    });
    expect(recap.minutes).toBe(181);
    expect(recap.viewers.most).toBe(143);
    expect(recap.thank.map((x) => `${x.name} · ${x.words}`)).toEqual([
      "alexplays · 5 gift subs",
      "DeeDeeBricks · £20.00",
      "Kettle_Kat · raid of 42",
      "tin_can_tom · 800 bits",
    ]);
    expect(JSON.stringify(recap)).not.toContain("Someone");
    expect(recap.moments).toEqual([expect.objectContaining({ kind: "raid", name: "Kettle_Kat", viewers: 42, welcomed: false })]);
    expect(t.notices).toEqual(["Your recap is ready: 3 h 01 min, 2 new followers"]);
    // The end credits keep the last stream's people until the next one.
    const credits = t.recaps.credits();
    expect(credits.followers.map((c) => c.name)).toEqual(["mossy_owl", "new_neighbour"]);
    expect(credits.subscribers).toEqual([{ name: "Rookwood", detail: "1 month" }]);
    expect(credits.gifted).toEqual([{ name: "alexplays", detail: "5" }]);
    expect(credits.supporters.map((c) => c.name)).toEqual(["DeeDeeBricks", "tin_can_tom"]);
    expect(credits.raids).toEqual([{ name: "Kettle_Kat", detail: "with 42 viewers" }]);
  });

  it("a stream that drops for under 10 minutes is one recap, said to be ready and told to Discord once, when it can't come back", async () => {
    const t = await setup();
    t.goLive();
    t.send("twitch.follow", { user: viewer("11") });
    await t.time.advance(20 * MIN);
    // A drop: Twitch says it ended, OBS didn't stop.
    t.end();
    await t.time.settle();
    expect(t.recaps.state().recaps).toHaveLength(1);
    expect(t.recaps.state().ready).toBeNull();
    expect(t.notices).toEqual([]);
    await t.time.advance(4 * MIN);
    t.goLive(true);
    await t.time.settle();
    // Back on air: it isn't over, so it isn't in the list beside "This stream's recap is made when it ends".
    expect(t.recaps.state()).toMatchObject({ live: true, recaps: [], ready: null });
    t.send("twitch.follow", { user: viewer("12") });
    await t.time.advance(30 * MIN);
    t.end();
    await t.time.settle();
    expect(t.recaps.state().recaps).toHaveLength(1);
    const recap = t.recaps.read(t.recaps.state().recaps[0]!.id)!;
    expect(recap.followers).toBe(2);
    expect(recap.minutes).toBe(50);
    expect(recap.segments).toHaveLength(2);
    expect(t.finished).toEqual([]);
    expect(t.notices).toEqual([]);
    await t.time.advance(10 * MIN);
    expect(t.notices).toEqual(["Your recap is ready: 50 min, 2 new followers"]);
    expect(t.recaps.state().ready).toMatchObject({ id: recap.id, endedAt: recap.endedAt });
    expect(t.finished).toEqual([{ title: "Building the nether hub", category: "Minecraft", durationMinutes: 50, newFollowers: 2, thanks: [] }]);
    await t.time.advance(60 * MIN);
    expect(t.finished).toHaveLength(1);
  });

  it("a new stream is a new recap, and its end credits start empty", async () => {
    const t = await setup();
    t.goLive();
    t.send("twitch.follow", { user: viewer("11", "first") });
    t.end();
    await t.time.advance(2 * 60 * MIN);
    t.goLive();
    await t.time.settle();
    expect(t.recaps.credits().followers).toEqual([]);
    t.send("twitch.follow", { user: viewer("12", "second") });
    t.end();
    await t.time.settle();
    expect(t.recaps.state().recaps).toHaveLength(2);
    expect(t.recaps.credits().followers.map((c) => c.name)).toEqual(["second"]);
  });

  it("counts nothing from tests or a rehearsal; a rehearsal's pretend people are in the end credits only while it runs", async () => {
    const t = await setup();
    t.goLive();
    t.send("twitch.follow", { user: viewer("11", "real") });
    t.send("twitch.follow", { user: viewer("12", "testy") }, { test: true });
    t.rehearse(true);
    t.send("twitch.follow", { user: viewer("13", "pretend") }, { rehearsal: true });
    expect(t.recaps.credits().followers.map((c) => c.name)).toEqual(["pretend"]);
    t.rehearse(false);
    expect(t.recaps.credits().followers.map((c) => c.name)).toEqual(["real"]);
    t.end();
    await t.time.settle();
    expect(t.recaps.read(t.recaps.state().recaps[0]!.id)!.followers).toBe(1);
  });

  it("someone banned leaves the end credits and the people to thank, and doesn't come back", async () => {
    const t = await setup();
    t.goLive();
    t.send("twitch.follow", { user: viewer("11", "troll") });
    t.send("twitch.cheer", { user: viewer("11", "troll"), bits: 100, message: "" });
    t.chat("11", "hello");
    t.send("twitch.ban", { user: viewer("11", "troll"), moderator: null, reason: "", permanent: false, durationSeconds: 600 });
    expect(t.recaps.credits().followers).toHaveLength(1);
    t.send("twitch.ban", { user: viewer("11", "troll"), moderator: null, reason: "", permanent: true, durationSeconds: null });
    t.send("twitch.follow", { user: viewer("11", "troll") });
    const credits = t.recaps.credits();
    expect([...credits.followers, ...credits.supporters, ...credits.chatters]).toEqual([]);
    t.end();
    await t.time.settle();
    expect(t.recaps.read(t.recaps.state().recaps[0]!.id)!.thank).toEqual([]);
  });

  it("chat going wild is a moment with one marker; one person sending a lot is not", async () => {
    const t = await setup();
    t.goLive();
    // Ten quiet minutes: two people a minute.
    for (let m = 0; m < 10; m++) {
      t.chat("1", "hi");
      t.chat("2", "hi");
      await t.time.advance(MIN);
    }
    for (let i = 0; i < 40; i++) t.chat("3", "spam spam");
    expect(t.markers).toEqual([]);
    for (let p = 10; p < 22; p++) t.chat(String(p), p % 2 ? "THE CHICKEN" : "noooo");
    await t.time.settle();
    expect(t.markers).toEqual(["Chat went wild"]);
    // Still wild a minute later, and again three minutes on: one moment, one marker.
    await t.time.advance(MIN);
    for (let p = 30; p < 45; p++) t.chat(String(p), "THE CHICKEN");
    await t.time.advance(3 * MIN);
    for (let p = 50; p < 65; p++) t.chat(String(p), "again");
    await t.time.settle();
    expect(t.markers).toEqual(["Chat went wild"]);
    t.end();
    await t.time.settle();
    const moments = t.recaps.read(t.recaps.state().recaps[0]!.id)!.moments;
    expect(moments).toHaveLength(1);
    expect(moments[0]).toMatchObject({ kind: "wild" });
    // It grew while chat stayed wild: the busiest minute's words and how busy.
    expect(moments[0]).toMatchObject({ quotes: ["THE CHICKEN"], times: 7 });
  });

  it("puts no marker with the switch off; with no past stream on Twitch the recap gives the times alone", async () => {
    const t = await setup();
    await t.recaps.saveSettings({ wildMarker: false });
    t.goLive();
    await t.time.advance(10 * MIN);
    for (let p = 10; p < 22; p++) t.chat(String(p), "wow");
    await t.time.settle();
    expect(t.markers).toEqual([]);
    await t.recaps.saveSettings({ wildMarker: true });
    await t.time.advance(6 * MIN);
    t.failMarkers(new Error("Twitch takes no markers: the stream isn't live, or past streams are switched off."));
    for (let p = 30; p < 45; p++) t.chat(String(p), "wow");
    await t.time.settle();
    t.end();
    await t.time.settle();
    const recap = t.recaps.read(t.recaps.state().recaps[0]!.id)!;
    expect(recap.moments.filter((m) => m.kind === "wild")).toHaveLength(2);
    // Get Videos has no past stream for it.
    expect(recap.noPastStreams).toBe(true);
    expect(await t.recaps.watch(recap.id, recap.moments[0]!.at)).toMatchObject({ ok: false, gone: false });
  });

  it("markers the streamer makes are moments", async () => {
    const t = await setup();
    t.goLive();
    await t.time.advance(MIN);
    t.pressMarker("try the long bridge again");
    t.end();
    await t.time.settle();
    const moments = t.recaps.read(t.recaps.state().recaps[0]!.id)!.moments;
    expect(moments.map(({ at: _at, ...m }) => m)).toEqual([{ kind: "marker", note: "try the long bridge again" }]);
  });

  it("adds up the running order's parts, planned and done", async () => {
    const t = await setup();
    const part = (id: string, name: string, minutes: number | null) => ({ id, name, things: [], minutes, movesOn: false });
    const show = {
      id: "sh-abcdef",
      name: "Normal",
      parts: [part("pt-aaaaaa", "Starting soon", 10), part("pt-bbbbbb", "Chat", null)],
      goLive: false,
      endStream: false,
    };
    const running = (p: string): NonNullable<ShowsState["running"]> => ({
      show: show.id,
      part: p,
      startedAt: 0,
      partStartedAt: 0,
      been: [],
      busy: false,
      staying: false,
      movesAt: null,
      waitsForPanic: false,
      problems: [],
    });
    const state = (p: string | null): ShowsState => ({
      shows: [{ show, rev: 1, missingScenes: [] }],
      picked: show.id,
      starting: false,
      goingLive: false,
      running: p ? running(p) : null,
      asking: null,
    });
    t.setShows(state("pt-aaaaaa"));
    t.goLive();
    await t.time.advance(12 * MIN);
    t.setShows(state("pt-bbbbbb"));
    await t.time.advance(31 * MIN);
    t.end();
    await t.time.settle();
    expect(t.recaps.read(t.recaps.state().recaps[0]!.id)!.parts).toEqual([
      { name: "Starting soon", plannedMinutes: 10, doneMinutes: 12 },
      { name: "Chat", plannedMinutes: null, doneMinutes: 31 },
    ]);
  });

  it("ShowSteward closed when the stream ended: the recap ends when it was last known to be on", async () => {
    const t = await setup();
    t.goLive();
    await t.time.advance(45 * MIN);
    const again = t.restart();
    await t.time.advance(3 * 60 * MIN);
    again.offline();
    await t.time.settle();
    const [entry] = t.recaps.state().recaps;
    expect(entry?.minutes).toBe(45);
  });

  it("keeps recaps as long as chosen, and deletes one from this computer", async () => {
    const t = await setup();
    t.goLive();
    t.end();
    await t.time.settle();
    await t.time.advance(120 * 24 * 60 * MIN);
    t.goLive();
    t.end();
    await t.time.settle();
    expect(t.recaps.state().recaps).toHaveLength(2);
    await t.recaps.saveSettings({ keep: "quarter" });
    expect(t.recaps.state().recaps).toHaveLength(1);
    const id = t.recaps.state().recaps[0]!.id;
    expect(await t.recaps.seen(id)).toMatchObject({ ok: true, state: { ready: null } });
    expect(await t.recaps.remove(id)).toMatchObject({ ok: true, state: { recaps: [] } });
    expect(await t.recaps.remove(id)).toMatchObject({ ok: false });
  });

  it("Watch on Twitch: a link to the moment; not reachable is not gone; gone is said and remembered", async () => {
    const t = await setup({ videos: [{ id: "2077", created_at: new Date(Date.UTC(2026, 11, 17, 12, 0, 20)).toISOString() }] });
    t.goLive();
    await t.time.advance(42 * MIN + 10_000);
    t.pressMarker("here");
    t.end();
    await t.time.settle();
    const recap = t.recaps.read(t.recaps.state().recaps[0]!.id)!;
    expect(recap.segments[0]!.video).toBe("2077");
    const at = recap.moments[0]!.at;
    expect(await t.recaps.watch(recap.id, at)).toEqual({ ok: true, url: "https://www.twitch.tv/videos/2077?t=0h42m0s" });
    t.setVideoThere("error");
    expect(await t.recaps.watch(recap.id, at)).toMatchObject({ ok: false, gone: false });
    t.setVideoThere(false);
    expect(await t.recaps.watch(recap.id, at)).toEqual({ ok: false, reason: "Twitch has deleted this past stream.", gone: true });
    expect(t.recaps.read(recap.id)!.pastStreamGone).toBe(true);
  });
});

/** Six regulars, one line each a minute: a steady, ordinary chat. */
async function steadyMinutes(t: RecapsHarness, minutes: number): Promise<void> {
  for (let m = 0; m < minutes; m++) {
    for (let p = 0; p < 6; p++) t.chat(String(p), `line ${m}`);
    await t.time.advance(MIN);
  }
}

describe("recaps: alerts played and commands used (S-01's last stream line)", () => {
  it("counts them only while live and not rehearsing, and carries them into the list's entry", async () => {
    const t = await setup();
    // Before the stream: nothing is counted.
    t.alertPlayed();
    t.commandUsed();
    t.goLive();
    await t.time.advance(MIN);
    for (let i = 0; i < 3; i++) t.alertPlayed();
    t.commandUsed();
    t.commandUsed();
    t.rehearse(true);
    t.alertPlayed();
    t.commandUsed();
    t.rehearse(false);
    await t.time.advance(10 * MIN);
    t.obsStopped();
    t.end();
    await t.time.settle();
    // After it ended: not counted in it.
    t.alertPlayed();
    const entry = t.recaps.state().recaps[0]!;
    expect(entry).toMatchObject({ alerts: 3, commands: 2 });
    expect(t.recaps.read(entry.id)).toMatchObject({ alerts: 3, commands: 2 });
  });

  it("a record kept before they were counted says not known, never 0", async () => {
    const t = await setup();
    t.goLive();
    await t.time.advance(MIN);
    // As a record written by an older ShowSteward reads: no counts in it.
    const now = t.settings.get(recapNowArea).now!;
    await t.settings.set(recapNowArea, { now: { ...now, alerts: null, commands: null } });
    t.alertPlayed();
    t.commandUsed();
    t.obsStopped();
    t.end();
    await t.time.settle();
    expect(t.recaps.state().recaps[0]).toMatchObject({ alerts: null, commands: null });
  });
});

describe("recaps, after the fourth review", () => {
  it("restarted mid-stream, or opened on a stream already live, ordinary chat isn't 'wild'; a real busy minute still is", async () => {
    const a = await setup();
    a.goLive();
    await steadyMinutes(a, 60);
    await a.close();
    // ShowSteward starts again on the same files, the same stream still live.
    const b = await setup({ fs: a.fs, time: a.time, last: a.last()!, live: true });
    b.goLive(true);
    await steadyMinutes(b, 6);
    await b.time.settle();
    expect(b.markers).toEqual([]);
    // Six minutes of hearing it: a real busy minute is still found.
    for (let p = 10; p < 40; p++) b.chat(String(p), "THE CHICKEN");
    await b.time.settle();
    expect(b.markers).toEqual(["Chat went wild"]);

    const start = Date.UTC(2026, 11, 17, 12) - 60 * MIN;
    const late = await setup({
      last: { channel: "1001", startedAt: start, since: start, endedAt: null, seenAt: start, title: "Building the nether hub", titleBefore: null },
      live: true,
    });
    late.bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: start, newStream: true, late: true } });
    await steadyMinutes(late, 4);
    await late.time.settle();
    expect(late.markers).toEqual([]);
  });

  it("chat bots that are mods aren't thanked in the end credits, and their timers don't make chat 'wild'", async () => {
    const t = await setup();
    t.goLive();
    t.chat("901", "Follow the socials!", ["moderator"], "Nightbot");
    t.chat("902", "Join the Discord!", ["moderator"], "StreamElements");
    t.chat("11", "hello", ["moderator"], "kind_mod");
    t.chat("12", "hi");
    const credits = t.recaps.credits();
    expect(credits.mods.map((c) => c.name)).toEqual(["kind_mod"]);
    expect(credits.chatters.map((c) => c.name)).toEqual(["kind_mod", "p12"]);
  });

  it("the streamer ending it says the recap is ready at once, also when OBS stops after Twitch's end; a new stream ends the message", async () => {
    const t = await setup();
    t.goLive();
    await t.time.advance(30 * MIN);
    t.end();
    await t.time.settle();
    expect(t.recaps.state().ready).toBeNull();
    t.obsStopped();
    await t.time.settle();
    expect(t.recaps.state().ready).not.toBeNull();
    expect(t.notices).toHaveLength(1);
    // Ten minutes on, it isn't said again.
    await t.time.advance(11 * MIN);
    expect(t.notices).toHaveLength(1);
    // Never opened or closed: the next stream ends it.
    await t.time.advance(24 * 60 * MIN);
    t.goLive();
    await t.time.settle();
    expect(t.recaps.state()).toMatchObject({ live: true, ready: null });
  });

  it("a stream back on air after the streamer ended it is said to be ready again at its real end, with its new end time", async () => {
    const t = await setup();
    t.goLive();
    await t.time.advance(30 * MIN);
    t.obsStopped();
    t.end();
    await t.time.settle();
    const first = t.recaps.state().ready!;
    await t.time.advance(3 * MIN);
    t.bus.publish({ type: "obs.stream.started", source: "obs", payload: {} });
    t.goLive(true);
    await t.time.settle();
    expect(t.recaps.state().ready).toBeNull();
    await t.time.advance(30 * MIN);
    t.obsStopped();
    t.end();
    await t.time.settle();
    const second = t.recaps.state().ready!;
    expect(second.id).toBe(first.id);
    expect(second.endedAt).toBeGreaterThan(first.endedAt);
    expect(t.notices).toHaveLength(2);
  });

  it("a marker Twitch refuses doesn't hide the past stream: with Get Videos listing it, every moment can be watched", async () => {
    const t = await setup({ videos: [{ id: "2077", created_at: new Date(Date.UTC(2026, 11, 17, 12, 0, 20)).toISOString() }] });
    t.failMarkers(new Error("Twitch could not add a marker: the stream is not live, or past broadcasts are switched off."));
    t.goLive();
    await steadyMinutes(t, 20);
    t.pressMarker("the boss fight");
    for (let p = 10; p < 40; p++) t.chat(String(p), "bye!");
    await t.time.settle();
    t.end();
    await t.time.settle();
    const recap = t.recaps.read(t.recaps.state().recaps[0]!.id)!;
    expect(recap.noPastStreams).toBe(false);
    expect(recap.segments[0]!.video).toBe("2077");
    const marker = recap.moments.find((m) => m.kind === "marker")!;
    expect(await t.recaps.watch(recap.id, marker.at)).toMatchObject({ ok: true });
  });

  it("thanks every raider, welcomed or not, except one banned during the stream (the owner's answer, 2026-12-20)", async () => {
    const t = await setup();
    t.goLive();
    t.send("twitch.raid", { user: viewer("16", "Kettle_Kat"), viewers: 42 });
    t.send("twitch.raid", { user: viewer("17", "TrollChannel"), viewers: 300 });
    t.recaps.welcomed({ name: "Kettle_Kat", at: t.time.clock.now().getTime() });
    t.send("twitch.raid", { user: viewer("18", "QuietFriend"), viewers: 3 });
    t.send("twitch.ban", { user: viewer("17", "TrollChannel"), moderator: null, reason: "", permanent: true, durationSeconds: null });
    expect(t.recaps.credits().raids.map((c) => c.name)).toEqual(["Kettle_Kat", "QuietFriend"]);
    t.obsStopped();
    t.end();
    await t.time.advance(11 * MIN);
    expect(t.finished.map((f) => f.thanks)).toEqual([["Kettle_Kat", "QuietFriend"]]);
    const recap = t.recaps.read(t.recaps.state().recaps[0]!.id)!;
    expect(recap.moments.filter((m) => m.kind === "raid").map((m) => [m.name, m.kind === "raid" && m.welcomed])).toEqual([
      ["Kettle_Kat", true],
      ["TrollChannel", false],
      ["QuietFriend", false],
    ]);
  });

  it("recaps saved by a newer ShowSteward: the state says so, for the page's banner", async () => {
    const a = await setup();
    a.goLive();
    a.end();
    await a.time.settle();
    await a.close();
    const path = [...a.fs.files.keys()].find((p) => /[\\/]recaps\.json$/.test(p))!;
    a.fs.files.set(path, JSON.stringify({ ...(JSON.parse(a.fs.files.get(path)!) as object), schemaVersion: 99 }));
    const b = await setup({ fs: a.fs, time: a.time });
    expect(b.settings.status(recapsArea).state).toBe("too-new");
    expect(b.recaps.state()).toMatchObject({ newer: true, unreadable: false });
    expect(a.recaps.state()).toMatchObject({ newer: false, unreadable: false });
  });

  it("with 2,000 recaps kept for ever, the newest stream's recap is kept and the oldest goes", async () => {
    const t = await setup();
    await t.recaps.saveSettings({ keep: "forever" });
    t.goLive();
    await t.time.advance(30 * MIN);
    t.end();
    await t.time.settle();
    const one = t.recaps.read(t.recaps.state().recaps[0]!.id)!;
    const day = 86_400_000;
    const many = Array.from({ length: 2000 }, (_, i) => ({
      ...one,
      id: `rc-old${String(i).padStart(6, "0")}`,
      startedAt: one.startedAt - (i + 1) * day,
      endedAt: one.endedAt - (i + 1) * day,
    }));
    await t.settings.set(recapsArea, { recaps: many, ready: null });
    await t.time.advance(day);
    t.goLive();
    await t.time.advance(60 * MIN);
    t.obsStopped();
    t.end();
    await t.time.settle();
    const list = t.recaps.state().recaps;
    expect(list).toHaveLength(2000);
    expect(list[0]!.startedAt).toBeGreaterThan(one.startedAt);
    expect(list.at(-1)!.id).toBe("rc-old001998");
    expect(t.recaps.state().ready?.id).toBe(list[0]!.id);
  });

  it("deleting the last stream's recap deletes the names its record kept for the end credits, and it isn't posted or put back", async () => {
    const t = await setup();
    t.goLive();
    t.send("twitch.follow", { user: viewer("11", "mossy_owl") });
    t.send("donation.received", { provider: "kofi", donorName: "DeeDeeBricks", amount: { value: 20, currency: "GBP" }, message: "" });
    t.chat("12", "hello");
    await t.time.advance(30 * MIN);
    t.end();
    await t.time.settle();
    const id = t.recaps.state().recaps[0]!.id;
    expect(await t.recaps.remove(id)).toMatchObject({ ok: true, state: { recaps: [] } });
    await t.settings.flush();
    const files = [...t.fs.files.entries()].filter(([p]) => p.includes("recap"));
    expect(files.length).toBeGreaterThan(0);
    for (const [, text] of files) for (const name of ["mossy_owl", "DeeDeeBricks", "p12"]) expect(text).not.toContain(name);
    expect(t.recaps.credits().followers).toEqual([]);
    await t.time.advance(11 * MIN);
    expect(t.finished).toEqual([]);
    expect(t.recaps.state().recaps).toEqual([]);
  });
});

describe("what chat said (S-45)", () => {
  it("quotes what two or more people said, most first, never commands", () => {
    const line = (who: string, text: string, at = 0) => ({ who, text, at });
    expect(
      quotesOf([
        line("a", "noooo"),
        line("b", "THE CHICKEN"),
        line("c", "the chicken!"),
        line("g", "The Chicken"),
        line("d", "!so x"),
        line("e", "!so x"),
        line("f", "noooo"),
      ]),
    ).toEqual(["THE CHICKEN", "noooo"]);
    expect(quotesOf([line("a", "hi"), line("a", "hi")])).toEqual([]);
  });
});

describe("recaps: what waits to be saved, and what doesn't (PERF-03)", () => {
  /** How often the record was saved, and what a crash now would leave: the settings, without what is held. */
  const watchSaves = (t: Awaited<ReturnType<typeof setup>>) => {
    const spy = vi.spyOn(t.settings, "set");
    return { count: () => spy.mock.calls.filter(([area]) => area === recapNowArea).length, kept: () => t.settings.get(recapNowArea).now! };
  };

  it("1,500 people new in chat are a handful of saves and one telling of the credits a second", async () => {
    const t = await setup();
    t.goLive();
    await t.time.settle();
    const saves = watchSaves(t);
    const told: { at: number; chatters: number }[] = [];
    t.recaps.onCredits(() => told.push({ at: t.time.clock.now().getTime(), chatters: t.recaps.credits().chatters.length }));
    for (let second = 0; second < 30; second++) {
      for (let i = 0; i < 50; i++) t.chat(`${second * 50 + i + 100}`, "hello");
      await t.time.advance(1_000);
    }
    expect(t.recaps.credits().chatters).toHaveLength(1_500);
    expect(told.length).toBeGreaterThanOrEqual(29);
    for (const [i, one] of told.slice(1).entries()) expect(one.at - told[i]!.at).toBeGreaterThanOrEqual(CREDITS_MS);
    expect(told.at(-1)?.chatters).toBe(1_500);
    await t.time.advance(MIN);
    expect(saves.count()).toBeLessThanOrEqual(5);
    expect(saves.kept().credits.chatters).toHaveLength(1_500);
  });

  it("a follow, a sub, bits, a raid, money and a ban are saved at once, with whoever chatted before them", async () => {
    const t = await setup();
    t.goLive();
    await t.time.settle();
    const { kept } = watchSaves(t);
    t.chat("900", "hello");
    t.alertPlayed();
    expect(kept().credits.chatters).toEqual([]);
    t.send("twitch.follow", { user: viewer("1") });
    expect(kept()).toMatchObject({ followers: 1, alerts: 1 });
    expect(kept().credits.chatters).toHaveLength(1);
    t.send("twitch.sub", { user: viewer("2"), tier: 1, isGift: false });
    expect(kept().subs).toBe(1);
    t.send("twitch.cheer", { user: viewer("3"), bits: 500, message: "" });
    expect(kept().bits).toBe(500);
    t.send("twitch.raid", { user: viewer("4", "Kettle_Kat"), viewers: 42 });
    expect(kept().moments).toHaveLength(1);
    t.send("donation.received", { provider: "kofi", donorName: "tin_can_tom", amount: { value: 5, currency: "GBP" }, message: "" });
    expect(kept().money).toEqual([{ currency: "GBP", value: 5 }]);
    t.send("twitch.ban", { user: viewer("900"), moderator: null, reason: "", permanent: true, durationSeconds: null });
    expect(kept().credits.chatters).toEqual([]);
  });

  it("closed in the middle of a stream, everybody who chatted is still there when it opens again", async () => {
    const a = await setup();
    a.goLive();
    await a.time.settle();
    a.chat("7", "hello");
    a.commandUsed();
    await a.close();
    const b = await setup({ fs: a.fs, time: a.time, last: a.last()!, live: true });
    b.goLive(true);
    b.chat("8", "hello");
    b.obsStopped();
    b.end();
    await b.time.settle();
    expect(b.recaps.credits().chatters.map((c) => c.name)).toEqual(["p7", "p8"]);
    expect(b.recaps.state().recaps).toHaveLength(1);
    expect(b.recaps.state().recaps[0]).toMatchObject({ commands: 1 });
  });

  it("someone with no name isn't in the credits, and doesn't stop the rest from being saved", async () => {
    const t = await setup();
    t.goLive();
    await t.time.settle();
    const { kept } = watchSaves(t);
    t.chat("5", "hello", undefined, "");
    t.chat("6", "hello");
    await t.time.advance(MIN);
    expect(kept().credits.chatters.map((c) => c.name)).toEqual(["p6"]);
  });
});
