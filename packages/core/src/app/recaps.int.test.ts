/**
 * Recaps (S-45, O-26) over the whole Core, with a fake Twitch and the fake Discord: the joins app/core.ts makes.
 * Raid welcome's "You welcomed them", the chat bots Regulars leaves out, Post to Discord by hand and the post that
 * goes by itself once the stream can't come back, both noted on the recap when Discord takes them, so neither goes
 * twice; and a stream that ended while ShowSteward was closed long ago isn't posted, with a line in Activity.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, DISCORD_DEFAULT_WORDS, type RecapNow } from "@showsteward/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { createFakeDiscord } from "../discord/testing.js";
import { createIpcClient } from "../ipc/index.js";
import { systemClock, systemSchedule } from "../ports/index.js";
import { newRecord } from "../recaps/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeEventSub, createFakeStreamStats, createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

const CHANNEL = { broadcaster_user_id: "1001", broadcaster_user_login: "comedymonkey", broadcaster_user_name: "ComedyMonkey" };
const MIN = 60_000;
const recapPosts = (discord: ReturnType<typeof createFakeDiscord>) => discord.posts().filter((p) => p.body.content?.startsWith("Thanks for watching"));

it("a raid welcomed, chat bots left out, and the recap posted to Discord once, by hand", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-recaps-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const twitch = createFakeTwitch(systemClock);
  // The welcome's chat message and shoutout, as far as sending goes: Twitch takes them.
  twitch.route("POST /helix/chat/messages", () => ({
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: [{ message_id: "msg-1", is_sent: true, drop_reason: null }] }),
  }));
  twitch.route("POST /helix/chat/shoutouts", () => ({ status: 204, headers: {}, body: "" }));
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  const stats = createFakeStreamStats(twitch, systemClock);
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
  expect(await core.start()).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  cleanup.push(() => client.close());
  const { userCode } = await client.request("twitch.signIn", {
    slot: "broadcaster",
    features: ["chat-read", "chat-send", "raids", "stream-info", "shoutouts"],
  });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await vi.waitFor(
    () => expect(events.subscriptions().map((s) => s.type)).toEqual(expect.arrayContaining(["stream.online", "channel.chat.message", "channel.raid"])),
    {
      timeout: 20_000,
      interval: 50,
    },
  );
  await client.request("discord.connect", { address: discord.addWebhook("Stream news").address });

  // Live.
  const startedAt = new Date(Date.now() - 30 * MIN).toISOString();
  stats.state.stream = { viewers: 12, startedAt };
  events.notify("stream.online", { ...CHANNEL, type: "live", started_at: startedAt });
  await vi.waitFor(async () => expect((await client.request("recaps.get", {})).live).toBe(true), { timeout: 15_000, interval: 50 });

  let n = 0;
  const say = (id: string, login: string, text: string, badges: string[] = []) =>
    events.notify("channel.chat.message", {
      ...CHANNEL,
      chatter_user_id: id,
      chatter_user_login: login,
      chatter_user_name: login,
      message_id: `m${++n}`,
      message: { text, fragments: [{ type: "text", text, cheermote: null, emote: null, mention: null }] },
      color: "",
      badges: badges.map((set_id) => ({ set_id, id: "1", info: "" })),
      message_type: "text",
      cheer: null,
      reply: null,
      channel_points_custom_reward_id: null,
    });
  say("19264788", "nightbot", "Follow the socials!", ["moderator"]);
  say("42", "kind_mod", "hello all", ["moderator"]);
  events.notify("channel.raid", {
    from_broadcaster_user_id: "2002",
    from_broadcaster_user_login: "kettle_kat",
    from_broadcaster_user_name: "Kettle_Kat",
    to_broadcaster_user_id: "1001",
    to_broadcaster_user_login: "comedymonkey",
    to_broadcaster_user_name: "ComedyMonkey",
    viewers: 42,
  });
  await vi.waitFor(
    async () => {
      const { credits } = await client.request("recaps.credits", {});
      expect(credits?.raids.map((c) => c.name)).toEqual(["Kettle_Kat"]);
      expect(credits?.mods.map((c) => c.name)).toEqual(["kind_mod"]);
      expect(credits?.chatters.map((c) => c.name)).toEqual(["kind_mod"]);
    },
    { timeout: 15_000, interval: 50 },
  );
  // Raid welcome's one press: the recap's raid says "You welcomed them".
  await vi.waitFor(async () => expect(await client.request("remote.run", { action: "twitch.welcome-raid" })).toMatchObject({ ok: true }), {
    timeout: 15_000,
    interval: 100,
  });
  // "You welcomed them" is noted once a step of the welcome is done (RAID4-15).
  await vi.waitFor(async () => expect((await client.request("raidWelcome.get", {})).run?.steps.some((s) => s.status === "done")).toBe(true), {
    timeout: 15_000,
    interval: 100,
  });

  // Ended.
  stats.state.stream = null;
  events.notify("stream.offline", CHANNEL);
  await vi.waitFor(async () => expect((await client.request("recaps.get", {})).recaps).toHaveLength(1), { timeout: 15_000, interval: 50 });
  const { id } = (await client.request("recaps.get", {})).recaps[0]!;
  const recap = (await client.request("recaps.read", { id })).recap!;
  expect(recap.moments).toEqual([expect.objectContaining({ kind: "raid", name: "Kettle_Kat", viewers: 42, welcomed: true })]);
  expect(recap.postedAt).toBeNull();

  // Post to Discord, by hand: on its way, then taken, and noted on the recap.
  expect(await client.request("recaps.postToDiscord", { id })).toMatchObject({ ok: true });
  await vi.waitFor(async () => expect((await client.request("recaps.read", { id })).recap?.postedAt).toEqual(expect.any(Number)), {
    timeout: 15_000,
    interval: 50,
  });
  const [post] = recapPosts(discord);
  expect(post!.body).toMatchObject({ flags: 4, content: expect.stringContaining("Thank you to Kettle\\_Kat!") as unknown });
  // Pressed again without saying yes to a second post: refused.
  expect(await client.request("recaps.postToDiscord", { id })).toMatchObject({ ok: false, reason: "It was posted to Discord already." });
  expect((await client.request("recaps.get", {})).sending).toEqual([]);
  expect(recapPosts(discord)).toHaveLength(1);
}, 60_000);

/** The data folder of a ShowSteward that was closed `endedAgo` after its stream ended, with the recap's switch on. */
async function closedAfterStream(endedAgo: number) {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-recaps-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const discord = createFakeDiscord();
  const hook = discord.addWebhook("Stream news");
  const secrets = createMemorySecretStore();
  // Where Discord keeps the webhook's address in the secure store (discord.ts DISCORD_SECRET).
  await secrets.set("discord-webhook", hook.address);
  const end = Date.now() - endedAgo;
  const since = end - 90 * MIN;
  const record: RecapNow = {
    ...newRecord("rc-abcdef123456", "1001", since),
    segments: [{ startedAt: since, endedAt: end, video: null }],
    seenAt: end,
    title: "Building the nether hub",
    category: "Minecraft",
    followers: 3,
    thank: [{ key: "u:2002", kind: "raid", name: "Kettle_Kat", count: 42, money: [] }],
  };
  const settings = join(dir, "settings");
  await mkdir(settings, { recursive: true });
  const write = (name: string, data: unknown) => writeFile(join(settings, `${name}.json`), `${JSON.stringify({ schemaVersion: 1, data })}\n`);
  await write("recap-now", { now: record });
  await write("discord", {
    hook: { id: hook.id, name: "Stream news", ending: hook.token.slice(-4) },
    needs: null,
    posts: Object.fromEntries((["live", "recap", "schedule", "clip"] as const).map((p) => [p, { on: p === "recap", words: DISCORD_DEFAULT_WORDS[p] }])),
    ping: { who: "nobody", role: null },
    waiting: [],
    live: null,
    failed: null,
  });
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
  expect(await core.start()).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  cleanup.push(() => client.close());
  return { client, discord, id: record.id };
}

