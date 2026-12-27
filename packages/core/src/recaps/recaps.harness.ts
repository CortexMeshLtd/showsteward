/**
 * Test support only: the real Recaps on real settings (a memory disk) and a fake clock, with stream status, shows,
 * markers and Twitch's past streams as the Core gives them. A second one can be made on the same disk and clock, as
 * after a restart; `joinDiscord` joins it to the real Discord module against the fake Discord, as app/core.ts does.
 */
import { KNOWN_CHAT_BOTS, type RecapForDiscord, type ShowsState } from "@showsteward/protocol";
import { createDiscord, discordArea, type Discord } from "../discord/index.js";
import { type FakeDiscord } from "../discord/testing.js";
import { createEventBus } from "../engine/index.js";
import { createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import type { LastStream, StreamStatusState } from "../stream-status/index.js";
import { recapNowArea, recapsArea, recapSettingsArea } from "./area.js";
import { createRecaps, type RecapsDeps } from "./recaps.js";

export const MIN = 60_000;
export const viewer = (id: string, name = `viewer${id}`, roles?: string[]) => ({
  id,
  login: name.toLowerCase(),
  displayName: name,
  ...(roles ? { roles } : {}),
});

type FakeTime = ReturnType<typeof createFakeTime>;

export interface RecapsSetup {
  videos?: { id: string; created_at: string }[];
  time?: FakeTime;
  fs?: MemoryFileSystem;
  /** Stream status as it starts: the stream it last knew, and whether it is live now. */
  last?: LastStream;
  live?: boolean;
  /** Join the real Discord, against this fake Discord, as the Core does. */
  discord?: { fake: FakeDiscord; recapSwitch: boolean };
}

export async function setupRecaps(options: RecapsSetup = {}) {
  const time = options.time ?? createFakeTime();
  const fs = options.fs ?? createMemoryFileSystem();
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: silentLogger,
    areas: [recapsArea, recapNowArea, recapSettingsArea, discordArea],
    fs,
  });
  await settings.open();
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const now = () => time.clock.now().getTime();

  // Stream status as the Core has it: the stream, and whether it is the same one back.
  let last: LastStream | null = options.last ?? null;
  let status: StreamStatusState = options.live && last ? { state: "live", startedAt: last.startedAt } : { state: "offline" };
  const statusListeners = new Set<(s: StreamStatusState) => void>();
  const goLive = (sameAsBefore = false) => {
    const at = now();
    last = {
      channel: "1001",
      startedAt: at,
      since: sameAsBefore && last ? last.since : at,
      endedAt: null,
      seenAt: at,
      title: "Building the nether hub",
      titleBefore: null,
    };
    status = { state: "live", startedAt: at };
    statusListeners.forEach((l) => l(status));
    bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: at, newStream: !sameAsBefore, late: false } });
  };
  const end = () => {
    status = { state: "offline" };
    statusListeners.forEach((l) => l(status));
    if (last) last = { ...last, endedAt: now() };
    bus.publish({ type: "stream.ended", source: "twitch", payload: {} });
  };

  let viewers: number | null = 40;
  let shows: ShowsState = { shows: [], picked: null, starting: false, goingLive: false, running: null, asking: null };
  const showListeners = new Set<(s: ShowsState) => void>();
  const markers: string[] = [];
  let markerFails: Error | null = null;
  const markerListeners = new Set<(m: { note: string; at: number }) => void>();
  /** An alert played on stream, a command used (S-01's last stream line). */
  const alertListeners = new Set<() => void>();
  const commandListeners = new Set<() => void>();
  let rehearsing = false;
  const rehearsalListeners = new Set<(on: boolean) => void>();
  const notices: string[] = [];
  const notes: string[] = [];
  const finished: RecapForDiscord[] = [];
  const videoCalls: unknown[] = [];
  let videos = options.videos ?? [];
  let videoThere: boolean | "error" = true;

  // Discord, joined as app/core.ts joins it.
  let discord: Discord | null = null;
  const recapsDiscord = (): NonNullable<RecapsDeps["discord"]> => ({
    ready: () => discord!.state().hook !== null,
    autoPosts: () => discord!.state().posts.recap.on,
    postRecap: (recap, recapId) => {
      const sent = discord!.postRecap(recap, { byHand: true, recapId });
      return sent.ok ? Promise.resolve() : Promise.reject(new Error(sent.reason));
    },
    waiting: () => discord!.recapsWaiting(),
  });

  const recaps = createRecaps({
    settings,
    ...(options.discord ? { discord: recapsDiscord() } : {}),
    bus,
    stream: { state: () => status, subscribe: (l) => (statusListeners.add(l), () => void statusListeners.delete(l)), last: () => last },
    viewers: () => viewers,
    title: () => last?.title ?? null,
    category: () => "Minecraft",
    shows: { state: () => shows, subscribe: (l) => (showListeners.add(l), () => void showListeners.delete(l)) },
    music: { now: () => null, subscribe: () => () => undefined },
    markers: {
      add: (note) => {
        if (markerFails) return Promise.reject(markerFails);
        markers.push(note);
        return Promise.resolve();
      },
      onMarker: (l) => (markerListeners.add(l), () => void markerListeners.delete(l)),
    },
    plays: {
      onAlert: (l) => (alertListeners.add(l), () => void alertListeners.delete(l)),
      onCommand: (l) => (commandListeners.add(l), () => void commandListeners.delete(l)),
    },
    // As the Core's seen chatters: the streamer and the well-known chat bots.
    neverCounted: (person) => person.roles?.includes("broadcaster") === true || KNOWN_CHAT_BOTS.has(person.login.toLowerCase()),
    note: (text) => notes.push(text),
    helix: {
      request: (_slot, req) => {
        videoCalls.push(req.query);
        if (req.query?.id !== undefined) {
          if (videoThere === "error") return Promise.reject(new Error("Twitch could not be reached"));
          return Promise.resolve({ status: 200, body: { data: videoThere ? [{ id: req.query.id, created_at: new Date(now()).toISOString() }] : [] } } as never);
        }
        return Promise.resolve({ status: 200, body: { data: videos } } as never);
      },
    },
    rehearsal: { notSent: () => undefined, active: () => rehearsing, subscribe: (l) => (rehearsalListeners.add(l), () => void rehearsalListeners.delete(l)) },
    notify: (title, text) => notices.push(`${title}: ${text}`),
    publicName: (name) => name,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
  });

  let stopDiscord = (): void => undefined;
  if (options.discord) {
    const { fake } = options.discord;
    discord = createDiscord({
      settings,
      secrets: createMemorySecretStore(),
      registerSecret: () => undefined,
      http: { request: (r) => fake.http.request({ ...r, url: r.url.replace("https://discord.example/api/v10", "http://fake") }) },
      base: "https://discord.example/api/v10",
      rehearsal: { active: () => rehearsing, subscribe: () => () => undefined },
      channel: () => ({ name: "ComedyMonkey", login: "comedymonkey", title: "t", category: "Minecraft" }),
      liveNow: () => Promise.resolve(null),
      stream: () => null,
      note: (text) => notes.push(text),
      recapPosted: (recapId, at) => recaps.posted(recapId, at),
      clock: time.clock,
      logger: silentLogger,
      schedule: time.schedule,
    });
    stopDiscord = discord.start();
    discord.subscribe(() => recaps.discordChanged());
    await discord.connect(fake.addWebhook("Stream news").address);
    if (options.discord.recapSwitch) await discord.save({ post: { post: "recap", on: true } });
    // app/core.ts: the automatic post.
    recaps.onFinished((recap, recapId) => void discord!.postRecap(recap, { recapId }));
  }
  recaps.onFinished((r) => finished.push(r));
  recaps.start();

  return {
    fs,
    time,
    settings,
    bus,
    recaps,
    discord,
    notices,
    notes,
    finished,
    markers,
    videoCalls,
    goLive,
    end,
    now,
    last: () => last,
    send: (type: string, payload: unknown, options: { test?: boolean; rehearsal?: boolean } = {}) => bus.publish({ type, source: "twitch", payload }, options),
    chat: (who: string, text: string, roles?: string[], name = `p${who}`) =>
      bus.publish({
        type: "chat.message",
        source: "twitch",
        payload: { messageId: `m${Math.random()}`, user: viewer(who, name, roles), text, fromShowSteward: false },
      }),
    /** OBS says its stream stopped, as when the streamer ends it. */
    obsStopped: () => bus.publish({ type: "obs.stream.stopped", source: "obs", payload: {} }),
    setViewers: (n: number | null) => void (viewers = n),
    setShows: (s: ShowsState) => {
      shows = s;
      showListeners.forEach((l) => l(s));
    },
    setVideos: (v: { id: string; created_at: string }[]) => void (videos = v),
    pressMarker: (note: string) => markerListeners.forEach((l) => l({ note, at: now() })),
    alertPlayed: () => alertListeners.forEach((l) => l()),
    commandUsed: () => commandListeners.forEach((l) => l()),
    failMarkers: (err: Error | null) => void (markerFails = err),
    rehearse: (on: boolean) => {
      rehearsing = on;
      rehearsalListeners.forEach((l) => l(on));
    },
    setVideoThere: (v: boolean | "error") => void (videoThere = v),
    /** ShowSteward closes: what it was doing stops, and its settings are on disk. */
    close: async () => {
      recaps.stop();
      stopDiscord();
      await settings.flush();
    },
    /** ShowSteward opens again, on the same disk. */
    open: () => {
      recaps.start();
      if (discord) stopDiscord = discord.start();
    },
    restart: () => {
      recaps.stop();
      status = { state: "unknown", reason: "checking" };
      recaps.start();
      return {
        offline: () => {
          status = { state: "offline" };
          statusListeners.forEach((l) => l(status));
        },
      };
    },
  };
}

export type RecapsHarness = Awaited<ReturnType<typeof setupRecaps>>;
