/**
 * Regulars (D-48, S-46): chat on the bus -> the store -> Activity's quiet line, the card and the list, with the
 * real settings store, the real list of who has chatted and the real Activity list, across a restart.
 */
import { REGULARS_FORGET_ONCE_MS, REGULARS_LIMITS, type ActivityEntry } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActivity } from "../activity/index.js";
import { createEventBus, createSeenChatters, seenChattersArea } from "../engine/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { ownRolesArea, regularsArea, viewerRecordsArea } from "./area.js";
import { awayWords, createRegulars, WATCH_TICK_MS, type RegularsDeps } from "./regulars.js";

const CHANNEL = "1001";
const OTHER = "2002";
const DAY = 24 * 60 * 60_000;
const WEEK = 7 * DAY;

interface World {
  channel: string | null;
  /** The live stream's `since`, or null when off air. */
  stream: number | null;
  rehearsing: boolean;
}

async function start(fs: MemoryFileSystem, world: World, time = createFakeTime(), extra: Partial<RegularsDeps> = {}) {
  const settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [seenChattersArea, regularsArea, viewerRecordsArea, ownRolesArea],
    fs,
  });
  await settings.open();
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const seen = createSeenChatters({ settings, logger: silentLogger, channel: () => world.channel, setTimer: () => () => undefined });
  const activity = createActivity({ dataRoot: "/d", fs, clock: time.clock, logger: silentLogger, setTimer: () => () => undefined });
  await activity.load();
  const rehearsalListeners = new Set<(on: boolean) => void>();
  const channelListeners = new Set<() => void>();
  const regulars = createRegulars({
    settings,
    logger: silentLogger,
    clock: time.clock,
    channel: () => world.channel,
    stream: () => world.stream,
    neverCounted: (person) => seen.neverFirstTime(person) !== null,
    knownBefore: (id) => seen.seen(id),
    forgetChatter: (id) => seen.forgetOne(id),
    watchChannel: (l) => (channelListeners.add(l), () => void channelListeners.delete(l)),
    rehearsal: {
      active: () => world.rehearsing,
      subscribe: (l) => (rehearsalListeners.add(l), () => void rehearsalListeners.delete(l)),
    },
    activity,
    setTimer: (fn, ms) => time.schedule(fn, ms),
    ...extra,
  });
  // As in app/core.ts: regulars hear a message before the list of who has chatted notes it.
  bus.subscribe((event, meta) => regulars.heard(event, meta), { types: ["chat.message", "twitch.ban"] });
  bus.subscribe((event) => {
    const user = (event.payload as { user?: { id: string; login: string; displayName: string } }).user;
    if (event.type === "chat.message" && user) seen.see({ ...user, roles: [], subTier: undefined, isFollower: undefined });
  });
  let n = 0;
  const say = (name: string, text = "hello", options: { test?: boolean; rehearsal?: boolean; id?: string; fromShowSteward?: boolean } = {}) =>
    bus.publish(
      {
        type: "chat.message",
        source: "twitch",
        payload: {
          messageId: `m${++n}`,
          user: { id: options.id ?? `id-${name.toLowerCase()}`, login: name.toLowerCase(), displayName: name, roles: [] },
          text,
          fromShowSteward: options.fromShowSteward ?? false,
        },
      },
      { test: options.test === true, rehearsal: options.rehearsal === true },
    );
  const ban = (name: string, permanent = true, meta: { rehearsal?: boolean } = {}) =>
    bus.publish(
      {
        type: "twitch.ban",
        source: "twitch",
        payload: {
          user: { id: `id-${name.toLowerCase()}`, login: name.toLowerCase(), displayName: name },
          moderator: null,
          reason: "",
          permanent,
          durationSeconds: permanent ? null : 600,
        },
      },
      { rehearsal: meta.rehearsal === true },
    );
  /** Twitch's sign-in changes to another channel (or to nobody). */
  const signIn = (channel: string | null): void => {
    world.channel = channel;
    channelListeners.forEach((l) => l());
  };
  const backs = (): ActivityEntry[] => activity.list().filter((e) => e.id.startsWith("regular:"));
  const said = (e: ActivityEntry): string => e.words.map((w) => (w.bold ? `*${w.text}*` : w.text)).join("");
  const stop = async (): Promise<void> => {
    await regulars.stop();
    await seen.stop();
    await activity.stop();
    await settings.flush();
  };
  return {
    time,
    settings,
    regulars,
    activity,
    seen,
    say,
    ban,
    signIn,
    backs,
    said,
    stop,
    rehearse: (on: boolean) => {
      world.rehearsing = on;
      rehearsalListeners.forEach((l) => l(on));
    },
  };
}

const now = (app: { time: { clock: { now(): Date } } }): number => app.time.clock.now().getTime();

/** A stream of `hours` on air, starting now: `world.stream` is set to it. */
async function aStream(app: Awaited<ReturnType<typeof start>>, world: World, chat: () => void): Promise<void> {
  world.stream = now(app);
  chat();
  await app.time.advance(2 * 60 * 60_000);
  world.stream = null;
}

