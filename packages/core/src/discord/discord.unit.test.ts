/** Discord posts (S-47) against the fake Discord, with real settings and a memory secure store. */
import { describe, expect, it } from "vitest";
import { DISCORD_LIMITS } from "@showsteward/protocol";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createFakeTime, type FakeTime } from "../twitch-fake/index.js";
import { parseWebhookAddress } from "./address.js";
import { discordArea } from "./area.js";
import type { ActionContext } from "../engine/index.js";
import { createRehearsalListing } from "../rehearsal/index.js";
import { createDiscord, DISCORD_SECRET, LIVE_POST_AFTER_MS, REHEARSAL_WORDS, STEP_NOT_CONNECTED, stepContent, type Discord } from "./discord.js";
import { createFakeDiscord, type FakeDiscord } from "./fake-discord.js";
import { bodyOf, liveMessage } from "./messages.js";

const MINUTE = 60_000;
const BASE = "https://discord.example/api/v10";

interface Harness {
  discord: Discord;
  fake: FakeDiscord;
  time: FakeTime;
  secrets: ReturnType<typeof createMemorySecretStore>;
  notes: string[];
  is: { live: { channel: string; since: number } | null | "checking"; rehearsing: boolean; title: string; picture: string | null };
  /** What was given to the log's redactor. */
  redacted: string[];
  /** The rehearsal switch going on or off, as rehearsal.ts tells its listeners. */
  rehearse(on: boolean): void;
  /** A second Core on the same files, as after a restart. */
  restart(): Promise<Harness>;
  stop(): void;
}

async function setup(
  shared?: { fs: MemoryFileSystem; secrets: ReturnType<typeof createMemorySecretStore>; fake: FakeDiscord; time: FakeTime },
  base: string | null = BASE,
): Promise<Harness> {
  const fs = shared?.fs ?? createMemoryFileSystem();
  const time = shared?.time ?? createFakeTime();
  const fake = shared?.fake ?? createFakeDiscord();
  const secrets = shared?.secrets ?? createMemorySecretStore();
  const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [discordArea], fs });
  await settings.open();
  const notes: string[] = [];
  const is = {
    live: null as { channel: string; since: number } | null | "checking",
    rehearsing: false,
    title: "Building the nether hub",
    picture: null as string | null,
  };
  const redacted: string[] = [];
  const rehearsalListeners = new Set<(on: boolean) => void>();
  const discord = createDiscord({
    settings,
    secrets,
    registerSecret: (value) => void redacted.push(value),
    http: { request: (r) => fake.http.request({ ...r, url: r.url.replace(BASE, "http://fake") }) },
    base,
    rehearsal: {
      active: () => is.rehearsing,
      subscribe: (listener) => {
        rehearsalListeners.add(listener);
        return () => rehearsalListeners.delete(listener);
      },
    },
    channel: () => ({ name: "ComedyMonkey", login: "comedymonkey", title: is.title, category: "Minecraft" }),
    liveNow: () =>
      Promise.resolve(
        is.live && is.live !== "checking"
          ? { title: is.title, category: "Minecraft", picture: "https://static-cdn.jtvnw.net/previews-ttv/live_user_comedymonkey-{width}x{height}.jpg" }
          : null,
      ),
    stream: () => is.live,
    note: (text) => notes.push(text),
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
  });
  const stop = discord.start();
  const h: Harness = {
    discord,
    fake,
    time,
    secrets,
    notes,
    is,
    redacted,
    rehearse: (on) => {
      is.rehearsing = on;
      for (const listener of [...rehearsalListeners]) listener(on);
    },
    restart: async () => {
      stop();
      await settings.flush();
      return setup({ fs, secrets, fake, time }, base);
    },
    stop,
  };
  return h;
}

/** Connected, with these posts switched on. */
async function connected(...on: ("live" | "recap" | "schedule" | "clip")[]) {
  const h = await setup();
  const hook = h.fake.addWebhook("Stream news");
  expect(await h.discord.connect(hook.address)).toMatchObject({ ok: true });
  for (const post of on) await h.discord.save({ post: { post, on: true } });
  return { ...h, hook, before: h.fake.posts().length };
}
const startStream = (h: Harness, since: number): void => {
  h.is.live = { channel: "1001", since };
  h.discord.streamStarted();
};

describe("the webhook's address", () => {
  it("is taken only from Discord's own hosts, as Copy Webhook URL gives it", () => {
    const token = "a".repeat(68);
    expect(parseWebhookAddress(`https://discord.com/api/webhooks/123456789012345678/${token}`)).toEqual({ id: "123456789012345678", token });
    expect(parseWebhookAddress(` https://canary.discord.com/api/v10/webhooks/123456789012345678/${token}/ `)).toMatchObject({ id: "123456789012345678" });
    expect(parseWebhookAddress(`https://discordapp.com/api/webhooks/123456789012345678/${token}`)).not.toBeNull();
    for (const bad of [
      `http://discord.com/api/webhooks/123456789012345678/${token}`,
      `https://discord.com.evil.example/api/webhooks/123456789012345678/${token}`,
      `https://evil.example/discord.com/api/webhooks/123456789012345678/${token}`,
      `https://user@discord.com/api/webhooks/123456789012345678/${token}`,
      `https://discord.com:8443/api/webhooks/123456789012345678/${token}`,
      `https://discord.com/api/webhooks/123456789012345678/${token}?wait=true`,
      `https://discord.com/api/webhooks/123456789012345678`,
      `https://discord.com/channels/1/2`,
      "not an address",
    ])
      expect(parseWebhookAddress(bad), bad).toBeNull();
  });
});

