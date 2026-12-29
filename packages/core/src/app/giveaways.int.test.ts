/**
 * Giveaways and the Coins raffle (decision 68) over the whole Core, with the fake Twitch and its EventSub: the joins
 * app/core.ts makes. A saved giveaway runs, chat's !join enters (never the streamer), a raffle can't start while it is
 * open, the draw lands and the winner is accepted, History and S-46's "Won a giveaway" show them, and then a raffle
 * pays its pot while a giveaway can't run.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, GAMES_STARTING_SETTINGS, newGiveaway } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { systemClock, systemSchedule } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeEventSub, createFakeStreamStats, createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

const cleanup: (() => unknown)[] = [];
/** The whole Core goes by this, and the stand-ins too: the system's own clock and timers are pretend ones here. */
let time: PretendTime;
beforeEach(() => {
  time = pretendTime();
});
afterEach(async () => {
  time.restore();
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

const CHANNEL = { broadcaster_user_id: "1001", broadcaster_user_login: "comedymonkey", broadcaster_user_name: "ComedyMonkey" };

it("a giveaway from !join to an accepted winner, kept apart from the Coins raffle, which then pays its pot", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-giveaways-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const twitch = createFakeTwitch(systemClock);
  const posted: string[] = [];
  twitch.route("POST /helix/chat/messages", (req) => {
    posted.push((JSON.parse(req.body ?? "{}") as { message?: string }).message ?? "");
    const data = [{ message_id: `msg-${posted.length}`, is_sent: true, drop_reason: null }];
    return { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ data }) };
  });
  twitch.route("GET /helix/chat/chatters", () => ({
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      data: [
        { user_id: "42", user_login: "mossy_owl", user_name: "mossy_owl" },
        { user_id: "43", user_login: "kettle_kat", user_name: "Kettle_Kat" },
      ],
      total: 2,
      pagination: {},
    }),
  }));
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  const stats = createFakeStreamStats(twitch, systemClock);
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: twitch.clientId,
    http: twitch,
    connectWebSocket: events.connect,
    overlayPort: 0,
  });
  expect(await time.during(core.start())).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(async () => {
    client.close();
    await time.during(core.stop());
  });

  const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["chat-read", "chat-send", "stream-info"] });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await time.sees(() => expect(events.subscriptions().map((s) => s.type)).toEqual(expect.arrayContaining(["stream.online", "channel.chat.message"])));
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
  const startedAt = new Date(Date.now() - 60_000).toISOString();
  stats.state.stream = { viewers: 12, startedAt };
  events.notify("stream.online", { ...CHANNEL, type: "live", started_at: startedAt });
  await time.sees(async () => expect((await client.request("points.get", {})).live).toBe(true));
  const raffleOn = { ...GAMES_STARTING_SETTINGS, raffle: { ...GAMES_STARTING_SETTINGS.raffle, on: true, seconds: 5, winners: { oneIn: 1, min: 1, max: 10 } } };
  expect((await client.request("games.save", { settings: raffleOn })).ok).toBe(true);

  // A saved giveaway with no timer, run by you: the opening line names the promotion as Twitch's Terms ask.
  const setup = { ...newGiveaway("gv-key0001", "Game key", "A game key"), timer: { closeMinutes: null, remindMinutes: null } };
  expect((await client.request("giveaways.save", { giveaway: setup, base: null })).ok).toBe(true);
  expect(await client.request("giveaways.run", { id: "gv-key0001" })).toMatchObject({ ok: true });
  await time.sees(() => expect(posted.some((p) => p.includes("A game key") && p.includes("This is a promotion by ComedyMonkey."))).toBe(true));

  // !join enters once each; the streamer never does.
  say("42", "mossy_owl", "!join");
  say("43", "kettle_kat", "!join");
  say("42", "mossy_owl", "!join");
  say("1001", "comedymonkey", "!join", ["broadcaster"]);
  await time.sees(async () => expect((await client.request("giveaways.get", {})).now?.count).toBe(2));

  // The raffle shares !join, so it can't start while the giveaway is open.
  expect(await client.request("games.raffle", { pot: 100, seconds: null })).toMatchObject({
    ok: false,
    reason: "A giveaway is open. Start the raffle once it's done.",
  });
  expect((await client.request("games.get", {})).giveawayOpen).toBe(true);

  // Draw: the card shuffles for a few seconds, then the winner is said in chat; Accept ends it.
  expect(await client.request("giveaways.draw", { look: null })).toMatchObject({ ok: true });
  await time.sees(async () => expect((await client.request("giveaways.get", {})).now?.phase).toBe("winner"));
  const winner = (await client.request("giveaways.get", {})).now!.winners[0]!.user;
  expect(["mossy_owl", "kettle_kat"]).toContain(winner.name);
  await time.sees(() => expect(posted).toContain(`${winner.name} wins A game key!`));
  expect(await client.request("giveaways.accept", { place: null })).toMatchObject({ ok: true });
  await time.sees(async () => expect((await client.request("giveaways.get", {})).now?.phase).toBe("done"));

  // History and S-46's "Won a giveaway".
  const history = await client.request("giveaways.history", {});
  expect(history[0]).toMatchObject({ prize: "A game key", entered: 2, outcome: "done", winners: [{ id: winner.id }] });
  const won = await client.request("regulars.list", { find: "", show: "won", role: null, order: "last" });
  expect(won.people.map((p) => p.id)).toEqual([winner.id]);
  await time.sees(async () => expect((await client.request("regulars.get", {})).won).toBe(1));

  // Now the raffle can start; while it runs a giveaway can't.
  await time.sees(async () => expect((await client.request("games.get", {})).giveawayOpen).toBe(false));
  expect(await client.request("games.raffle", { pot: 100, seconds: null })).toMatchObject({ ok: true });
  await time.sees(() => expect(posted).toContain("A raffle for 100 Coins! Type !join in the next 5 seconds to join. Free to enter."));
  expect(await client.request("giveaways.run", { id: "gv-key0001" })).toMatchObject({
    ok: false,
    reason: "A Coins raffle is running. Run the giveaway once it has ended.",
  });
  say("42", "mossy_owl", "!join");
  await time.sees(async () => expect((await client.request("games.get", {})).raffle?.joined).toBe(1));
  await time.sees(() => expect(posted).toContain("mossy_owl won 100 Coins each!"));
  const rows = (await client.request("points.list", { currency: "coins", find: "mossy_owl", order: "most" })).rows;
  // 100 from the raffle, with what chatting earned.
  expect(rows.find((r) => r.login === "mossy_owl")!.balance).toBeGreaterThanOrEqual(100);
});