describe("who chats (D-48, S-46)", () => {
  it("keeps a name, the dates and each stream once, by Twitch id, and never what was said", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    const firstAt = now(app);
    await aStream(app, world, () => {
      app.say("mossy_owl", "my castle has a moat now");
      app.say("mossy_owl", "and a drawbridge");
    });
    expect(app.regulars.person("id-mossy_owl").person).toMatchObject({ name: "mossy_owl", firstSeen: firstAt, before: false, streams: 1, lastHere: firstAt });

    // A new name on Twitch, the same id: the note stays.
    expect(await app.regulars.setNote({ id: "id-mossy_owl", login: "mossy_owl", name: "mossy_owl" }, "Building a castle.")).toMatchObject({ ok: true });
    await app.time.advance(DAY);
    await aStream(app, world, () => app.say("Owl_of_Moss", "new name, same me", { id: "id-mossy_owl" }));
    expect(app.regulars.person("id-mossy_owl").person).toMatchObject({ name: "Owl_of_Moss", login: "owl_of_moss", note: "Building a castle.", streams: 2 });

    // Not kept: tests, the pretend audience, ShowSteward's own lines, the streamer and chat bots. A real viewer while a rehearsal runs is (REH4-3).
    world.stream = now(app);
    app.say("Owl_of_Moss", "good evening", { id: "id-mossy_owl" });
    expect(app.regulars.person("id-mossy_owl").person?.streams).toBe(3);
    app.say("tester", "x", { test: true });
    app.say("pretend", "x", { rehearsal: true });
    world.rehearsing = true;
    app.say("during", "x");
    world.rehearsing = false;
    app.say("ShowSteward", "x", { fromShowSteward: true });
    app.say("comedymonkey", "x", { id: CHANNEL });
    app.say("Nightbot", "x");
    for (const id of ["id-tester", "id-pretend", "id-showsteward", CHANNEL, "id-nightbot"]) expect(app.regulars.person(id).person, id).toBeNull();
    expect(app.regulars.person("id-during").person).toMatchObject({ name: "during" });

    await app.stop();
    const written = [...fs.files.values()].join("\n");
    expect(written).toContain("Owl_of_Moss");
    for (const text of ["moat", "drawbridge", "same me"]) expect(written).not.toContain(text);

    // After a restart, the same stream counts once.
    const again = await start(fs, world, app.time);
    again.say("Owl_of_Moss", "still here", { id: "id-mossy_owl" });
    expect(again.regulars.person("id-mossy_owl").person).toMatchObject({ streams: 3, note: "Building a castle." });
    again.say("Owl_of_Moss", "and again", { id: "id-mossy_owl" });
    expect(again.regulars.person("id-mossy_owl").person?.streams).toBe(3);
    await again.stop();
  });

  it("says when somebody was here before ShowSteward kept dates, and a deleted person starts again", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    // The list of who has chatted already had Rookwood.
    app.seen.see({ id: "id-rookwood", login: "rookwood", displayName: "Rookwood", roles: [], subTier: undefined, isFollower: undefined });
    const keptFrom = now(app);
    app.say("tin_can_tom");
    await app.time.advance(DAY);
    app.say("Rookwood");
    app.say("new_neighbour");
    expect(app.regulars.person("id-rookwood").person).toMatchObject({ before: true, firstSeen: keptFrom });
    expect(app.regulars.person("id-new_neighbour").person).toMatchObject({ before: false, firstSeen: keptFrom + DAY, lastTime: null });

    expect(await app.regulars.forget("id-rookwood")).toMatchObject({ ok: true });
    expect(app.regulars.person("id-rookwood").person).toBeNull();
    expect(app.seen.seen("id-rookwood")).toBe(false);
    await app.time.advance(DAY);
    app.say("Rookwood");
    expect(app.regulars.person("id-rookwood").person).toMatchObject({ before: false, firstSeen: keptFrom + 2 * DAY });
    await app.stop();
  });
});

describe("a regular is back (D-48)", () => {
  async function regular(name: string, streams: number, note = "") {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    for (let i = 0; i < streams; i++) {
      await aStream(app, world, () => app.say(name));
      await app.time.advance(DAY);
    }
    if (note) await app.regulars.setNote({ id: `id-${name}`, login: name, name }, note);
    return { app, world };
  }

  it("adds a quiet line with the note when a regular chats after the time away, once a visit", async () => {
    const { app, world } = await regular("mossy_owl", 5, "Building a castle. Asked about the dog.");
    await app.time.advance(5 * WEEK);
    await aStream(app, world, () => {
      app.say("mossy_owl");
      app.say("mossy_owl");
      // Not a regular yet.
      app.say("tin_can_tom");
    });
    expect(app.backs().map(app.said)).toEqual(["*mossy_owl* is back after 5 weeks"]);
    expect(app.backs()[0]).toMatchObject({
      group: "other",
      icon: "user",
      offer: "open-card",
      detail: '"Building a castle. Asked about the dog."',
      person: { id: "id-mossy_owl", login: "mossy_owl", name: "mossy_owl" },
    });
    // D-48's card: "Last time" is the visit before this one. The next day's stream is another visit.
    await app.time.advance(DAY);
    world.stream = now(app);
    const lastTime = app.regulars.person("id-mossy_owl").person?.lastHere;
    app.say("mossy_owl");
    expect(app.regulars.person("id-mossy_owl").person?.lastTime).toBe(lastTime);
    await app.stop();
  });

  it("stays quiet before the time away, for a few streams, when switched off, and for somebody banned since", async () => {
    const { app, world } = await regular("alexplays", 5);
    await app.time.advance(3 * WEEK);
    await aStream(app, world, () => app.say("alexplays"));
    expect(app.backs()).toEqual([]);

    // S-46's own numbers.
    await app.regulars.saveSettings({ tellMe: true, awayWeeks: 2, regularAfter: 10 });
    await app.time.advance(3 * WEEK);
    await aStream(app, world, () => app.say("alexplays"));
    expect(app.backs()).toEqual([]);
    await app.regulars.saveSettings({ tellMe: false, awayWeeks: 2, regularAfter: 5 });
    await app.time.advance(3 * WEEK);
    await aStream(app, world, () => app.say("alexplays"));
    expect(app.backs()).toEqual([]);

    await app.regulars.saveSettings({ tellMe: true, awayWeeks: 2, regularAfter: 5 });
    app.ban("alexplays", false); // a timeout is not a ban
    app.ban("alexplays");
    await app.time.advance(3 * WEEK);
    await aStream(app, world, () => app.say("alexplays"));
    expect(app.backs()).toEqual([]);
    // Unbanned, they chatted: next time they are back, they are announced.
    await app.time.advance(3 * WEEK);
    await aStream(app, world, () => app.say("alexplays"));
    expect(app.backs().map(app.said)).toEqual(["*alexplays* is back after 3 weeks"]);
    await app.stop();
  });

  it("is said in plain words", () => {
    expect([2 * WEEK, 4 * WEEK + 3 * DAY, 8 * WEEK + 6 * DAY, 10 * WEEK, 200 * DAY, 400 * DAY, 800 * DAY].map(awayWords)).toEqual([
      "2 weeks",
      "4 weeks",
      "8 weeks",
      "2 months",
      "6 months",
      "a year",
      "2 years",
    ]);
  });
});