it("opened 20 minutes after the stream ended, the recap goes to Discord by itself, once, and the recap says when", async () => {
  const { client, discord, id } = await closedAfterStream(20 * MIN);
  await vi.waitFor(async () => expect((await client.request("recaps.read", { id })).recap?.postedAt).toEqual(expect.any(Number)), {
    timeout: 15_000,
    interval: 50,
  });
  expect(recapPosts(discord).map((p) => p.body.content)).toEqual([
    "Thanks for watching Building the nether hub: 1 hour 30 minutes of Minecraft, and 3 new followers. Thank you to Kettle\\_Kat!",
  ]);
  expect((await client.request("recaps.get", {})).ready?.id).toBe(id);
}, 30_000);

it("opened a day after the stream ended, the recap isn't posted by itself, and Activity says so", async () => {
  const { client, discord, id } = await closedAfterStream(24 * 60 * MIN);
  await vi.waitFor(async () => expect((await client.request("recaps.get", {})).recaps.map((r) => r.id)).toEqual([id]), { timeout: 15_000, interval: 50 });
  await vi.waitFor(
    async () =>
      expect((await client.request("activity.get", {})).entries.map((e) => e.words.map((w) => w.text).join(""))).toContainEqual(
        expect.stringMatching(/^The recap of \w+ \d+ \w+ wasn't posted to Discord because ShowSteward was closed\. Post it from Recaps\.$/),
      ),
    { timeout: 15_000, interval: 50 },
  );
  expect(recapPosts(discord)).toEqual([]);
  expect((await client.request("recaps.read", { id })).recap?.postedAt).toBeNull();
}, 30_000);
