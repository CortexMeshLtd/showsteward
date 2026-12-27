/**
 * Moderating chat (D-06 to D-10) with the real Helix client and sign-in against the fake Twitch.
 * The event connection is a stub that hands over notifications. Nothing reaches the network.
 */
import { chatUserTargetSchema, type ChatSettingsState, type TwitchConnectionState, type TwitchFeature } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { TwitchNotification } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpRequest, type HttpResponse } from "../ports/index.js";
import { scopesFor } from "../twitch-auth/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createModeration } from "./index.js";
import { COUNT_TOGETHER_MS, pretendModeration } from "./moderation.js";

const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey" };
const owl = { id: "2002", login: "mossy_owl", display_name: "mossy_owl", description: "Knitting, tea and block games.", created_at: "2023-03-14T10:00:00Z" };
const answer = (status: number, body?: unknown): HttpResponse => ({
  status,
  headers: { "ratelimit-remaining": "799" },
  body: body === undefined ? "" : JSON.stringify(body),
});
const SETTINGS = {
  broadcaster_id: "1001",
  slow_mode: false,
  slow_mode_wait_time: null,
  follower_mode: false,
  follower_mode_duration: null,
  subscriber_mode: false,
  emote_mode: false,
  unique_chat_mode: false,
};

/** `scopes`: what the streamer grants, when not everything asked for. */
async function setup(features: TwitchFeature[] = ["moderation", "vips", "chatters"], scopes?: string[]) {
  const h = await createTwitchHarness();
  await h.signIn(streamer, features, scopes);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const sent: { key: string; query: Record<string, string>; body: unknown }[] = [];
  const record = (key: string, req: HttpRequest, url: URL): void =>
    void sent.push({ key, query: Object.fromEntries(url.searchParams), body: req.body ? JSON.parse(req.body) : undefined });
  h.twitch.route("GET /helix/users", (_req, url) => answer(200, { data: url.searchParams.get("login") === "nobody" ? [] : [owl] }));
  h.twitch.route("GET /helix/chat/settings", () => answer(200, { data: [SETTINGS] }));
  let notify: (n: TwitchNotification) => void = () => undefined;
  const declared: string[] = [];
  const eventSub = {
    declare: (d: { type: string }) => (declared.push(d.type), () => undefined),
    onNotification: (listener: (n: TwitchNotification) => void) => ((notify = listener), () => undefined),
    state: (): TwitchConnectionState => ({ state: "connected" }) as TwitchConnectionState,
    subscribe: () => () => undefined,
  };
  const moderation = createModeration({ helix, auth: h.auth, eventSub, clock: h.time.clock, logger: silentLogger });
  const published: ChatSettingsState[] = [];
  moderation.subscribeSettings((s) => published.push(s));
  moderation.start();
  await h.time.settle();
  return { ...h, moderation, sent, record, declared, published, notify: (n: TwitchNotification) => notify(n) };
}