describe("notes, the list and deleting (S-46)", () => {
  it("saves a note before it answers, keeps nothing during a rehearsal, and deletes everything about somebody", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    const told: number[] = [];
    app.regulars.subscribe((s) => told.push(s.withNote));
    // Somebody pressed in the chatters list, who has not chatted: the note starts their record.
    const who = { id: "id-deedeebricks", login: "deedeebricks", name: "DeeDeeBricks" };
    expect(await app.regulars.setNote(who, "Loves the nether.")).toMatchObject({ ok: true, state: { withNote: 1, all: 1 } });
    expect([...fs.files].find(([name]) => name.endsWith("viewer-records.json"))?.[1]).toContain("Loves the nether.");
    expect(told.at(-1)).toBe(1);

    world.rehearsing = true;
    app.rehearse(true);
    expect(app.regulars.state().rehearsal).toBe(true);
    const refused = await app.regulars.setNote(who, "changed");
    expect(refused.ok === false && refused.reason).toContain("rehearsal");
    world.rehearsing = false;
    app.rehearse(false);
    expect(app.regulars.person(who.id).person?.note).toBe("Loves the nether.");

    // Back after a while, so Activity has a line about them; then everything goes, the backup and the line too.
    for (let i = 0; i < 5; i++) {
      await aStream(app, world, () => app.say("DeeDeeBricks"));
      await app.time.advance(DAY);
    }
    await app.time.advance(5 * WEEK);
    await aStream(app, world, () => app.say("DeeDeeBricks"));
    expect(app.backs()).toHaveLength(1);
    await app.activity.flush();
    expect(await app.regulars.forget(who.id)).toMatchObject({ ok: true, state: { withNote: 0, all: 0 } });
    expect(app.backs()).toEqual([]);
    await app.stop();
    expect([...fs.files.values()].join("\n")).not.toMatch(/nether|DeeDeeBricks/);
  });

  it("lists everyone, with a note, or regulars only, finds by name or note, orders them, and keeps another channel's apart", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    for (let i = 0; i < 5; i++) {
      await aStream(app, world, () => {
        app.say("Rookwood");
        if (i < 2) app.say("tin_can_tom");
        if (i === 4) app.say("alexplays");
      });
      await app.time.advance(DAY);
    }
    await app.regulars.setNote({ id: "id-alexplays", login: "alexplays", name: "alexplays" }, "Birthday 12 June. Gifts a lot.");
    const names = (show: "all" | "note" | "regulars", find = "", order: "last" | "streams" | "first" | "name" = "last") =>
      app.regulars.list({ find, show, role: null, order }).people.map((p) => p.name);
    // S-46 (decision record 63): All is everyone; Regulars only, those in at least 5 streams.
    expect(names("all")).toEqual(["Rookwood", "alexplays", "tin_can_tom"]);
    expect(names("regulars")).toEqual(["Rookwood"]);
    expect(names("note")).toEqual(["alexplays"]);
    expect(names("all", "GIFTS")).toEqual(["alexplays"]);
    expect(names("all", "rook")).toEqual(["Rookwood"]);
    expect(names("all", "", "streams")).toEqual(["Rookwood", "tin_can_tom", "alexplays"]);
    expect(names("all", "", "first")).toEqual(["Rookwood", "tin_can_tom", "alexplays"]);
    expect(names("all", "", "name")).toEqual(["alexplays", "Rookwood", "tin_can_tom"]);
    expect(app.regulars.state()).toMatchObject({ all: 3, withNote: 1, regulars: 1, never: 0, channel: true });

    // Another channel signs in: none of these are theirs. Signed out, the last channel used is shown.
    world.channel = OTHER;
    expect(names("all")).toEqual([]);
    app.say("tin_can_tom");
    world.channel = null;
    expect(app.regulars.state().channel).toBe(true);
    // The last channel used: only tin_can_tom chatted there.
    expect(app.regulars.list({ find: "", show: "all", role: null, order: "last" }).found).toBe(1);
    world.channel = CHANNEL;
    expect(names("all")).toEqual(["Rookwood", "alexplays", "tin_can_tom"]);
    await app.stop();
  });

  it("forgets people who came once and have no note a year later, and keeps the rest", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    await aStream(app, world, () => {
      app.say("once");
      app.say("noted");
      app.say("twice");
    });
    await app.time.advance(DAY);
    await aStream(app, world, () => app.say("twice"));
    await app.regulars.setNote({ id: "id-noted", login: "noted", name: "noted" }, "Came for the redstone.");
    await app.time.advance(REGULARS_FORGET_ONCE_MS + DAY);
    app.say("someone");
    await app.regulars.flush();
    await app.stop();
    const again = await start(fs, world, app.time);
    expect(["id-once", "id-noted", "id-twice"].map((id) => again.regulars.person(id).person?.name ?? null)).toEqual([null, "noted", "twice"]);
    await again.stop();
  });
});

