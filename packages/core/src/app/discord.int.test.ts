/**
 * S-47 over the whole Core, with a fake Twitch and the fake Discord: the address goes into the secure store
 * and nowhere else, going live is posted once with Twitch's own picture, and a stream added on the schedule
 * page is posted once Twitch has it. Moving and cancelling go through the Core's schedule overrides, and
 * the post that you went live waits through a restart while stream status finds the stream again.
 */
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, mondayOf, wallTime, type DiscordState, type ScheduleForm, type ScheduleStream } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createFakeDiscord } from "../discord/testing.js";
import { createIpcClient } from "../ipc/index.js";
import { systemClock, systemSchedule } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeEventSub, createFakeSchedule, createFakeStreamStats, createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

const cleanup: (() => unknown)[] = [];
/** The Core, Twitch and Discord all go by this: the system's own clock and timers are pretend ones here. */
let time: PretendTime;
beforeEach(() => {
  time = pretendTime();
});
afterEach(async () => {
  time.restore();
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

it("keeps the address in the secure store and nowhere else", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-discord-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const discord = createFakeDiscord();
  const secrets = createMemorySecretStore();
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets,
    twitchClientId: null,
    http: createFakeTwitch(systemClock),
    overlayPort: 0,
    discord: { fake: "http://fake.discord" },
    discordHttp: discord.http,
  });
  cleanup.push(() => core.stop());
  expect(await time.during(core.start())).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(() => client.close());
  let state: DiscordState | null = null;
  client.subscribe("discord.state", (next) => void (state = next));

  const hook = discord.addWebhook("Stream news");
  expect(await client.request("discord.connect", { address: hook.address })).toMatchObject({ ok: true, state: { hook: { name: "Stream news" } } });
  await client.request("discord.save", { post: { post: "live", on: true } });
  await time.sees(() => expect(state).toMatchObject({ hook: { name: "Stream news", ending: hook.token.slice(-4) }, posts: { live: { on: true } } }));
  expect(await secrets.get("discord-webhook")).toBe(hook.address);
  client.close();
  await time.during(core.stop());
  // Nothing ShowSteward wrote holds the address's secret part: not the settings, their backups or the log.
  const files = async (folder: string): Promise<string[]> =>
    (await readdir(folder, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  for (const file of [...(await files(join(dir, "settings"))), ...(await files(join(dir, "logs")))])
    expect(await readFile(file, "utf8"), file).not.toContain(hook.token);
});

it("posts going live once, a minute into the stream, and a stream added on the schedule", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-discord-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const twitch = createFakeTwitch(systemClock);
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  const stats = createFakeStreamStats(twitch, systemClock);
  createFakeSchedule(twitch, systemClock);
  const discord = createFakeDiscord();
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: twitch.clientId,
    http: twitch,
    connectWebSocket: events.connect,
    overlayPort: 0,
    discord: { fake: "http://fake.discord" },
    discordHttp: discord.http,
  });
  cleanup.push(() => core.stop());
  expect(await time.during(core.start())).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(() => client.close());
  const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["schedule", "stream-info"] });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await time.sees(() => expect(events.subscriptions().map((s) => s.type)).toContain("stream.online"));
  const hook = discord.addWebhook("Stream news");
  await client.request("discord.connect", { address: hook.address });
  await client.request("discord.save", { post: { post: "live", on: true } });
  await client.request("discord.save", { post: { post: "schedule", on: true } });
  const posts = () => discord.posts().slice(1);

  // Live since two minutes ago, so its minute has passed.
  const startedAt = new Date(Date.now() - 2 * 60_000).toISOString();
  stats.state.stream = { viewers: 3, startedAt };
  events.notify("stream.online", {
    broadcaster_user_id: "1001",
    broadcaster_user_login: "comedymonkey",
    broadcaster_user_name: "ComedyMonkey",
    type: "live",
    started_at: startedAt,
  });
  await time.sees(() => expect(posts()).toHaveLength(1));
  expect(posts()[0]!.body).toMatchObject({
    content: "ComedyMonkey is live! Come and say hello.",
    embeds: [
      {
        title: "Cosy survival",
        fields: [{ value: "Minecraft" }, { value: "twitch.tv/comedymonkey" }],
        image: { url: expect.stringMatching(/live_user_comedymonkey-1280x720\.jpg\?t=\d+$/) as unknown },
      },
    ],
  });
  // The same stream again, as when Twitch says so twice: not posted twice.
  events.notify("stream.online", {
    broadcaster_user_id: "1001",
    broadcaster_user_login: "comedymonkey",
    broadcaster_user_name: "ComedyMonkey",
    type: "live",
    started_at: startedAt,
  });

  const added = await client.request("schedule.add", {
    form: { title: "Survival with the Guild", category: null, weekly: true, weekday: 4, date: "2027-01-07", time: "19:00", minutes: 120, show: null },
  });
  expect(added).toMatchObject({ ok: true });
  await time.sees(() => expect(posts()).toHaveLength(2));
  expect(posts()[1]!.body.content).toMatch(/^New on the schedule: Survival with the Guild, every week from <t:\d+:F>\.$/);
  // Nor after a while.
  await time.advance(5 * 60_000);
  expect(posts()).toHaveLength(2);
});