describe("moderation actions", () => {
  it("reads the chat modes again when another channel signs in, and does not show the old channel's", async () => {
    const { moderation, signIn, twitch, time } = await setup();
    expect(moderation.settings().modes).not.toBeNull();
    const asked: (string | null)[] = [];
    twitch.route("GET /helix/chat/settings", (_req, url) => (asked.push(url.searchParams.get("broadcaster_id")), answer(500)));
    await signIn({ id: "1002", login: "other", displayName: "Other" }, ["moderation"], undefined, true);
    await time.settle();
    expect(asked[0]).toBe("1002");
    expect(moderation.settings().modes).toBeNull();
  });

  it("times out, bans, warns and deletes through Helix as the streamer, looking a name up first", async () => {
    const { twitch, moderation, sent, record } = await setup();
    twitch.route("POST /helix/moderation/bans", (req, url) => (record("ban", req, url), answer(200, { data: [] })));
    twitch.route("POST /helix/moderation/warnings", (req, url) => (record("warn", req, url), answer(200, { data: [] })));
    twitch.route("DELETE /helix/moderation/chat", (req, url) => (record("delete", req, url), answer(204)));

    expect(await moderation.moderate({ action: "timeout", user: { login: "@Mossy_Owl" }, seconds: 600, reason: " spoilers " })).toEqual({
      ok: true,
      done: "Timed out mossy_owl for 10 minutes",
    });
    expect(await moderation.moderate({ action: "ban", user: { id: "2002", name: "mossy_owl" } })).toEqual({ ok: true, done: "Banned mossy_owl" });
    expect(await moderation.moderate({ action: "warn", user: { id: "2002", name: "mossy_owl" }, reason: "No spoilers" })).toMatchObject({ ok: true });
    expect(await moderation.moderate({ action: "delete", messageId: "m-1" })).toEqual({ ok: true, done: "Message deleted" });
    expect(await moderation.moderate({ action: "clear" })).toEqual({ ok: true, done: "Chat cleared" });

    const mod = { broadcaster_id: "1001", moderator_id: "1001" };
    expect(sent).toEqual([
      { key: "ban", query: mod, body: { data: { user_id: "2002", duration: 600, reason: "spoilers" } } },
      { key: "ban", query: mod, body: { data: { user_id: "2002" } } },
      { key: "warn", query: mod, body: { data: { user_id: "2002", reason: "No spoilers" } } },
      { key: "delete", query: { ...mod, message_id: "m-1" }, body: undefined },
      { key: "delete", query: mod, body: undefined },
    ]);
  });

  it("the chat filters' own time-outs leave a share of Twitch's allowance for a person's", async () => {
    const { twitch, moderation, time } = await setup();
    let bans = 0;
    const reset = String(Math.ceil(time.clock.now().getTime() / 1000) + 10);
    const headers = { "ratelimit-limit": "800", "ratelimit-remaining": "150", "ratelimit-reset": reset };
    twitch.route("POST /helix/moderation/bans", () => (bans++, { ...answer(200, { data: [] }), headers }));
    const timeout = { action: "timeout", user: { id: "2002", name: "mossy_owl" }, seconds: 60 } as const;
    await moderation.moderate(timeout);
    const own = moderation.moderate(timeout, { background: true });
    await time.settle();
    expect(bans).toBe(1);
    expect(await moderation.moderate(timeout)).toMatchObject({ ok: true });
    expect(bans).toBe(2);
    await time.advance(12_000);
    expect(await own).toMatchObject({ ok: true });
  });

  it("says plainly why Twitch refused, names a missing permission, and never acts on the streamer's own account", async () => {
    const { moderation } = await setup(["chatters"]);
    expect(await moderation.moderate({ action: "vip", user: { id: "2002", name: "mossy_owl" }, on: true })).toEqual({
      ok: false,
      reason: "ShowSteward does not have Twitch's permission to add and remove VIPs and moderators yet. Choose Allow on Twitch, then try again.",
      feature: "vips",
    });
    expect(await moderation.moderate({ action: "ban", user: { id: "2002", name: "mossy_owl" } })).toEqual({
      ok: false,
      reason: "ShowSteward does not have Twitch's permission to moderate your chat yet. Choose Allow on Twitch, then try again.",
      feature: "moderation",
    });
    expect(await moderation.moderate({ action: "ban", user: { id: "1001" } })).toEqual({
      ok: false,
      reason: "You cannot do that to your own account.",
      feature: null,
    });
    expect(await moderation.moderate({ action: "ban", user: { login: "nobody" } })).toEqual({
      ok: false,
      reason: "There is no Twitch account called nobody.",
      feature: null,
    });

    const h = await setup();
    h.twitch.route("POST /helix/channels/vips", () => answer(422, { status: 422, message: "The user in the user_id query parameter is a moderator." }));
    expect(await h.moderation.moderate({ action: "vip", user: { id: "2002", name: "mossy_owl" }, on: true })).toMatchObject({
      ok: false,
      reason: "mossy_owl is a moderator. Remove them as a moderator first.",
    });
    h.twitch.route("POST /helix/chat/announcements", () => answer(429, { status: 429, message: "Too many announcements." }));
    expect(await h.moderation.moderate({ action: "announce", message: "Hello" })).toMatchObject({
      reason: "Twitch allows one announcement every 2 seconds. Try again in a moment.",
    });
    h.twitch.route("DELETE /helix/moderation/chat", () => answer(404, { status: 404, message: "The specified message was created more than 6 hours ago." }));
    expect(JSON.stringify(await h.moderation.moderate({ action: "delete", messageId: "old" }))).toContain("6 hours");
  });
});