describe("the fourth review's faults stay fixed (REG4)", () => {
  const files = (fs: MemoryFileSystem): string => [...fs.files.values()].join("\n");

  it("REG4-1: Delete everything about them deletes them from every channel's book, the backup included", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    const who = { id: "id-mossy", login: "mossy", name: "mossy" };
    await app.regulars.setNote(who, "Lives at 12 Elm Road, do not mention on stream");
    // The streamer's second channel: the same viewer chats there and gets a note too.
    app.signIn("3003");
    app.say("mossy");
    await app.regulars.setNote(who, "second channel note");
    expect(await app.regulars.forget(who.id)).toMatchObject({ ok: true });
    await app.stop();
    expect(files(fs)).not.toMatch(/Elm Road|second channel note/);
    // Back on the first channel, nothing is left either.
    world.channel = CHANNEL;
    const again = await start(fs, world, app.time);
    expect(again.regulars.person(who.id).person).toBeNull();
    expect(again.seen.seen(who.id)).toBe(false);
    await again.stop();
  });

  it("puts a deleted mod's note back only in the records of the channel it came from", async () => {
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(createMemoryFileSystem(), world);
    const who = { id: "id-mossy", login: "mossy", name: "mossy" };
    await app.regulars.setModNote(who, { userId: "77", login: "pixel", name: "Pixel" }, "First channel's note");
    const { removed } = await app.regulars.removeModNote(who.id, "77");
    expect(removed).toMatchObject({ channel: CHANNEL, note: { text: "First channel's note" } });
    app.signIn("3003");
    app.say("mossy");
    expect(await app.regulars.restoreModNote(who, removed!)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("another channel's records") as unknown,
    });
    expect(app.regulars.person(who.id).person?.modNotes ?? []).toEqual([]);
    // Back on its own channel, Undo still works.
    app.signIn(CHANNEL);
    expect(await app.regulars.restoreModNote(who, removed!)).toMatchObject({ ok: true });
    expect(app.regulars.person(who.id).person?.modNotes?.map((n) => n.text)).toEqual(["First channel's note"]);
    await app.stop();
  });

  it("REG4-2: past five channels, the one used longest ago keeps only the people with a note or a role, and goes when it has none", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    const kept = () => Object.fromEntries(app.settings.get(viewerRecordsArea).channels.map((c) => [c.channel, c.people.map((p) => p.name)]));
    app.say("alex");
    app.say("passing");
    await app.regulars.setNote({ id: "id-alex", login: "alex", name: "alex" }, "Birthday 12 June");
    for (const ch of ["c2", "c3", "c4", "c5"]) {
      app.signIn(ch);
      app.say("somebody");
    }
    await app.regulars.flush();
    // Five channels: every book is whole.
    expect(kept()).toEqual({ [CHANNEL]: ["alex", "passing"], c2: ["somebody"], c3: ["somebody"], c4: ["somebody"], c5: ["somebody"] });

    // A sixth: the first keeps only who has a note. A seventh: c2, with nobody to keep, goes.
    app.signIn("c6");
    app.say("somebody");
    await app.regulars.flush();
    expect(kept()).toEqual({ [CHANNEL]: ["alex"], c2: ["somebody"], c3: ["somebody"], c4: ["somebody"], c5: ["somebody"], c6: ["somebody"] });
    app.signIn("c7");
    app.say("somebody");
    await app.regulars.flush();
    expect(Object.keys(kept())).toEqual([CHANNEL, "c3", "c4", "c5", "c6", "c7"]);

    // Signed in to again, it has its note, and is the one used last: nothing more of it goes.
    app.signIn(CHANNEL);
    expect(app.regulars.person("id-alex").person?.note).toBe("Birthday 12 June");
    app.say("passing");
    await app.regulars.flush();
    expect(app.settings.get(viewerRecordsArea).channels.map((c) => c.channel)).toEqual(["c4", "c5", "c6", "c7", CHANNEL]);
    expect(kept()[CHANNEL]).toEqual(["alex", "passing"]);
    await app.stop();
  });

  it("a file with more than five whole books, from before they were trimmed, is trimmed as it is read", () => {
    const person = (name: string, note: string) => ({ id: `id-${name}`, login: name, name, note, firstSeen: 1, lastHere: 1, streams: 3, roles: [] });
    const people = [person("alex", "Birthday 12 June"), person("passing", "")];
    const all = ["c1", "c2", "c3", "c4", "c5", "c6"].map((channel) => ({ channel, startedAt: 1, people }));
    const read = viewerRecordsArea.parse({ channels: all }).channels;
    expect(read.map((c) => [c.channel, c.people.length])).toEqual([
      ["c1", 1],
      ["c2", 2],
      ["c3", 2],
      ["c4", 2],
      ["c5", 2],
      ["c6", 2],
    ]);
  });

  it("REG4-3: hello in the offline chat and the stream that starts after it are one visit", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    for (let i = 0; i < 5; i++) {
      await aStream(app, world, () => app.say("mossy"));
      await app.time.advance(DAY);
    }
    const lastVisit = app.regulars.person("id-mossy").person!.lastHere;
    await app.time.advance(5 * WEEK);
    app.say("mossy", "early!");
    await app.time.advance(10 * 60_000);
    world.stream = now(app);
    app.say("mossy", "hype");
    // Still "5 weeks ago" on the card, one line in Activity, and the stream counted.
    expect(app.regulars.person("id-mossy").person).toMatchObject({ lastTime: lastVisit, streams: 6 });
    expect(app.backs().map(app.said)).toEqual(["*mossy* is back after 5 weeks"]);
    await app.stop();
  });

  it("REG4-5: a full book drops somebody who came once before a regular who has been away", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    const t = now(app);
    const kept = (id: string, streams: number, lastHere: number, note = "") => ({
      id,
      login: id,
      name: id,
      note,
      firstSeen: t - 50 * WEEK,
      before: false,
      lastHere,
      previous: null,
      streams,
      chatStreams: streams,
      lastStream: lastHere,
      banned: false,
      watchMinutes: 0,
      messages: 0,
      firstChat: lastHere,
      streamMinutes: 0,
      streamMessages: 0,
      roles: [],
    });
    const people = [
      kept("regular", 40, t - 6 * WEEK),
      kept("noted", 1, t - 40 * WEEK, "Came for the redstone."),
      kept("twice", 2, t - 30 * WEEK),
      kept("oldest-once", 1, t - 2 * WEEK),
      ...Array.from({ length: REGULARS_LIMITS.people - 4 }, (_, i) => kept(`once${i}`, 1, t - WEEK)),
    ];
    await app.settings.set(viewerRecordsArea, { channels: [{ channel: CHANNEL, startedAt: t - 50 * WEEK, people }] });
    world.stream = t;
    app.say("raider", "hi from the raid");
    // The one who came once and was here longest ago went; nobody else.
    expect(["regular", "noted", "twice", "oldest-once", "id-raider"].map((id) => app.regulars.person(id).person !== null)).toEqual([
      true,
      true,
      true,
      false,
      true,
    ]);
    app.say("regular", "I'm back!", { id: "regular" });
    expect(app.backs().map(app.said)).toEqual(["*regular* is back after 6 weeks"]);
    await app.stop();
  }, 30_000);

  it("REG4-6: signing in to another channel tells every window at once", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    await app.regulars.setNote({ id: "id-a", login: "a", name: "a" }, "note on a");
    await app.regulars.setNote({ id: "id-b", login: "b", name: "b" }, "note on b");
    const told: number[] = [];
    app.regulars.subscribe((s) => told.push(s.all));
    app.signIn("3003");
    expect(told).toEqual([0]);
    // The same sign-in told again (a token refreshed) is not a change.
    app.signIn("3003");
    app.signIn(CHANNEL);
    expect(told).toEqual([0, 2]);
    await app.stop();
  });

  it("REG4-7: a changed or emptied note changes Activity's line, on screen and on disk", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    for (let i = 0; i < 5; i++) {
      await aStream(app, world, () => app.say("mossy"));
      await app.time.advance(DAY);
    }
    const mossy = { id: "id-mossy", login: "mossy", name: "mossy" };
    await app.regulars.setNote(mossy, "Going through a divorce");
    await app.time.advance(5 * WEEK);
    await aStream(app, world, () => app.say("mossy"));
    expect(app.backs()[0]?.detail).toBe('"Going through a divorce"');
    const replaced: boolean[] = [];
    app.activity.subscribe((_, replace) => replaced.push(replace));
    await app.regulars.setNote(mossy, "Building a castle.");
    expect(app.backs()[0]?.detail).toBe('"Building a castle."');
    expect(await app.regulars.setNote(mossy, "")).toMatchObject({ ok: true });
    expect(app.backs()[0]).not.toHaveProperty("detail");
    expect(app.backs().map(app.said)).toEqual(["*mossy* is back after 5 weeks"]);
    expect(replaced).toEqual([true, true]);
    await app.activity.flush();
    await app.stop();
    const activityFile = [...fs.files].find(([name]) => name.endsWith("activity.json"))?.[1];
    expect(activityFile).toContain("is back after 5 weeks");
    expect(activityFile).not.toMatch(/divorce|castle/);
  });

  it("REG4-8: a note on somebody who has never chatted keeps no dates until their first message", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    const lurker = { id: "id-lurker", login: "lurker", name: "lurker" };
    await app.regulars.setNote(lurker, "Watches every stream, never talks");
    expect(app.regulars.person(lurker.id).person).toMatchObject({ firstSeen: null, lastHere: null, lastTime: null, before: false, streams: 0 });
    // Listed with the others, after everybody with a date.
    app.say("tin_can_tom");
    await app.regulars.setNote({ id: "id-tin_can_tom", login: "tin_can_tom", name: "tin_can_tom" }, "Mods on Sundays.");
    expect(app.regulars.list({ find: "", show: "note", role: null, order: "last" }).people.map((p) => p.name)).toEqual(["tin_can_tom", "lurker"]);
    expect(app.regulars.list({ find: "", show: "note", role: null, order: "first" }).people.map((p) => p.name)).toEqual(["tin_can_tom", "lurker"]);
    // Kept across a restart.
    await app.stop();
    const again = await start(fs, world, app.time);
    expect(again.regulars.person(lurker.id).person).toMatchObject({ firstSeen: null, lastHere: null, note: "Watches every stream, never talks" });
    // Their first message gives them their dates.
    await again.time.advance(DAY);
    const at = now(again);
    world.stream = at;
    again.say("lurker");
    expect(again.regulars.person(lurker.id).person).toMatchObject({ firstSeen: at, lastHere: at, lastTime: null, streams: 1 });
    // A note was all there was on somebody who never chatted: emptying it leaves nothing.
    const quiet = { id: "id-quiet", login: "quiet", name: "quiet" };
    await again.regulars.setNote(quiet, "x");
    await again.regulars.setNote(quiet, "");
    expect(again.regulars.person(quiet.id).person).toBeNull();
    await again.stop();
  });

  it("REG4-9: a real ban during a rehearsal counts; a pretend one doesn't", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    for (let i = 0; i < 5; i++) {
      await aStream(app, world, () => {
        app.say("troll");
        app.say("friend");
      });
      await app.time.advance(DAY);
    }
    app.rehearse(true);
    app.ban("troll"); // a moderator's real ban on Twitch
    app.ban("friend", true, { rehearsal: true }); // the pretend audience's
    app.rehearse(false);
    await app.time.advance(5 * WEEK);
    await aStream(app, world, () => {
      app.say("troll");
      app.say("friend");
    });
    expect(app.backs().map(app.said)).toEqual(["*friend* is back after 5 weeks"]);
    await app.stop();
  });

  it("REG4-10: during a rehearsal deleting somebody and the settings really happen, and notes wait", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    await app.regulars.setNote({ id: "id-a", login: "a", name: "a" }, "note");
    app.rehearse(true);
    expect(app.regulars.state().rehearsal).toBe(true);
    expect(await app.regulars.setNote({ id: "id-a", login: "a", name: "a" }, "changed")).toMatchObject({ ok: false });
    expect(await app.regulars.forget("id-a")).toMatchObject({ ok: true, state: { withNote: 0 } });
    const settings = { tellMe: false, awayWeeks: 2, regularAfter: 1 };
    expect(await app.regulars.saveSettings(settings)).toMatchObject({ ok: true, state: { settings } });
    app.rehearse(false);
    await app.stop();
    const again = await start(fs, world, app.time);
    expect(again.regulars.person("id-a").person).toBeNull();
    expect(again.regulars.state().settings).toEqual(settings);
    await again.stop();
  });
});