describe("connecting", () => {
  it("checks the address with Discord, keeps it only in the secure store, and posts a test that pings nobody", async () => {
    const h = await setup();
    const hook = h.fake.addWebhook("Stream news");
    const result = await h.discord.connect(hook.address);
    expect(result).toMatchObject({ ok: true, state: { hook: { name: "Stream news", ending: hook.token.slice(-4) }, needs: null, available: true } });
    expect(await h.secrets.get(DISCORD_SECRET)).toBe(hook.address);
    expect(JSON.stringify(h.discord.state())).not.toContain(hook.token);
    expect(h.fake.posts()).toEqual([
      { webhook: hook.id, body: { content: "ShowSteward is connected. Its posts will appear in this channel.", allowed_mentions: { parse: [] } } },
    ]);
    // Every post starts switched off.
    expect(Object.values(result.state.posts).map((p) => p.on)).toEqual([false, false, false, false]);
  });

  it("refuses what isn't a webhook address without asking anyone, and one Discord doesn't know", async () => {
    const h = await setup();
    const refused = await h.discord.connect("https://example.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz");
    expect(refused).toMatchObject({ ok: false, reason: expect.stringContaining("isn't a Discord webhook address") as unknown });
    expect(h.fake.requests).toBe(0);
    const hook = h.fake.addWebhook();
    h.fake.deleteWebhook(hook.id);
    expect(await h.discord.connect(hook.address)).toMatchObject({ ok: false, reason: expect.stringContaining("Discord doesn't know this address") as unknown });
    expect(h.discord.state().hook).toBeNull();
    expect(await h.secrets.get(DISCORD_SECRET)).toBeNull();
  });

  it("changes nothing when Discord doesn't answer", async () => {
    const h = await setup();
    const hook = h.fake.addWebhook();
    h.fake.away = true;
    expect(await h.discord.connect(hook.address)).toMatchObject({ ok: false, reason: "Discord didn't answer. Check this PC is online, then try again." });
    expect(h.discord.state().hook).toBeNull();
  });

  it("can't be done in a copy with Discord switched off", async () => {
    const h = await setup(undefined, null);
    expect(h.discord.state().available).toBe(false);
    expect(await h.discord.connect(h.fake.addWebhook().address)).toMatchObject({ ok: false });
    expect(h.fake.requests).toBe(0);
  });

  it("Disconnect forgets the address and what waits, and keeps the switches and words", async () => {
    const h = await connected("clip");
    await h.discord.save({ post: { post: "clip", words: "Clip! {link}" } });
    h.fake.away = true;
    h.discord.clipMade({ url: "https://clips.twitch.tv/One", by: "streamer" });
    expect(h.discord.state().waiting).toBe(1);
    await h.discord.disconnect();
    expect(await h.secrets.get(DISCORD_SECRET)).toBeNull();
    expect(h.discord.state()).toMatchObject({ hook: null, waiting: 0, posts: { clip: { on: true, words: "Clip! {link}" } } });
    h.fake.away = false;
    await h.time.advance(5 * MINUTE);
    expect(h.fake.posts()).toHaveLength(h.before);
  });
});