describe("chat modes", () => {
  it("asks Twitch at sign-in, changes only what was asked, and follows channel.chat_settings.update", async () => {
    const { twitch, moderation, record, sent, declared, published, notify } = await setup();
    expect(declared).toEqual(["channel.chat_settings.update"]);
    expect(moderation.settings()).toEqual({
      modes: { slowSeconds: null, followersMinutes: null, subscribersOnly: false, emotesOnly: false, uniqueChat: false },
      reason: null,
    });

    twitch.route(
      "PATCH /helix/chat/settings",
      (req, url) => (record("modes", req, url), answer(200, { data: [{ ...SETTINGS, slow_mode: true, slow_mode_wait_time: 10 }] })),
    );
    expect(await moderation.moderate({ action: "modes", modes: { slowSeconds: 10, emotesOnly: false } })).toEqual({
      ok: true,
      done: "Slow mode on: 10 seconds. Emote-only off",
    });
    expect(sent[0]!.body).toEqual({ slow_mode: true, slow_mode_wait_time: 10, emote_mode: false });
    await moderation.moderate({ action: "modes", modes: { followersMinutes: null } });
    expect(sent[1]!.body).toEqual({ follower_mode: false });
    expect(published.at(-1)?.modes?.slowSeconds).toBe(10);

    notify({
      messageId: "n1",
      subscriptionId: "s1",
      type: "channel.chat_settings.update",
      version: "1",
      timestamp: 0,
      event: {
        broadcaster_user_id: "1001",
        emote_mode: false,
        follower_mode: true,
        follower_mode_duration_minutes: 0,
        slow_mode: false,
        slow_mode_wait_time_seconds: null,
        subscriber_mode: true,
        unique_chat_mode: false,
      },
    });
    expect(moderation.settings().modes).toEqual({ slowSeconds: null, followersMinutes: 0, subscribersOnly: true, emotesOnly: false, uniqueChat: false });
  });
});