describe("viewer records (decision record 63, S-46, D-09)", () => {
  const lurker = { id: "id-quiet_quill", login: "quiet_quill", displayName: "quiet_quill" };
  const chatter = { id: "id-mossy_owl", login: "mossy_owl", displayName: "mossy_owl" };

  it("counts watch time every 5 minutes from Twitch's list, messages only while live, and lurkers with 0 messages", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    let inChat: { ok: true; chatters: (typeof lurker)[] } | { ok: false; reason: string } = { ok: true, chatters: [lurker, chatter] };
    const app = await start(fs, world, createFakeTime(), { chatters: () => Promise.resolve(inChat) });
    const stopWatching = app.regulars.start();
    // Off air: a message keeps the dates but is not counted, and nobody watches.
    app.say("mossy_owl", "hello before the stream");
    await app.time.advance(10 * 60_000);
    expect(app.regulars.person(chatter.id).person).toMatchObject({ messages: 0, watchMinutes: 0, firstChat: now(app) - 10 * 60_000 });
    expect(app.regulars.person(lurker.id).person).toBeNull();

    world.stream = now(app);
    // The first look only starts the count: minutes before it are not known to be watched.
    await app.time.advance(60_000);
    expect(app.regulars.person(lurker.id).person).toBeNull();
    await app.time.advance(5 * 60_000);
    expect(app.regulars.person(lurker.id).person).toMatchObject({ watchMinutes: 5, messages: 0, firstChat: null, streams: 1, streamMinutes: 5 });
    app.say("mossy_owl", "!lurk");
    app.say("mossy_owl", "this is the cosiest stream");
    // A rehearsal's pretend chat and a test count nothing.
    app.say("mossy_owl", "pretend", { rehearsal: true });
    app.say("mossy_owl", "test", { test: true });
    expect(app.regulars.person(chatter.id).person).toMatchObject({ messages: 2, streamMessages: 2, watchMinutes: 5, streams: 1 });
    // Twitch can't say who is in chat: those who chatted since the last count are there for certain.
    inChat = { ok: false, reason: "Twitch did not answer" };
    await app.time.advance(5 * 60_000);
    expect(app.regulars.person(chatter.id).person).toMatchObject({ watchMinutes: 10 });
    expect(app.regulars.person(lurker.id).person).toMatchObject({ watchMinutes: 5 });
    expect(app.regulars.state()).toMatchObject({ all: 2, never: 1 });
    expect(app.regulars.list({ find: "", show: "never", role: null, order: "last" }).people.map((p) => p.name)).toEqual(["quiet_quill"]);
    expect(app.regulars.list({ find: "", show: "all", role: null, order: "watch" }).people.map((p) => p.name)).toEqual(["mossy_owl", "quiet_quill"]);
    expect(app.regulars.list({ find: "", show: "all", role: null, order: "messages" }).people.map((p) => p.name)).toEqual(["mossy_owl", "quiet_quill"]);

    // The stream ends: "this stream" is 0, the totals stay, and they survive a restart. Never what was said.
    world.stream = null;
    inChat = { ok: true, chatters: [lurker, chatter] };
    await app.time.advance(20 * 60_000);
    expect(app.regulars.person(chatter.id).person).toMatchObject({ watchMinutes: 10, messages: 2, streamMinutes: 0, streamMessages: 0 });
    stopWatching();
    await app.stop();
    expect([...fs.files.values()].join("\n")).not.toContain("cosiest");
    const again = await start(fs, world, app.time);
    expect(again.regulars.person(lurker.id).person).toMatchObject({ watchMinutes: 5, messages: 0, firstChat: null });
    await again.stop();
  });

  it("a regular is somebody who chatted in enough streams: one who comes back only watching gets the quiet line, one who only ever watched never does", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const regular = { id: "id-mossy_owl", login: "mossy_owl", displayName: "mossy_owl" };
    const app = await start(fs, world, createFakeTime(), { chatters: () => Promise.resolve({ ok: true, chatters: [lurker, regular] }) });
    await app.regulars.saveSettings({ tellMe: true, awayWeeks: 2, regularAfter: 1 });
    const stopWatching = app.regulars.start();
    world.stream = now(app);
    app.say("mossy_owl", "hello", { id: regular.id });
    app.say("mossy_owl", "still here", { id: regular.id });
    await app.time.advance(6 * 60_000);
    // Two messages in one stream are one stream chatted in; watching alone is none.
    expect(app.regulars.list({ find: "", show: "regulars", role: null, order: "last" }).people.map((p) => p.name)).toEqual(["mossy_owl"]);
    expect(app.regulars.state()).toMatchObject({ all: 2, regulars: 1, never: 1 });
    world.stream = null;
    stopWatching();
    await app.time.advance(3 * WEEK);
    const watchAgain = app.regulars.start();
    world.stream = now(app);
    await app.time.advance(6 * 60_000);
    expect(app.backs().map(app.said)).toEqual(["*mossy_owl* is back after 3 weeks"]);
    expect(app.regulars.person(lurker.id).person).toMatchObject({ streams: 2, watchMinutes: 10, regular: false });
    expect(app.regulars.person(regular.id).person).toMatchObject({ streams: 2, watchMinutes: 10, regular: true });
    watchAgain();
    await app.stop();
  });

  it("brings version 1 records across: their first message is their first-seen day, and counts start from nothing", async () => {
    const first = Date.UTC(2026, 2, 3);
    const v1 = JSON.stringify({
      schemaVersion: 1,
      data: {
        channels: [
          {
            channel: CHANNEL,
            startedAt: first,
            people: [
              {
                id: "42",
                login: "alexplays",
                name: "alexplays",
                note: "Gifts a lot.",
                firstSeen: first,
                before: false,
                lastHere: first + WEEK,
                previous: null,
                streams: 6,
                lastStream: first,
                banned: false,
              },
              {
                id: "77",
                login: "lurker",
                name: "lurker",
                note: "Never talks",
                firstSeen: null,
                before: false,
                lastHere: null,
                previous: null,
                streams: 0,
                lastStream: null,
                banned: false,
              },
            ],
          },
        ],
      },
    });
    const fs = createMemoryFileSystem({ "/s/viewer-records.json": v1 });
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    expect(app.regulars.person("42").person).toMatchObject({
      note: "Gifts a lot.",
      streams: 6,
      regular: true,
      firstChat: first,
      watchMinutes: 0,
      messages: 0,
      roles: [],
    });
    expect(app.regulars.person("77").person).toMatchObject({ firstChat: null, note: "Never talks" });
    await app.stop();
  });

  it("roles: made, renamed, given and taken, kept with a person a year on, and deleted from everyone", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const dropped: string[] = [];
    const app = await start(fs, world, createFakeTime(), {
      roleUsedBy: () => ({ commands: ["!hug", "!songrequest"], rules: [] }),
      dropRole: (id) => {
        dropped.push(id);
        return Promise.resolve();
      },
    });
    const made = await app.regulars.saveRole({ name: " Friend ", colour: "teal" });
    if (!made.ok || !made.role) throw new Error("not made");
    const friend = made.role;
    expect(friend).toMatchObject({ name: "Friend", colour: "teal" });
    expect(await app.regulars.saveRole({ name: "friend", colour: "blue" })).toMatchObject({
      ok: false,
      reason: "You already have a role called Friend. Two roles can't share a name.",
    });
    expect(await app.regulars.saveRole({ name: "", colour: "blue" })).toMatchObject({ ok: false, reason: "Give the role a name." });
    const artist = await app.regulars.saveRole({ name: "Artist", colour: "purple" });
    if (!artist.ok || !artist.role) throw new Error("not made");

    // Given to somebody ShowSteward hasn't seen: no dates until they are.
    const owl = { id: "id-mossy_owl", login: "mossy_owl", name: "mossy_owl" };
    expect(await app.regulars.giveRole(owl, artist.role.id, true)).toMatchObject({ ok: true });
    expect(await app.regulars.giveRole(owl, friend.id, true)).toMatchObject({ ok: true });
    // Roles show in the order they were made, whatever order they were given in.
    expect(app.regulars.person(owl.id).person).toMatchObject({ roles: [friend.id, artist.role.id], firstSeen: null });
    expect(app.regulars.rolesOf(owl.id)).toEqual([artist.role.id, friend.id]);
    expect(app.regulars.state().roles).toEqual([
      { ...friend, people: 1 },
      { ...artist.role, people: 1 },
    ]);
    expect(app.regulars.list({ find: "", show: "all", role: friend.id, order: "last" }).people.map((p) => p.name)).toEqual(["mossy_owl"]);
    // Renamed and recoloured: the id stays.
    expect(await app.regulars.saveRole({ id: friend.id, name: "Old friend", colour: "green" })).toMatchObject({
      ok: true,
      role: { id: friend.id, name: "Old friend" },
    });
    expect(app.regulars.roleName(friend.id)).toBe("Old friend");

    // Somebody who came once, with a role and no note, is still here a year on.
    await aStream(app, world, () => app.say("once"));
    await app.regulars.giveRole({ id: "id-once", login: "once", name: "once" }, friend.id, true);
    await app.time.advance(400 * DAY);
    await app.stop();
    const again = await start(fs, world, app.time, {
      roleUsedBy: () => ({ commands: ["!hug"], rules: [] }),
      dropRole: (id) => {
        dropped.push(id);
        return Promise.resolve();
      },
    });
    expect(again.regulars.person("id-once").person).toMatchObject({ roles: [friend.id] });

    // Not during a rehearsal.
    again.rehearse(true);
    expect(await again.regulars.giveRole(owl, friend.id, false)).toMatchObject({ ok: false });
    again.rehearse(false);

    expect(again.regulars.roleUse(friend.id)).toEqual({ people: 2, commands: ["!hug"], rules: [] });
    expect(await again.regulars.deleteRole(friend.id)).toMatchObject({ ok: true });
    expect(dropped).toEqual([friend.id]);
    expect(again.regulars.person(owl.id).person).toMatchObject({ roles: [artist.role.id] });
    // Their role was all that kept them, a year after their only stream: now they are forgotten.
    expect(again.regulars.person("id-once").person).toBeNull();
    expect(again.regulars.state().roles.map((r) => r.name)).toEqual(["Artist"]);
    // Taking the last role off somebody never seen leaves nothing to keep.
    expect(await again.regulars.giveRole(owl, artist.role.id, false)).toMatchObject({ ok: true });
    expect(again.regulars.person(owl.id).person).toBeNull();
    await again.stop();
  });

  it("a chat lookup's facts are the asker's own dates and counts, never a note or a role", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    await aStream(app, world, () => app.say("alexplays"));
    await app.regulars.setNote({ id: "id-alexplays", login: "alexplays", name: "alexplays" }, "Birthday 12 June.");
    const facts = app.regulars.facts("id-alexplays");
    expect(facts).toEqual({ firstSeen: expect.any(Number) as number, before: false, streams: 1, watchMinutes: 0, messages: 1 });
    expect(JSON.stringify(facts)).not.toContain("Birthday");
    expect(app.regulars.facts("id-nobody")).toBeNull();
    await app.stop();
  });
});