describe("the post that you went live", () => {
  it("goes a minute in with the title, category and picture, once for each stream, also when it comes back within 10 minutes", async () => {
    const h = await connected("live");
    const since = h.time.clock.now().getTime();
    startStream(h, since);
    await h.time.advance(LIVE_POST_AFTER_MS - 1_000);
    expect(h.fake.posts()).toHaveLength(h.before);
    await h.time.advance(1_000);
    const [post] = h.fake.posts().slice(h.before);
    expect(post!.body).toMatchObject({
      content: "ComedyMonkey is live! Come and say hello.",
      allowed_mentions: { parse: [] },
      embeds: [
        {
          title: "Building the nether hub",
          url: "https://www.twitch.tv/comedymonkey",
          fields: [
            { name: "Playing", value: "Minecraft", inline: true },
            { name: "Where", value: "twitch.tv/comedymonkey", inline: true },
          ],
          image: { url: `https://static-cdn.jtvnw.net/previews-ttv/live_user_comedymonkey-1280x720.jpg?t=${since + MINUTE}` },
        },
      ],
    });
    // It drops and comes back: stream status says it is the same stream, with the same start.
    h.is.live = null;
    await h.time.advance(5 * MINUTE);
    startStream(h, since);
    await h.time.advance(5 * MINUTE);
    expect(h.fake.posts()).toHaveLength(h.before + 1);
    // Also after a restart.
    const again = await h.restart();
    again.is.live = h.is.live;
    again.discord.streamStarted();
    await again.time.advance(5 * MINUTE);
    expect(again.fake.posts()).toHaveLength(h.before + 1);
    // A new stream is posted.
    startStream(again, again.time.clock.now().getTime());
    await again.time.advance(2 * MINUTE);
    expect(again.fake.posts()).toHaveLength(h.before + 2);
  });

  it("waits through a restart in its first minute", async () => {
    const h = await connected("live");
    startStream(h, h.time.clock.now().getTime());
    await h.time.advance(20_000);
    const again = await h.restart();
    again.is.live = h.is.live;
    await again.time.advance(MINUTE);
    expect(
      again.fake
        .posts()
        .slice(h.before)
        .map((p) => p.body.content),
    ).toEqual(["ComedyMonkey is live! Come and say hello."]);
  });

  it("isn't posted for a test event, while switched off, or when the stream has ended before its minute", async () => {
    const h = await connected();
    startStream(h, h.time.clock.now().getTime());
    await h.time.advance(2 * MINUTE);
    await h.discord.save({ post: { post: "live", on: true } });
    h.is.live = { channel: "1001", since: h.time.clock.now().getTime() + 1 };
    h.discord.streamStarted({ test: true });
    await h.time.advance(2 * MINUTE);
    startStream(h, h.time.clock.now().getTime());
    h.is.live = null;
    await h.time.advance(2 * MINUTE);
    expect(h.fake.posts()).toHaveLength(h.before);
  });

  it("pings whom the streamer chose, and only that post pings: a title or name can't ping anyone", async () => {
    const h = await connected("live", "clip");
    h.is.title = "@everyone come **now** <@&123456789012345678>";
    await h.discord.save({ ping: { who: "role", role: "987654321098765432" } });
    startStream(h, h.time.clock.now().getTime());
    h.discord.clipMade({ url: "https://clips.twitch.tv/Two", by: "streamer" });
    await h.time.advance(2 * MINUTE);
    const [clip, live] = h.fake.posts().slice(h.before);
    expect(clip!.body).toMatchObject({ content: "A new clip from the stream: https://clips.twitch.tv/Two", allowed_mentions: { parse: [] } });
    expect(live!.body.content).toBe("<@&987654321098765432> ComedyMonkey is live! Come and say hello.");
    expect(live!.body.allowed_mentions).toEqual({ parse: [], roles: ["987654321098765432"] });
    await h.discord.save({ post: { post: "live", words: "{title}" } });
    await h.discord.save({ ping: { who: "everyone", role: null } });
    startStream(h, h.time.clock.now().getTime());
    await h.time.advance(2 * MINUTE);
    const last = h.fake.posts().at(-1)!;
    // Only the ping in front is real: the title's own @everyone is made quiet (DISC4-5).
    expect(last.body.content).toBe("@everyone @\u200beveryone come \\*\\*now\\*\\* \\<@&123456789012345678\\>");
    expect(last.body.allowed_mentions).toEqual({ parse: ["everyone"] });
  });
});