describe("chatters and a viewer's card", () => {
  it("lists chatters across pages with Twitch's total, leaving the streamer out of both, and asks for the permission when it is missing", async () => {
    const { twitch, moderation } = await setup();
    twitch.route("GET /helix/chat/chatters", (_req, url) =>
      url.searchParams.get("after")
        ? answer(200, { data: [{ user_id: "3", user_login: "teacup_dragon", user_name: "teacup_dragon" }], pagination: {}, total: 3 })
        : answer(200, {
            data: [
              { user_id: "1001", user_login: "comedymonkey", user_name: "comedymonkey" },
              { user_id: "2002", user_login: "mossy_owl", user_name: "mossy_owl" },
            ],
            pagination: { cursor: "next" },
            total: 3,
          }),
    );
    const result = await moderation.chatters();
    expect(result).toMatchObject({ ok: true, total: 2, chatters: [{ login: "mossy_owl" }, { login: "teacup_dragon" }] });

    const bare = await setup(["moderation"], scopesFor(["chat-read", "chat-send", "alerts", "moderation"]));
    expect(await bare.moderation.chatters()).toMatchObject({ ok: false, feature: "chatters" });
  });

  it("lists a viewer once when the list moved between pages and Twitch put them on both (VIEW5-2: twice meant double watch time and points)", async () => {
    const { twitch, moderation } = await setup();
    const mossy = { user_id: "2002", user_login: "mossy_owl", user_name: "mossy_owl" };
    twitch.route("GET /helix/chat/chatters", (_req, url) =>
      url.searchParams.get("after")
        ? answer(200, { data: [mossy, { user_id: "3", user_login: "teacup_dragon", user_name: "teacup_dragon" }], pagination: {}, total: 2 })
        : answer(200, { data: [mossy], pagination: { cursor: "next" }, total: 2 }),
    );
    const result = await moderation.chatters();
    expect(result.ok && result.chatters.map((c) => c.id)).toEqual(["2002", "3"]);
  });

  it("reads the list once for watch time and points when they count at about the same moment (PERF-06)", async () => {
    const { twitch, moderation, time, signIn } = await setup();
    const asked: (string | null)[] = [];
    let viewer = 2002;
    twitch.route("GET /helix/chat/chatters", (_req, url) => {
      asked.push(url.searchParams.get("broadcaster_id"));
      const id = String(viewer++);
      return answer(200, { data: [{ user_id: id, user_login: `v${id}`, user_name: `v${id}` }], pagination: {}, total: 1 });
    });
    const ids = (result: Awaited<ReturnType<typeof moderation.chatters>>) => (result.ok ? result.chatters.map((c) => c.id) : null);
    // Both at once, then one a little after the other: the same people each time.
    const both = await Promise.all([moderation.chattersToCount(), moderation.chattersToCount()]);
    expect(both.map(ids)).toEqual([["2002"], ["2002"]]);
    await time.advance(COUNT_TOGETHER_MS - 1);
    expect(ids(await moderation.chattersToCount())).toEqual(["2002"]);
    expect(asked).toHaveLength(1);
    // The next count reads it again, and a person who opens the list always gets it as it is.
    await time.advance(1);
    expect(ids(await moderation.chattersToCount())).toEqual(["2003"]);
    expect(ids(await moderation.chatters())).toEqual(["2004"]);
    expect(ids(await moderation.chattersToCount())).toEqual(["2003"]);
    // Never another channel's.
    await signIn({ id: "1002", login: "other", displayName: "Other" }, ["moderation", "chatters"], undefined, true);
    await time.settle();
    expect(ids(await moderation.chattersToCount())).toEqual(["2005"]);
    expect(asked).toEqual(["1001", "1001", "1001", "1002"]);
  });

  it("puts together account age, follow, subscription, role and ban, leaving unknown what Twitch would not say", async () => {
    const { twitch, moderation } = await setup(["moderation", "vips", "alerts"]);
    twitch.route("GET /helix/channels/followers", () => answer(200, { data: [{ followed_at: "2026-12-18T20:39:00Z" }], total: 1 }));
    twitch.route("GET /helix/subscriptions", () => answer(200, { data: [{ tier: "2000", is_gift: true }] }));
    twitch.route("GET /helix/moderation/moderators", () => answer(200, { data: [] }));
    twitch.route("GET /helix/channels/vips", () => answer(200, { data: [{ user_id: "2002" }] }));
    twitch.route("GET /helix/moderation/banned", () => answer(200, { data: [{ user_id: "2002", expires_at: "2026-12-18T21:00:00Z", reason: "spoilers" }] }));
    const result = await moderation.user({ login: "mossy_owl" });
    expect(result).toEqual({
      ok: true,
      user: {
        id: "2002",
        login: "mossy_owl",
        displayName: "mossy_owl",
        description: "Knitting, tea and block games.",
        createdAt: Date.parse("2023-03-14T10:00:00Z"),
        broadcasterType: "",
        follow: { state: "following", since: Date.parse("2026-12-18T20:39:00Z") },
        subscription: { state: "subscribed", tier: "2000", gift: true },
        role: "vip",
        ban: { state: "timed-out", until: Date.parse("2026-12-18T21:00:00Z"), reason: "spoilers" },
      },
    });

    // Without the alerts permission, follow and subscription are unknown; the rest still comes.
    const partial = await setup(["moderation", "vips"]);
    partial.twitch.route("GET /helix/moderation/moderators", () => answer(200, { data: [] }));
    partial.twitch.route("GET /helix/channels/vips", () => answer(200, { data: [] }));
    partial.twitch.route("GET /helix/moderation/banned", () => answer(200, { data: [] }));
    expect(await partial.moderation.user({ id: "2002" })).toMatchObject({
      ok: true,
      user: { follow: { state: "unknown" }, subscription: { state: "unknown" }, role: "viewer", ban: { state: "not-banned" } },
    });

    // Without VIPs and moderators (S-03's own row), the role is unknown and the ban still comes.
    const noVips = await setup(["moderation"]);
    noVips.twitch.route("GET /helix/moderation/banned", () => answer(200, { data: [] }));
    expect(await noVips.moderation.user({ id: "2002" })).toMatchObject({ ok: true, user: { role: null, ban: { state: "not-banned" } } });
  });
});