/** A Core signed in to the fake Twitch, with the fake Discord connected. `make` builds another on the same folder and store. */
async function signedIn() {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-discord-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const twitch = createFakeTwitch(systemClock);
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  const stats = createFakeStreamStats(twitch, systemClock);
  createFakeSchedule(twitch, systemClock);
  const discord = createFakeDiscord();
  const secrets = createMemorySecretStore();
  const make = async () => {
    const core = createCore({
      dataRoot: dir,
      app: { version: "1.5.0-test" },
      secrets,
      twitchClientId: twitch.clientId,
      http: twitch,
      connectWebSocket: events.connect,
      overlayPort: 0,
      discord: { fake: "http://fake.discord" },
      discordHttp: discord.http,
    });
    cleanup.push(() => core.stop());
    expect(await time.during(core.start())).toBe("started");
    const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
    cleanup.push(() => client.close());
    return { core, client };
  };
  const first = await make();
  const { userCode } = await first.client.request("twitch.signIn", { slot: "broadcaster", features: ["schedule", "stream-info"] });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await time.sees(() => expect(events.subscriptions().map((s) => s.type)).toContain("stream.online"));
  const hook = discord.addWebhook("Stream news");
  await first.client.request("discord.connect", { address: hook.address });
  return { ...first, make, events, stats, discord, posts: () => discord.posts().slice(1) };
}

it("posts a weekly stream moved as every week from its new day, a new title alone not at all, and one cancelled week as that day (DISC4-1, DISC4-10)", async () => {
  const { client, posts } = await signedIn();
  await client.request("discord.save", { post: { post: "schedule", on: true } });
  const { zone } = await client.request("schedule.get", {});
  /** The next stream that can be cancelled: the next of the weekly one. */
  const next = async (): Promise<ScheduleStream> => {
    let monday = mondayOf(wallTime(Date.now(), zone).date);
    for (let i = 0; i < 3; i++) {
      const found = (await client.request("schedule.week", { monday })).streams.find((s) => s.canCancel);
      if (found) return found;
      const d = new Date(`${monday}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 7);
      monday = d.toISOString().slice(0, 10);
    }
    throw new Error("no stream to cancel");
  };
  const formOf = (s: ScheduleStream, over: Partial<ScheduleForm> = {}): ScheduleForm => {
    const { date, time, weekday } = wallTime(s.startsAt, zone);
    return {
      title: s.title,
      category: s.category,
      weekly: s.weekly,
      weekday,
      date,
      time,
      minutes: ((s.endsAt ?? 0) - s.startsAt) / 60_000,
      show: s.show,
      ...over,
    };
  };
  const at = (ms: number): string => `<t:${Math.floor(ms / 1000)}:F>`;

  expect(
    await client.request("schedule.add", {
      form: { title: "Survival with the Guild", category: null, weekly: true, weekday: 4, date: "2027-01-07", time: "19:00", minutes: 120, show: null },
    }),
  ).toMatchObject({ ok: true });
  await time.sees(() => expect(posts()).toHaveLength(1));
  const thursday = await next();
  expect(posts()[0]!.body.content).toBe(`New on the schedule: Survival with the Guild, every week from ${at(thursday.startsAt)}.`);

  // A new title alone: not a move, not posted.
  expect(await client.request("schedule.change", { was: thursday, form: formOf(thursday, { title: "Survival, the finale" }), move: false })).toMatchObject({
    ok: true,
  });
  // A new day and time for the whole series: every week, from the new one.
  const renamed = await next();
  expect(renamed.title).toBe("Survival, the finale");
  expect(await client.request("schedule.change", { was: renamed, form: formOf(renamed, { weekday: 5, time: "20:00" }), move: true })).toMatchObject({
    ok: true,
  });
  await time.sees(() => expect(posts()).toHaveLength(2));
  const friday = await next();
  expect(wallTime(friday.startsAt, zone)).toMatchObject({ weekday: 5, time: "20:00" });
  expect(posts()[1]!.body.content).toBe(`Moved: Survival, the finale, every week from ${at(friday.startsAt)}.`);

  // Cancelling the next one is that one day: Twitch keeps the rest of the series.
  expect(await client.request("schedule.cancel", { id: friday.id, startsAt: friday.startsAt })).toMatchObject({ ok: true });
  await time.sees(() => expect(posts()).toHaveLength(3));
  expect(posts()[2]!.body.content).toBe(`Cancelled: Survival, the finale, ${at(friday.startsAt)}.`);
  const weekAfter = await client.request("schedule.week", { monday: mondayOf(wallTime(friday.startsAt + 7 * 86_400_000, zone).date) });
  expect(weekAfter.streams.map((s) => ({ title: s.title, weekly: s.weekly, cancelled: s.cancelled }))).toEqual([
    { title: "Survival, the finale", weekly: true, cancelled: false },
  ]);
  // Nor after a while.
  await time.advance(5 * 60_000);
  expect(posts()).toHaveLength(3);
});

it("the post that you went live, waiting when ShowSteward closed, goes once the Core finds the same stream again (DISC4-4)", async () => {
  const first = await signedIn();
  const { events, stats, discord, posts } = first;
  await first.client.request("discord.save", { post: { post: "live", on: true } });
  discord.down = true;
  const startedAt = new Date(Date.now() - 2 * 60_000).toISOString();
  stats.state.stream = { viewers: 3, startedAt };
  events.notify("stream.online", {
    broadcaster_user_id: "1001",
    broadcaster_user_login: "comedymonkey",
    broadcaster_user_name: "ComedyMonkey",
    type: "live",
    started_at: startedAt,
  });
  await time.sees(async () => expect((await first.client.request("discord.get", {})).waiting).toBe(1));
  await time.sees(() => expect(discord.requests).toBeGreaterThan(2));
  first.client.close();
  await time.during(first.core.stop());

  discord.down = false;
  const again = await first.make();
  await time.sees(() => expect(posts()).toHaveLength(1));
  expect(posts()[0]!.body.content).toBe("ComedyMonkey is live! Come and say hello.");
  expect(await again.client.request("discord.get", {})).toMatchObject({ waiting: 0, failed: null });
});