describe("when Discord doesn't take a post", () => {
  it("tries again for 10 minutes from its first try, says so in Activity, and the page shows it until one goes", async () => {
    const h = await connected("clip");
    h.fake.down = true;
    h.discord.clipMade({ url: "https://clips.twitch.tv/Three", by: "streamer" });
    await h.time.advance(9 * MINUTE);
    expect(h.notes).toEqual([]);
    expect(h.discord.state().waiting).toBe(1);
    await h.time.advance(3 * MINUTE);
    expect(h.notes).toEqual(["Discord didn't take “A new clip” for 10 minutes, so it wasn't posted. Discord had trouble (error 503)."]);
    expect(h.discord.state()).toMatchObject({ waiting: 0, failed: { what: "A new clip", reason: "Discord had trouble (error 503)." } });
    h.fake.down = false;
    h.discord.clipMade({ url: "https://clips.twitch.tv/Four", by: "streamer" });
    await h.time.advance(MINUTE);
    expect(h.discord.state().failed).toBeNull();
    expect(
      h.fake
        .posts()
        .slice(h.before)
        .map((p) => p.body.content),
    ).toEqual(["A new clip from the stream: https://clips.twitch.tv/Four"]);
  });

  it("waits as long as Discord asks when it is busy", async () => {
    const h = await connected("clip");
    h.fake.limit(1, 7);
    h.discord.clipMade({ url: "https://clips.twitch.tv/Five", by: "streamer" });
    await h.time.advance(6_000);
    expect(h.fake.posts()).toHaveLength(h.before);
    await h.time.advance(1_500);
    expect(h.fake.posts()).toHaveLength(h.before + 1);
  });

  it("stops when the webhook was deleted in Discord, and a new address starts it again", async () => {
    const h = await connected("clip", "schedule");
    h.fake.deleteWebhook(h.hook.id);
    h.discord.clipMade({ url: "https://clips.twitch.tv/Six", by: "streamer" });
    h.discord.scheduleChanged({ change: "added", title: "Charity night", category: "", startsAt: null, weekly: false });
    await h.time.advance(MINUTE);
    expect(h.discord.state()).toMatchObject({ needs: "gone", waiting: 0 });
    expect(h.notes).toEqual([
      "Discord says the address for your posts is gone, so “A new clip” and 1 more wasn't posted. Paste a new one in the Studio, under Integrations, Discord.",
    ]);
    // Nothing more is tried until a new address is pasted.
    const requests = h.fake.requests;
    h.discord.clipMade({ url: "https://clips.twitch.tv/Seven", by: "streamer" });
    await h.time.advance(MINUTE);
    expect(h.fake.requests).toBe(requests);
    const fresh = h.fake.addWebhook("New hook");
    expect(await h.discord.connect(fresh.address)).toMatchObject({ ok: true, state: { needs: null, hook: { name: "New hook" } } });
  });

  it("a post on its way when another address is pasted isn't sent to the new channel", async () => {
    const h = await connected("clip");
    h.fake.down = true;
    h.discord.clipMade({ url: "https://clips.twitch.tv/Eight", by: "streamer" });
    await h.time.advance(1_000);
    h.fake.down = false;
    await h.discord.connect(h.fake.addWebhook("Other").address);
    await h.time.advance(5 * MINUTE);
    expect(h.fake.posts().map((p) => p.body.content)).not.toContain("A new clip from the stream: https://clips.twitch.tv/Eight");
  });

  it("a post waiting survives a restart", async () => {
    const h = await connected("clip");
    h.fake.away = true;
    h.discord.clipMade({ url: "https://clips.twitch.tv/Nine", by: "streamer" });
    await h.time.advance(1_000);
    const again = await h.restart();
    again.fake.away = false;
    await again.time.advance(1_000);
    expect(again.fake.posts().at(-1)!.body.content).toBe("A new clip from the stream: https://clips.twitch.tv/Nine");
  });
});

describe("rehearsal", () => {
  it("sends nothing to Discord while one runs; what is real waits and goes when it ends, the recap and the live post too", async () => {
    const h = await connected("clip", "recap", "live");
    h.fake.away = true;
    h.discord.clipMade({ url: "https://clips.twitch.tv/Ten", by: "streamer" });
    await h.time.advance(1_000);
    h.rehearse(true);
    h.fake.away = false;
    h.discord.clipMade({ url: "https://clips.twitch.tv/Eleven", by: "streamer" });
    // The real stream's recap, 10 minutes after it ended, while a rehearsal runs (RECAP4-9): kept, not refused.
    expect(h.discord.postRecap({ title: "t", category: "c", durationMinutes: 1, newFollowers: 0, thanks: [] })).toEqual({ ok: true });
    // Pressed by hand on the page: refused, with the reason.
    expect(h.discord.postRecap({ title: "t", category: "c", durationMinutes: 1, newFollowers: 0, thanks: [] }, { byHand: true })).toEqual({
      ok: false,
      reason: REHEARSAL_WORDS,
    });
    expect(await h.discord.test()).toMatchObject({ ok: false, reason: REHEARSAL_WORDS });
    // A rehearsal's own stream start is never a post.
    h.is.live = { channel: "1001", since: h.time.clock.now().getTime() };
    h.discord.streamStarted({ rehearsal: true });
    expect(h.discord.state().waiting).toBe(3);
    // Going live while it runs (DISC4-3): the real stream's post is kept, and goes once the rehearsal has ended.
    h.discord.streamStarted();
    expect(h.discord.state().waiting).toBe(4);
    await h.time.advance(5 * MINUTE);
    expect(h.fake.posts()).toHaveLength(h.before);
    h.rehearse(false);
    await h.time.advance(MINUTE);
    const posted = h.fake
      .posts()
      .slice(h.before)
      .map((p) => p.body.content ?? p.body.embeds?.[0]?.title ?? "");
    expect(posted).toHaveLength(4);
    expect(posted.filter((p) => p.startsWith("A new clip"))).toEqual([
      "A new clip from the stream: https://clips.twitch.tv/Ten",
      "A new clip from the stream: https://clips.twitch.tv/Eleven",
    ]);
    expect(h.discord.state()).toMatchObject({ waiting: 0, failed: null });
  });
});