describe("moderation on test lines and timeouts undone (gap fixes 2026-12-22)", () => {
  it("acts out every action on a test or rehearsal line in ShowSteward and sends nothing to Twitch", () => {
    const removed: unknown[] = [];
    const lines = {
      pretendEntry: (messageId: string) => (messageId === "test-line-1" ? { user: { displayName: "test_viewer", login: "test_viewer" } } : null),
      removePretend: (target: { messageId: string } | { userId: string }) => (removed.push(target), 1),
    };
    const pretendViewer = { id: "test-viewer-1", name: "test_viewer" };
    expect(pretendModeration({ action: "delete", messageId: "test-line-1" }, lines)).toEqual({ ok: true, done: "Message deleted (test)", pretend: true });
    expect(pretendModeration({ action: "timeout", user: pretendViewer, seconds: 600 }, lines)).toEqual({
      ok: true,
      done: "Timed out test_viewer for 10 minutes (test)",
      pretend: true,
    });
    expect(pretendModeration({ action: "shoutout", user: { id: "rehearsal-3", name: "Pretend Pat" } }, lines)).toMatchObject({ pretend: true });
    expect(removed).toEqual([{ messageId: "test-line-1" }, { userId: "test-viewer-1" }]);
    // Real messages and real viewers go to Twitch.
    expect(pretendModeration({ action: "delete", messageId: "m-real" }, lines)).toBeNull();
    expect(pretendModeration({ action: "timeout", user: { id: "2002", name: "mossy_owl" }, seconds: 60 }, lines)).toBeNull();
    expect(pretendModeration({ action: "timeout", user: { login: "test_viewer" }, seconds: 60 }, lines)).toBeNull();
    // The windows may name a test run's and a rehearsal's viewers, and nothing else that is not a Twitch id.
    expect(["2002", "test-viewer-1", "rehearsal-12"].map((id) => chatUserTargetSchema.safeParse({ id }).success)).toEqual([true, true, true]);
    expect(["test-viewer", "admin-1", "../users"].map((id) => chatUserTargetSchema.safeParse({ id }).success)).toEqual([false, false, false]);
  });

  it("ends a timeout only while it is one, and never lifts a ban that came after it", async () => {
    const { twitch, moderation, sent, record } = await setup();
    let row: unknown[] = [{ user_id: "2002", expires_at: "2026-12-18T21:00:00Z" }];
    twitch.route("GET /helix/moderation/banned", () => answer(200, { data: row }));
    twitch.route("DELETE /helix/moderation/bans", (req, url) => (record("unban", req, url), answer(204)));
    const target = { action: "untimeout" as const, user: { id: "2002", name: "mossy_owl" } };

    expect(await moderation.moderate(target)).toEqual({ ok: true, done: "Ended mossy_owl's timeout" });
    row = [{ user_id: "2002", expires_at: "" }];
    expect(await moderation.moderate(target)).toEqual({
      ok: false,
      reason: "mossy_owl has been banned since, so the ban stays. Use Unban on their card to lift it.",
      feature: null,
    });
    row = [];
    expect(await moderation.moderate(target)).toEqual({ ok: false, reason: "mossy_owl is not timed out any more.", feature: null });
    expect(sent.filter((s) => s.key === "unban")).toHaveLength(1);
  });
});