describe("who has talked this stream (D-10)", () => {
  it("lists this stream's talkers by their messages, without lurkers, bots or the streamer, and says not live otherwise", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const lurker = { id: "id-quiet_quill", login: "quiet_quill", displayName: "quiet_quill" };
    const app = await start(fs, world, createFakeTime(), { chatters: () => Promise.resolve({ ok: true as const, chatters: [lurker] }) });
    const stopWatching = app.regulars.start();
    const notLive = { live: false, total: 0, found: 0, people: [] };
    // Off air, messages are not counted: the screens count the chat panel's lines instead.
    app.say("mossy_owl", "hello before the stream");
    expect(app.regulars.talkedThisStream("")).toEqual(notLive);

    // An earlier stream's talker is not in this one.
    await aStream(app, world, () => app.say("Rookwood"));
    world.stream = now(app);
    expect(app.regulars.talkedThisStream("")).toEqual({ live: true, total: 0, found: 0, people: [] });
    for (let i = 0; i < 3; i++) app.say("alexplays");
    app.say("mossy_owl");
    app.say("PixelWarden");
    app.say("PixelWarden");
    app.say("Nightbot", "!discord");
    app.say("comedymonkey", "hi all", { id: CHANNEL });
    app.say("ShowSteward", "Welcome!", { fromShowSteward: true });
    // A lurker on Twitch's list gets watch time, and has not talked.
    await app.time.advance(6 * 60_000 + WATCH_TICK_MS);
    expect(app.regulars.person(lurker.id).person).toMatchObject({ streamMinutes: 5, streamMessages: 0 });
    expect(app.regulars.talkedThisStream("")).toEqual({
      live: true,
      total: 3,
      found: 3,
      people: [
        { id: "id-alexplays", login: "alexplays", name: "alexplays", messages: 3 },
        { id: "id-pixelwarden", login: "pixelwarden", name: "PixelWarden", messages: 2 },
        { id: "id-mossy_owl", login: "mossy_owl", name: "mossy_owl", messages: 1 },
      ],
    });
    // "Find someone" narrows the people and their count, not the total.
    expect(app.regulars.talkedThisStream(" @Pixel")).toEqual({
      live: true,
      total: 3,
      found: 1,
      people: [{ id: "id-pixelwarden", login: "pixelwarden", name: "PixelWarden", messages: 2 }],
    });

    // A rehearsal, signing out and the stream ending each give "not live".
    app.rehearse(true);
    expect(app.regulars.talkedThisStream("")).toEqual(notLive);
    app.rehearse(false);
    app.signIn(null);
    expect(app.regulars.talkedThisStream("")).toEqual(notLive);
    // Another channel's stream has its own people (lesson 41).
    app.signIn(OTHER);
    expect(app.regulars.talkedThisStream("")).toEqual({ live: true, total: 0, found: 0, people: [] });
    app.signIn(CHANNEL);
    expect(app.regulars.talkedThisStream("").total).toBe(3);
    world.stream = null;
    expect(app.regulars.talkedThisStream("")).toEqual(notLive);
    // The next stream starts with nobody.
    world.stream = now(app) + 1;
    expect(app.regulars.talkedThisStream("")).toEqual({ live: true, total: 0, found: 0, people: [] });
    stopWatching();
    await app.stop();
  });

  it("holds at most the rows one answer may have, and counts the rest", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const app = await start(fs, world);
    world.stream = now(app);
    const many = REGULARS_LIMITS.shown + 5;
    for (let i = 0; i < many; i++) app.say(`viewer${i}`);
    app.say("viewer7");
    const answer = app.regulars.talkedThisStream("");
    expect(answer).toMatchObject({ live: true, total: many, found: many });
    expect(answer.people).toHaveLength(REGULARS_LIMITS.shown);
    expect(answer.people[0]).toMatchObject({ name: "viewer7", messages: 2 });
    await app.stop();
  });
});