describe("the Post to Discord step (decision record 34, S-17-discord)", () => {
  const contextOf = (h: Harness, variables: Record<string, string>, how: { test?: boolean; rehearsal?: boolean; replay?: boolean } = {}) => {
    const notes: string[] = [];
    const ctx = {
      test: how.test === true,
      ...(how.rehearsal ? { rehearsal: true } : {}),
      ...(how.replay ? { replay: true } : {}),
      variables,
      note: (t: string) => void notes.push(t),
      sleep: (ms: number) => h.time.advance(ms).then(() => true),
    } as unknown as ActionContext;
    return { ctx, notes };
  };
  const step = (h: Harness, params: Record<string, unknown>) => h.discord.stepAction.parse(params);

  it("is greyed until Discord is connected, and needs a look when its address is gone", async () => {
    const h = await setup();
    expect(h.discord.stepAction.problem?.(step(h, { words: "Hi" }))).toBe(STEP_NOT_CONNECTED);
    const c = await connected();
    expect(c.discord.stepAction.problem?.(step(c, { words: "Hi" }))).toBeNull();
    expect(c.discord.stepAction.problem?.(step(c, { words: "Hi", ping: "role" }))).toBe("Paste the role's id, under Who gets pinged.");
    c.fake.deleteWebhook(c.hook.id);
    await expect(Promise.resolve(c.discord.stepAction.run(step(c, { words: "Hi" }), contextOf(c, {}).ctx))).rejects.toThrow(/gone/);
    expect(c.discord.stepAction.problem?.(step(c, { words: "Hi" }))).toMatch(/gone/);
  });

  it("posts what the event put in as typed: no formatting, no link and no ping from a viewer, only the ping chosen", async () => {
    const h = await connected();
    const { ctx, notes } = contextOf(h, { user: "*sam*", message: "@everyone see https://bad.example now", clip_url: "https://clips.twitch.tv/Ten" });
    await h.discord.stepAction.run(step(h, { words: "**{user}** says {message} {clip_url}", ping: "here" }), ctx);
    const post = h.fake.posts().at(-1)!;
    expect(post.body.content).toBe("@here **\\*sam\\*** says @\u200beveryone see https:\u200b//bad\u200b.example now https://clips.twitch.tv/Ten");
    expect(post.body.allowed_mentions).toEqual({ parse: ["everyone"] });
    expect(notes.at(-1)).toMatch(/^Posted to Discord “/);
    expect(stepContent("{who} and {{braces}}", {})).toBe("{who} and {braces}");
  });

  it("is only listed in Test this rule, a replay and a rehearsal; the step's own Test posts, but not while rehearsing", async () => {
    const h = await connected();
    for (const how of [{ test: true }, { test: true, replay: true }, { rehearsal: true }]) {
      const { ctx, notes } = contextOf(h, { user: "sam" }, how);
      await h.discord.stepAction.run(step(h, { words: "Thanks {user}" }), ctx);
      expect(notes.at(-1)).toMatch(
        /^(Test run: listed, not posted|Replay: not posted again|Rehearsal: listed, not posted)\. Would post to Discord “Thanks sam”$/,
      );
    }
    expect(h.fake.posts()).toHaveLength(h.before);
    // A real event while rehearsing is listed by the engine before the step runs (rehearsal/listed.ts).
    const listed: string[] = [];
    expect(createRehearsalListing({ notSent: (w) => void listed.push(w) })(h.discord.stepAction, step(h, { words: "Hi" }), (t) => t)).toBe(
      "Rehearsal: listed, not sent.",
    );
    expect(listed).toEqual(['post to Discord: "Hi"']);
    expect(await h.discord.testStep({ words: "Testing {user}" }, { user: "sam" })).toMatchObject({ ok: true, words: "Posted to Discord" });
    expect(h.fake.posts().at(-1)!.body.content).toBe("Testing sam");
    h.rehearse(true);
    expect(await h.discord.testStep({ words: "Testing" }, {})).toMatchObject({ ok: false, words: REHEARSAL_WORDS });
    expect(h.fake.posts()).toHaveLength(h.before + 1);
  });

  it("waits once when Discord asks for a few seconds, and fails with the reason otherwise", async () => {
    const h = await connected();
    h.fake.limit(1, 2);
    const { ctx } = contextOf(h, {});
    await h.discord.stepAction.run(step(h, { words: "Once" }), ctx);
    expect(h.fake.posts().at(-1)!.body.content).toBe("Once");
    h.fake.down = true;
    await expect(Promise.resolve(h.discord.stepAction.run(step(h, { words: "Twice" }), ctx))).rejects.toThrow(
      "Discord had trouble (error 503). Nothing was posted.",
    );
    expect(await h.discord.testStep({ words: "" }, {})).toMatchObject({ ok: false, words: "The step has no words to post." });
  });
});

