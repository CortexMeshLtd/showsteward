/**
 * Moderating chat (D-06 to D-10) with the real Helix client and sign-in against the fake Twitch.
 * The event connection is a stub that hands over notifications. Nothing reaches the network.
 */
import { chatUserTargetSchema, type TwitchConnectionState, type TwitchFeature } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpResponse } from "../ports/index.js";
import { scopesFor } from "../twitch-auth/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createModeration } from "./index.js";
import { COUNT_TOGETHER_MS } from "./moderation.js";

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
  h.twitch.route("GET /helix/users", () => answer(200, { data: [owl] }));
  h.twitch.route("GET /helix/chat/settings", () => answer(200, { data: [SETTINGS] }));
  const eventSub = {
    declare: () => () => undefined,
    onNotification: () => () => undefined,
    state: (): TwitchConnectionState => ({ state: "connected" }) as TwitchConnectionState,
    subscribe: () => () => undefined,
  };
  const moderation = createModeration({ helix, auth: h.auth, eventSub, clock: h.time.clock, logger: silentLogger });
  moderation.start();
  await h.time.settle();
  return { ...h, moderation };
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

  it("changes only the chat mode that was asked for, and leaves the others as they are on Twitch", async () => {
    const { twitch, moderation } = await setup();
    const sent: unknown[] = [];
    twitch.route("PATCH /helix/chat/settings", (req) => (sent.push(JSON.parse(req.body ?? "")), answer(200, { data: [SETTINGS] })));
    await moderation.moderate({ action: "modes", modes: { followersMinutes: null } });
    expect(sent).toEqual([{ follower_mode: false }]);
  });

  it("names the permission that is missing, so that Allow on Twitch asks for the right one", async () => {
    const { moderation } = await setup(["alerts"], scopesFor(["chat-read", "chat-send", "alerts"]));
    const user = { id: "2002", name: "mossy_owl" };
    expect(await moderation.moderate({ action: "vip", user, on: true })).toMatchObject({
      reason: "ShowSteward does not have Twitch's permission to add and remove VIPs and moderators yet. Choose Allow on Twitch, then try again.",
      feature: "vips",
    });
    expect(await moderation.moderate({ action: "ban", user })).toMatchObject({ feature: "moderation" });
    expect(await moderation.chatters()).toMatchObject({ ok: false, feature: "chatters" });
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

  it("never acts on the streamer's own account, and says when announcements come too fast", async () => {
    const { moderation, twitch } = await setup();
    expect(await moderation.moderate({ action: "ban", user: { id: "1001" } })).toEqual({
      ok: false,
      reason: "You cannot do that to your own account.",
      feature: null,
    });
    twitch.route("POST /helix/chat/announcements", () => answer(429, { status: 429, message: "Too many announcements." }));
    expect(await moderation.moderate({ action: "announce", message: "Hello" })).toMatchObject({
      reason: "Twitch allows one announcement every 2 seconds. Try again in a moment.",
    });
  });
});

describe("chatters and a viewer's card", () => {
  it("lists chatters across pages with Twitch's total, leaving the streamer out of both", async () => {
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
    expect(await moderation.chatters()).toMatchObject({ ok: true, total: 2, chatters: [{ login: "mossy_owl" }, { login: "teacup_dragon" }] });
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
});

describe("moderation on test lines and timeouts undone (gap fixes 2026-12-22)", () => {
  it("a window may name a test run's and a rehearsal's viewers, and nothing else that is not a Twitch id", () => {
    expect(["2002", "test-viewer-1", "rehearsal-12"].map((id) => chatUserTargetSchema.safeParse({ id }).success)).toEqual([true, true, true]);
    expect(["test-viewer", "admin-1", "../users"].map((id) => chatUserTargetSchema.safeParse({ id }).success)).toEqual([false, false, false]);
  });
});