describe("the fifth review's faults stay fixed (VIEW5)", () => {
  /** One bare person as kept, who came in `streams` streams and was last here at `lastHere`. */
  const kept = (id: string, streams: number, lastHere: number, note = "") => ({
    id,
    login: id,
    name: id,
    note,
    firstSeen: lastHere,
    before: false,
    lastHere,
    previous: null,
    streams,
    chatStreams: 0,
    lastStream: lastHere,
    banned: false,
    watchMinutes: 5 * streams,
    messages: 0,
    firstChat: null,
    streamMinutes: 0,
    streamMessages: 0,
    roles: [],
  });

  it("VIEW5-3: a full book makes room for thousands of new lurkers in one count without a scan of the book for each, dropping in makeRoom's order", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const lurkers = Array.from({ length: 10_000 }, (_, i) => ({ id: `new${i}`, login: `new${i}`, displayName: `new${i}` }));
    const time = createFakeTime();
    const app = await start(fs, world, time, { chatters: () => Promise.resolve({ ok: true, chatters: lurkers }) });
    const t = now(app);
    // Oldest once-comers first in the drop order; a regular and a noted one last or never.
    const people = [
      kept("regular", 40, t - WEEK),
      kept("noted", 1, t - 40 * WEEK, "Came for the redstone."),
      ...Array.from({ length: REGULARS_LIMITS.people - 2 }, (_, i) => kept(`once${i}`, 1, t - 2 * WEEK + i)),
    ];
    await app.settings.set(viewerRecordsArea, { channels: [{ channel: CHANNEL, startedAt: t - 50 * WEEK, people }] });
    const stopWatching = app.regulars.start();
    world.stream = now(app);
    await app.time.advance(60_000);
    // How often a full book is gone through. The old way did it for each of the 10,000: 200 million steps, seconds of a stalled Core.
    let scans = 0;
    const values = Reflect.get(Map.prototype, "values") as (this: Map<unknown, unknown>) => MapIterator<unknown>;
    Map.prototype.values = function (this: Map<unknown, unknown>) {
      if (this.size >= REGULARS_LIMITS.people - 1) scans++;
      return values.call(this);
    };
    try {
      await app.time.advance(5 * 60_000);
    } finally {
      Map.prototype.values = values;
    }
    expect(scans).toBeGreaterThan(0);
    expect(scans).toBeLessThan(50);
    const here = (id: string): boolean => app.regulars.person(id).person !== null;
    expect([here("new0"), here("new9999"), here("regular"), here("noted"), here("once0"), here("once9999"), here("once10000")]).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      true,
    ]);
    expect(app.regulars.state()).toMatchObject({ all: REGULARS_LIMITS.people });
    stopWatching();
    await app.stop();
  }, 30_000);

  it("VIEW5-4: somebody deleted while still in chat isn't counted again by watching, after a restart or in the next stream, until they chat again", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const lurker = { id: "id-quiet_quill", login: "quiet_quill", displayName: "quiet_quill" };
    const inChat = () => Promise.resolve({ ok: true as const, chatters: [lurker] });
    const app = await start(fs, world, createFakeTime(), { chatters: inChat });
    let stopWatching = app.regulars.start();
    world.stream = now(app);
    await app.time.advance(6 * 60_000);
    expect(app.regulars.person(lurker.id).person).toMatchObject({ watchMinutes: 5 });
    expect(await app.regulars.forget(lurker.id)).toMatchObject({ ok: true });
    // Still in chat: before, they were back within 5 minutes, though the question said "if they chat again".
    await app.time.advance(11 * 60_000);
    expect(app.regulars.person(lurker.id).person).toBeNull();
    stopWatching();
    await app.stop();

    // A restart keeps them out.
    const again = await start(fs, world, app.time, { chatters: inChat });
    stopWatching = again.regulars.start();
    await again.time.advance(11 * 60_000);
    expect(again.regulars.person(lurker.id).person).toBeNull();
    // Chatting starts them again at once, and their watching counts from then.
    again.say("quiet_quill", "hello!", { id: lurker.id });
    await again.time.advance(5 * 60_000);
    expect(again.regulars.person(lurker.id).person).toMatchObject({ messages: 1, watchMinutes: 5 });
    expect(await again.regulars.forget(lurker.id)).toMatchObject({ ok: true });

    // Deleted again: the next stream doesn't bring them back by watching either.
    world.stream = null;
    await again.time.advance(60_000);
    world.stream = now(again);
    await again.time.advance(11 * 60_000);
    expect(again.regulars.person(lurker.id).person).toBeNull();
    again.say("quiet_quill", "back again", { id: lurker.id });
    expect(again.regulars.person(lurker.id).person).toMatchObject({ messages: 1, watchMinutes: 0 });
    stopWatching();
    await again.stop();
  });

  it("VIEW5-5: well-known viewer-list bots get no record and no watch time, and records of them from before go unless they have a note", async () => {
    const fs = createMemoryFileSystem();
    const world: World = { channel: CHANNEL, stream: null, rehearsing: false };
    const bot = { id: "id-commanderroot", login: "commanderroot", displayName: "CommanderRoot" };
    const viewer = { id: "id-quiet_quill", login: "quiet_quill", displayName: "quiet_quill" };
    const first = await start(fs, world);
    const t = now(first);
    // Kept before the bots were left out: they topped "Most watch time" and were never forgotten.
    await first.settings.set(viewerRecordsArea, {
      channels: [
        {
          channel: CHANNEL,
          startedAt: t - 50 * WEEK,
          people: [
            { ...kept(bot.id, 300, t - DAY), login: "commanderroot" },
            { ...kept("id-lurxx", 200, t - DAY, "Asked about it"), login: "lurxx" },
            kept("id-x", 2, t - DAY),
          ],
        },
      ],
    });
    await first.stop();
    const app = await start(fs, world, first.time, { chatters: () => Promise.resolve({ ok: true, chatters: [bot, viewer] }) });
    expect(app.regulars.person(bot.id).person).toBeNull();
    // One the streamer wrote a note on is theirs to delete; somebody else stays as they were.
    expect(app.regulars.person("id-lurxx").person).toMatchObject({ note: "Asked about it" });
    expect(app.regulars.person("id-x").person).not.toBeNull();
    const stopWatching = app.regulars.start();
    world.stream = now(app);
    await app.time.advance(6 * 60_000);
    expect(app.regulars.person(bot.id).person).toBeNull();
    expect(app.regulars.person(viewer.id).person).toMatchObject({ watchMinutes: 5 });
    stopWatching();
    await app.stop();
  });
});