describe("the recap and the schedule", () => {
  it("thanks people by name, as typed, and never more than Discord takes", async () => {
    const h = await connected("recap");
    expect(h.discord.postRecap({ title: "Nether_hub", category: "Minecraft", durationMinutes: 65, newFollowers: 3, thanks: ["dee_dee", "Sam"] })).toEqual({
      ok: true,
    });
    h.discord.postRecap({ title: "Quiet one", category: "Art", durationMinutes: 45, newFollowers: 0, thanks: [] });
    const many = Array.from({ length: 100 }, (_, i) => `a_very_long_viewer_name_${i}`.slice(0, 25));
    h.discord.postRecap({ title: "Big", category: "Art", durationMinutes: 600, newFollowers: 200, thanks: many });
    await h.time.advance(MINUTE);
    const [one, two, three] = h.fake
      .posts()
      .slice(h.before)
      .map((p) => p.body.content!);
    expect(one).toBe("Thanks for watching Nether\\_hub: 1 hour 5 minutes of Minecraft, and 3 new followers. Thank you to dee\\_dee and Sam!");
    expect(two).toBe("Thanks for watching Quiet one: 45 minutes of Art, and no new followers. Thank you to everyone who watched!");
    expect(Array.from(three!).length).toBeLessThanOrEqual(DISCORD_LIMITS.content);
    expect(three).toMatch(/ and \d+ more!$/);
  });

  it('says 1 new follower, and words saved with "{followers} new followers" still read right', async () => {
    const h = await connected("recap");
    const recap = { title: "t", category: "c", durationMinutes: 1, newFollowers: 1, thanks: [] };
    h.discord.postRecap(recap);
    await h.time.advance(MINUTE);
    await h.discord.save({ post: { post: "recap", words: "We had {followers} new followers today, {title}." } });
    h.discord.postRecap({ ...recap, newFollowers: 14 });
    await h.time.advance(MINUTE);
    expect(
      h.fake
        .posts()
        .slice(h.before)
        .map((p) => p.body.content),
    ).toEqual(["Thanks for watching t: 1 minute of c, and 1 new follower. Thank you to everyone who watched!", "We had 14 new followers today, t."]);
  });

  it("a name that is a web address is no link and makes no preview card: SUPPRESS_EMBEDS, and a zero-width space in each address", async () => {
    const h = await connected("recap");
    const thanks = ["https://free-nitro.example/claim", "http://a.example", "www.example.com", "discord.gg/abcdef", "free-nitro.example/claim", "Sam"];
    expect(h.discord.postRecap({ title: "t", category: "c", durationMinutes: 1, newFollowers: 0, thanks })).toEqual({ ok: true });
    await h.time.advance(MINUTE);
    const [post] = h.fake.posts().slice(h.before);
    expect(post!.body.flags).toBe(4);
    const content = post!.body.content!;
    // Nothing Discord reads as an address: no scheme, no "www.", no invite, no "name.tld/".
    expect(content).not.toMatch(/https?:\/\//);
    expect(content).not.toMatch(/www\./);
    expect(content).not.toMatch(/discord\.gg/);
    expect(content).not.toMatch(/[a-z0-9-]\.[a-z]{2,}/i);
    // It looks the same.
    expect(content.replaceAll("\u200b", "")).toBe(
      "Thanks for watching t: 1 minute of c, and no new followers. Thank you to https://free-nitro.example/claim, http://a.example, www.example.com, discord.gg/abcdef, free-nitro.example/claim and Sam!",
    );
    // The other posts carry no flags.
    expect(h.fake.posts()[0]!.body.flags).toBeUndefined();
  });

  it("the recap's switch decides, except for Post to Discord on the recap page", async () => {
    const h = await connected();
    const recap = { title: "t", category: "c", durationMinutes: 1, newFollowers: 0, thanks: [] };
    expect(h.discord.postRecap(recap)).toMatchObject({ ok: false });
    expect(h.discord.postRecap(recap, { byHand: true })).toEqual({ ok: true });
    await h.time.advance(MINUTE);
    expect(h.fake.posts()).toHaveLength(h.before + 1);
  });

  it("a schedule change gives its time in each reader's own time zone", async () => {
    const h = await connected("schedule");
    const startsAt = Date.UTC(2026, 11, 23, 19);
    h.discord.scheduleChanged({ change: "moved", title: "Building", category: "Minecraft", startsAt, weekly: false });
    h.discord.scheduleChanged({ change: "added", title: "Weekly build", category: "Minecraft", startsAt, weekly: true });
    await h.time.advance(MINUTE);
    expect(
      h.fake
        .posts()
        .slice(h.before)
        .map((p) => p.body.content),
    ).toEqual([`Moved: Building, <t:${startsAt / 1000}:F>.`, `New on the schedule: Weekly build, every week from <t:${startsAt / 1000}:F>.`]);
  });
});

describe("saving", () => {
  it("refuses empty words and a role without its id, and a preview shows the words before they are saved", async () => {
    const h = await connected();
    await expect(h.discord.save({ post: { post: "clip", words: "  " } })).rejects.toThrow("Type the words to post.");
    await expect(h.discord.save({ ping: { who: "role", role: null } })).rejects.toThrow("Paste the role's id first.");
    expect(h.discord.preview("live", "{channel} is on: {title}")).toMatchObject({
      name: "Stream news",
      content: "ComedyMonkey is on: Building the nether hub",
      embed: { title: "Building the nether hub", picture: true },
    });
    expect(h.discord.state().posts.live.words).toBe("{channel} is live! Come and say hello.");
  });
});

describe("the fourth review's faults (DISC4)", () => {
  it("a cancel of one week of a weekly stream names that day, not every week (DISC4-1)", async () => {
    const h = await connected("schedule");
    const friday = Date.UTC(2027, 0, 8, 19, 0);
    h.discord.scheduleChanged({ change: "cancelled", title: "Survival with the Guild", category: "Minecraft", startsAt: friday, weekly: true });
    await h.time.advance(1_000);
    expect(h.fake.posts().at(-1)!.body.content).toBe(`Cancelled: Survival with the Guild, <t:${friday / 1000}:F>.`);
  });

  it("posts only the clips the streamer made, not a viewer's !clip or a rule's (DISC4-2)", async () => {
    const h = await connected("clip");
    h.discord.clipMade({ url: "https://clips.twitch.tv/ByAViewer", by: "chat" });
    h.discord.clipMade({ url: "https://clips.twitch.tv/ByACheerRule", by: "rule" });
    h.discord.clipMade({ url: "https://clips.twitch.tv/MyOwn", by: "streamer" });
    await h.time.advance(MINUTE);
    expect(
      h.fake
        .posts()
        .slice(h.before)
        .map((p) => p.body.content),
    ).toEqual(["A new clip from the stream: https://clips.twitch.tv/MyOwn"]);
  });

  it("the post that you went live waits while stream status is finding out after a restart, then goes (DISC4-4)", async () => {
    const h = await connected("live");
    const since = h.time.clock.now().getTime();
    h.fake.down = true;
    startStream(h, since);
    await h.time.advance(LIVE_POST_AFTER_MS + 1_000);
    expect(h.discord.state().waiting).toBe(1);
    // ShowSteward is closed and opened again a minute later; Discord is fine again, and stream status is still checking.
    h.stop();
    await h.time.advance(MINUTE);
    h.fake.down = false;
    const again = await h.restart();
    again.is.live = "checking";
    await again.time.advance(10_000);
    expect(again.fake.posts()).toHaveLength(h.before);
    expect(again.discord.state().waiting).toBe(1);
    // It finds the same stream, which isn't announced again: the waiting post goes.
    again.is.live = { channel: "1001", since };
    await again.time.advance(10_000);
    expect(
      again.fake
        .posts()
        .slice(h.before)
        .map((p) => p.body.content),
    ).toEqual(["ComedyMonkey is live! Come and say hello."]);
    expect(again.notes).toEqual([]);
  });

  it("the post that you went live waits through a drop, and Activity says so when the stream doesn't come back (DISC4-4)", async () => {
    const h = await connected("live");
    const since = h.time.clock.now().getTime();
    startStream(h, since);
    h.is.live = null; // dropped within its minute
    await h.time.advance(3 * MINUTE);
    expect(h.discord.state().waiting).toBe(1);
    // Back within 10 minutes: the same stream, posted once.
    h.is.live = { channel: "1001", since };
    h.discord.streamStarted();
    await h.time.advance(10_000);
    expect(h.fake.posts()).toHaveLength(h.before + 1);

    const later = h.time.clock.now().getTime();
    startStream(h, later);
    h.is.live = null;
    await h.time.advance(12 * MINUTE);
    expect(h.fake.posts()).toHaveLength(h.before + 1);
    expect(h.notes).toEqual(["“You went live” wasn't posted to Discord: the stream had ended before it could go."]);
    expect(h.discord.state()).toMatchObject({ waiting: 0, failed: { what: "You went live", reason: "The stream had ended." } });
  });

  it("a post that waited while ShowSteward was closed isn't sent days later, and Activity says so (DISC4-6)", async () => {
    const c = await connected("schedule");
    let h: Harness = c;
    const before = c.before;
    h.fake.down = true;
    const friday = h.time.clock.now().getTime() + 2 * 86_400_000;
    h.discord.scheduleChanged({ change: "moved", title: "Survival", category: "Minecraft", startsAt: friday, weekly: true });
    await h.time.advance(2_000);
    h = await h.restart();
    h.stop();
    await h.time.advance(5 * 86_400_000);
    h.fake.down = false;
    h = await h.restart();
    await h.time.advance(1_000);
    expect(h.fake.posts()).toHaveLength(before);
    expect(h.notes).toEqual(["“A change to your schedule” wasn't posted to Discord: it waited more than 10 minutes, so it would have been out of date."]);
    expect(h.discord.state()).toMatchObject({ waiting: 0, failed: { what: "A change to your schedule", reason: "It waited more than 10 minutes." } });

    // One never tried has an age too: ShowSteward was closed the moment it was made, and opened 20 minutes later.
    await h.discord.save({ post: { post: "clip", on: true } });
    h.discord.clipMade({ url: "https://clips.twitch.tv/Old", by: "streamer" });
    h.stop();
    await h.time.advance(20 * MINUTE);
    h = await h.restart();
    h.discord.clipMade({ url: "https://clips.twitch.tv/New", by: "streamer" });
    await h.time.advance(MINUTE);
    expect(
      h.fake
        .posts()
        .slice(before)
        .map((p) => p.body.content),
    ).toEqual(["A new clip from the stream: https://clips.twitch.tv/New"]);
    expect(h.notes).toEqual(["“A new clip” wasn't posted to Discord: it waited more than 10 minutes, so it would have been out of date."]);
  });

  it("a one-off stream's change isn't posted once the stream has started (DISC4-6)", async () => {
    const h = await connected("schedule");
    h.fake.down = true;
    const soon = h.time.clock.now().getTime() + 3 * MINUTE;
    h.discord.scheduleChanged({ change: "moved", title: "Quick one", category: "Art", startsAt: soon, weekly: false });
    await h.time.advance(3 * MINUTE);
    h.fake.down = false;
    await h.time.advance(3 * MINUTE);
    expect(h.fake.posts()).toHaveLength(h.before);
    expect(h.notes).toEqual(["“A change to your schedule” wasn't posted to Discord: the stream it was about had started by the time it could go."]);
  });

  it("with @here chosen, a title's @everyone, @here or role pings nobody; only the chosen ping is real (DISC4-5)", async () => {
    const title = "@everyone and @here and @Everyone come <@&123456789012345678>";
    const built = liveMessage("{channel} is live: {title} @everyone", {
      name: "ComedyMonkey",
      login: "comedymonkey",
      title,
      category: "Minecraft",
      picture: null,
    });
    const quiet = "ComedyMonkey is live: @\u200beveryone and @\u200bhere and @\u200bEveryone come \\<@&123456789012345678\\> @\u200beveryone";
    const role = "987654321098765432";
    for (const [who, before, allowed] of [
      ["nobody", "", { parse: [] }],
      ["here", "@here ", { parse: ["everyone"] }],
      ["everyone", "@everyone ", { parse: ["everyone"] }],
      ["role", `<@&${role}> `, { parse: [], roles: [role] }],
    ] as const) {
      const body = bodyOf(built, { who, role: who === "role" ? role : null }) as { content: string; allowed_mentions: unknown };
      expect(body.content, who).toBe(`${before}${quiet}`);
      expect(body.allowed_mentions, who).toEqual(allowed);
      // The only "@everyone" or "@here" Discord could read as a ping is the one put in front.
      expect(body.content.match(/@(everyone|here)/gi) ?? [], who).toEqual(before.startsWith("@") ? [before.trim()] : []);
    }
    // Through a real post too.
    const h = await connected("live");
    await h.discord.save({ ping: { who: "here", role: null } });
    await h.discord.save({ post: { post: "live", words: "{title}" } });
    h.is.title = "@everyone come watch the finale";
    startStream(h, h.time.clock.now().getTime());
    await h.time.advance(2 * MINUTE);
    expect(h.fake.posts().at(-1)!.body).toMatchObject({ content: "@here @\u200beveryone come watch the finale", allowed_mentions: { parse: ["everyone"] } });
  });

  it("a refused new address says it wasn't kept, and posts go on to the old channel (DISC4-8)", async () => {
    const h = await connected("clip");
    expect(await h.discord.connect("https://discord.com/api/webhooks/123/notatoken")).toMatchObject({
      ok: false,
      kept: false,
      state: { hook: { name: "Stream news" } },
    });
    const gone = h.fake.addWebhook("Old");
    h.fake.deleteWebhook(gone.id);
    expect(await h.discord.connect(gone.address)).toMatchObject({ ok: false, kept: false, state: { hook: { name: "Stream news" }, needs: null } });
    h.discord.clipMade({ url: "https://clips.twitch.tv/StillOld", by: "streamer" });
    await h.time.advance(MINUTE);
    expect(h.fake.posts().at(-1)).toMatchObject({ webhook: h.hook.id, body: { content: "A new clip from the stream: https://clips.twitch.tv/StillOld" } });
    // Kept, and only the test was refused: kept is true, and the new channel is the one now.
    const other = h.fake.addWebhook("Other");
    h.fake.limit(1, 7);
    expect(await h.discord.connect(other.address)).toMatchObject({ ok: false, kept: true, state: { hook: { name: "Other" } } });
    // Send a test never keeps anything.
    h.fake.down = true;
    expect(await h.discord.test()).toMatchObject({ ok: false, kept: false });
  });

  it("after a restart the address is given to the log's redactor before it is used (DISC4-9)", async () => {
    const h = await connected("clip");
    const again = await h.restart();
    expect(again.redacted).toEqual([]);
    again.discord.clipMade({ url: "https://clips.twitch.tv/AfterRestart", by: "streamer" });
    await again.time.advance(MINUTE);
    expect(again.fake.posts().at(-1)!.body.content).toBe("A new clip from the stream: https://clips.twitch.tv/AfterRestart");
    expect(again.redacted).toEqual(expect.arrayContaining([h.hook.address, h.hook.token]));
  });
});
