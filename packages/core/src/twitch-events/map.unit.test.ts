/**
 * The mapper on its own: chat badges to roles, what a chat message keeps for the chat widget,
 * which chat notices become events, chat removals, channel events (cheers, raids, rewards, Hype
 * Trains, ads, bans), and names. Every event that comes out must pass the catalogue.
 */
import { eventCatalogue, triggerSchema, type StreamEvent, type Trigger } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { oneTriggerMatches } from "../engine/index.js";
import { CHANNEL, person, raw, type Raw } from "./fixtures.js";
import { mapTwitchEvent, readOtherChannelLine, type MappedEvent, type MapResult } from "./map.js";

const ann = person("Ann");
const reward = { id: "reward-1", title: "Hydrate!", cost: 500 };
const annRef = { id: ann.id, login: "ann", displayName: "Ann" };

/** The events a raw notification maps to, each checked against the catalogue. */
function eventsOf(r: Raw): MappedEvent[] {
  const result = mapTwitchEvent(r.type, r.version, r.event, { channelUserId: "100" });
  if (result.status !== "mapped") throw new Error(`expected events, got ${result.status}`);
  const events = result.outputs.flatMap((o) => (o.kind === "event" ? [o.event] : []));
  for (const event of events) expect(eventCatalogue.check(event.type, event.payload)).toMatchObject({ ok: true });
  return events;
}

const chatPayload = (r: Raw) => {
  const [event] = eventsOf(r);
  if (event?.type !== "chat.message") throw new Error("expected a chat message");
  return event.payload;
};

const badge = (set_id: string, id = "1") => ({ set_id, id, info: "" });

describe("chat badges become roles", () => {
  it.each([
    { name: "no badges", badges: [], roles: [], subTier: undefined },
    { name: "broadcaster", badges: [badge("broadcaster")], roles: ["broadcaster"], subTier: undefined },
    { name: "moderator", badges: [badge("moderator")], roles: ["moderator"], subTier: undefined },
    { name: "lead moderator", badges: [badge("lead_moderator")], roles: ["moderator"], subTier: undefined },
    { name: "VIP", badges: [badge("vip")], roles: ["vip"], subTier: undefined },
    { name: "tier 1 subscriber, 12 months", badges: [badge("subscriber", "12")], roles: ["subscriber"], subTier: 1 },
    { name: "tier 2 subscriber", badges: [badge("subscriber", "2003")], roles: ["subscriber"], subTier: 2 },
    { name: "tier 3 subscriber", badges: [badge("subscriber", "3024")], roles: ["subscriber"], subTier: 3 },
    { name: "founder: a subscriber, tier unknown", badges: [badge("founder", "0")], roles: ["subscriber"], subTier: undefined },
    {
      name: "several, in a fixed order; other badges ignored",
      badges: [badge("subscriber", "2006"), badge("premium"), badge("vip"), badge("moderator"), badge("broadcaster")],
      roles: ["broadcaster", "moderator", "vip", "subscriber"],
      subTier: 2,
    },
  ])("$name", ({ badges, roles, subTier }) => {
    const { user } = chatPayload(raw.chat(ann, "hi", { badges }));
    expect(user.roles).toEqual(roles);
    expect(user.subTier).toBe(subTier);
  });
});

describe("chat messages", () => {
  it("keeps the text, the drawing details and leaves fromShowSteward false", () => {
    const text = "hi Kappa @Bob Cheer100";
    const payload = chatPayload(
      raw.chat(ann, text, {
        color: "#FF4500",
        message: {
          text,
          fragments: [
            { type: "text", text: "hi ", cheermote: null, emote: null, mention: null },
            { type: "emote", text: "Kappa", cheermote: null, emote: { id: "25", emote_set_id: "0", owner_id: "0", format: ["static"] }, mention: null },
            { type: "text", text: " ", cheermote: null, emote: null, mention: null },
            { type: "mention", text: "@Bob", cheermote: null, emote: null, mention: { user_id: "id-bob", user_name: "Bob", user_login: "bob" } },
            { type: "text", text: " ", cheermote: null, emote: null, mention: null },
            { type: "cheermote", text: "Cheer100", cheermote: { prefix: "Cheer", bits: 100, tier: 100 }, emote: null, mention: null },
          ],
        },
        reply: {
          parent_message_id: "parent-1",
          parent_message_body: `  a   long ${"x".repeat(100)}`,
          parent_user_id: "id-bob",
          parent_user_name: "Bob",
          parent_user_login: "bob",
          thread_message_id: "parent-1",
          thread_user_id: "id-bob",
          thread_user_name: "Bob",
          thread_user_login: "bob",
        },
      }),
    );
    expect(payload).toMatchObject({ messageId: "msg-ann", user: { id: ann.id, login: "ann", displayName: "Ann", roles: [] }, text, fromShowSteward: false });
    expect(payload.display?.color).toBe("#FF4500");
    expect(payload.display?.isAction).toBe(false);
    expect(payload.display?.fragments).toEqual([
      { type: "text", text: "hi " },
      { type: "emote", text: "Kappa", id: "25", animated: false },
      { type: "text", text: " " },
      { type: "mention", text: "@Bob" },
      { type: "text", text: " " },
      { type: "cheermote", text: "Cheer100", prefix: "cheer", bits: 100, tier: 100 },
    ]);
    expect(payload.display?.reply).toMatchObject({ parentMessageId: "parent-1", userDisplayName: "Bob" });
    expect(payload.display?.reply?.text).toHaveLength(80);
    expect(payload.display?.reply?.text.startsWith("a long x")).toBe(true);
  });

  it("unwraps /me messages and drops a colour Twitch left empty", () => {
    const payload = chatPayload(raw.chat(ann, "\u0001ACTION waves\u0001", { color: "" }));
    expect(payload.text).toBe("waves");
    expect(payload.display).toMatchObject({ color: "", isAction: true, fragments: [{ type: "text", text: "waves" }] });
  });

  it("marks a message highlighted with channel points, and no other kind (gap fixes 2026-12-22)", () => {
    expect(chatPayload(raw.chat(ann, "hi", { message_type: "channel_points_highlighted" })).display).toMatchObject({ pointsHighlight: true });
    expect(chatPayload(raw.chat(ann, "hi", { message_type: "power_ups_gigantified_emote" })).display).not.toHaveProperty("pointsHighlight");
  });

  it("falls back to the login when the display name is empty", () => {
    const payload = chatPayload(raw.chat(ann, "hi", { chatter_user_name: "" }));
    expect(payload.user.displayName).toBe("ann");
  });

  it("ignores messages relayed from another channel in a shared chat", () => {
    const r = raw.chat(ann, "hi", { source_broadcaster_user_id: "999" });
    expect(mapTwitchEvent(r.type, r.version, r.event).status).toBe("ignored");
    // A message in this channel during a shared chat names this channel as its source.
    expect(eventsOf(raw.chat(ann, "hi", { source_broadcaster_user_id: CHANNEL.broadcaster_user_id }))).toHaveLength(1);
  });
});

describe("chat notices", () => {
  const notice = (notice_type: string, more: Record<string, unknown> = {}): Raw => ({
    type: "channel.chat.notification",
    version: "1",
    event: { ...raw.chat(ann, "Stream starts at 8!").event, notice_type, chatter_is_anonymous: false, system_message: "", ...more },
  });
  const status = (r: Raw): MapResult["status"] => mapTwitchEvent(r.type, r.version, r.event).status;

  it("turns an announcement into a chat message", () => {
    expect(chatPayload(notice("announcement", { announcement: { color: "PURPLE" } }))).toMatchObject({ text: "Stream starts at 8!", user: { login: "ann" } });
  });

  it("keeps an announcement's colour, the accent when none was picked (gap fixes 2026-12-22)", () => {
    expect(chatPayload(notice("announcement", { announcement: { color: "BLUE" } })).display).toMatchObject({ announcement: { colour: "blue" } });
    expect(chatPayload(notice("announcement", { announcement: { color: "" } })).display).toMatchObject({ announcement: { colour: "primary" } });
    expect(chatPayload(notice("announcement", { announcement: { color: "TEAL" } })).display).toMatchObject({ announcement: { colour: "primary" } });
  });

  it.each(["sub", "resub", "sub_gift", "community_sub_gift", "raid", "unraid", "shared_chat_announcement", "shared_chat_watch_streak", "unknown"])(
    "ignores %s (alerted from its own event, or no catalogue event)",
    (kind) => expect(status(notice(kind))).toBe("ignored"),
  );

  it("shortens a quoted message without cutting an emoji in half", () => {
    const { event } = raw.chat(ann, "yes");
    const reply = {
      parent_message_id: "p",
      parent_message_body: `x${"😀".repeat(100)}`,
      parent_user_id: "b",
      parent_user_name: "Bob",
      parent_user_login: "bob",
    };
    const text = chatPayload({ type: "channel.chat.message", version: "1", event: { ...event, reply } }).display?.reply?.text ?? "";
    expect(text).toMatch(/^x(😀)+…$/u);
  });

  it("ignores an anonymous announcement", () => {
    expect(status(notice("announcement", { chatter_is_anonymous: true }))).toBe("ignored");
  });

  // Decision record 38: five moments a viewer shares in chat, each its own alert.
  const bob = { gifter_is_anonymous: false, gifter_user_id: "id-bob", gifter_user_login: "bob", gifter_user_name: "Bob" };
  const bobRef = { id: "id-bob", login: "bob", displayName: "Bob" };
  it.each<[string, Raw, MappedEvent]>([
    [
      "a watch streak, with what they wrote",
      notice("watch_streak", { watch_streak: { streak_count: 12, channel_points_awarded: 450 } }),
      { type: "twitch.watch_streak", payload: { user: annRef, streak: 12, pointsAwarded: 450, message: "Stream starts at 8!" } },
    ],
    [
      "a gifted sub made paid, at the tier of their badge",
      notice("gift_paid_upgrade", { gift_paid_upgrade: bob, badges: [badge("subscriber", "2001")] }),
      { type: "twitch.sub.upgraded", payload: { user: annRef, kind: "gift", tier: 2, gifter: bobRef } },
    ],
    [
      "a Prime sub made paid",
      notice("prime_paid_upgrade", { prime_paid_upgrade: { sub_tier: "1000" } }),
      { type: "twitch.sub.upgraded", payload: { user: annRef, kind: "prime", tier: 1, gifter: null } },
    ],
    [
      "a gift paid forward to the community, from an anonymous gift",
      notice("pay_it_forward", { pay_it_forward: { gifter_is_anonymous: true, gifter_user_id: null, recipient_user_id: null } }),
      { type: "twitch.pay_it_forward", payload: { user: annRef, gifter: null, recipient: null } },
    ],
    [
      "a new bits badge",
      notice("bits_badge_tier", { bits_badge_tier: { tier: 10000 } }),
      { type: "twitch.bits_badge", payload: { user: annRef, badge: 10000, message: "Stream starts at 8!" } },
    ],
    ["a mod anniversary", notice("modiversary", { modiversary: { months: 24 } }), { type: "twitch.mod_anniversary", payload: { user: annRef, months: 24 } }],
  ])("maps %s", (_name, r, expected) => expect(eventsOf(r)).toEqual([expected]));

  it("skips a shared moment with no count as malformed", () => {
    expect(status(notice("watch_streak", { watch_streak: {} }))).toBe("malformed");
    expect(status(notice("modiversary", { modiversary: { months: 0 } }))).toBe("malformed");
  });
});

describe("shout-outs in, channel updates and creator goals (decision record 38)", () => {
  it("maps a shout-out from another channel", () => {
    const r: Raw = {
      type: "channel.shoutout.receive",
      version: "1",
      event: { from_broadcaster_user_id: "id-bea", from_broadcaster_user_login: "blockbybea", from_broadcaster_user_name: "BlockByBea", viewer_count: 42 },
    };
    expect(eventsOf(r)).toEqual([
      { type: "twitch.shoutout.received", payload: { user: { id: "id-bea", login: "blockbybea", displayName: "BlockByBea" }, viewers: 42 } },
    ]);
  });

  it("maps a channel update with the new title and category, leaving what changed to the channel memory", () => {
    const r: Raw = {
      type: "channel.update",
      version: "2",
      event: { title: "Nether tonight", category_id: "27471", category_name: "Minecraft", language: "en" },
    };
    expect(eventsOf(r)[0]).toMatchObject({
      type: "twitch.channel.updated",
      payload: { title: "Nether tonight", category: { id: "27471", name: "Minecraft" }, oldTitle: null },
    });
  });

  it("maps goals, reading Helix's follower as follow, and skips a goal type it does not know", () => {
    const goal = (type: string, kind: string, more: Record<string, unknown> = {}): Raw => ({
      type,
      version: "1",
      event: { id: "g1", type: kind, description: "Road to 500", current_amount: 412, target_amount: 500, ...more },
    });
    const payload = { goalId: "g1", goalType: "follow", description: "Road to 500", current: 412, target: 500 };
    expect(eventsOf(goal("channel.goal.begin", "follow"))).toEqual([{ type: "twitch.goal.begin", payload }]);
    expect(eventsOf(goal("channel.goal.progress", "follower"))).toEqual([{ type: "twitch.goal.progress", payload }]);
    expect(eventsOf(goal("channel.goal.end", "new_bit", { is_achieved: true }))).toEqual([
      { type: "twitch.goal.end", payload: { ...payload, goalType: "new_bit", achieved: true } },
    ]);
    expect(mapTwitchEvent("channel.goal.begin", "1", { id: "g2", type: "something_new" }).status).toBe("ignored");
  });
});

describe("chat removals", () => {
  const target = { target_user_id: ann.id, target_user_login: "ann", target_user_name: "Ann" };
  it.each<[string, Raw, MappedEvent]>([
    [
      "one message",
      { type: "channel.chat.message_delete", version: "1", event: { ...CHANNEL, ...target, message_id: "m1" } },
      { type: "chat.message.deleted", payload: { messageId: "m1", user: { id: ann.id, login: "ann", displayName: "Ann" } } },
    ],
    ["the whole chat", { type: "channel.chat.clear", version: "1", event: { ...CHANNEL } }, { type: "chat.cleared", payload: {} }],
    [
      "one viewer's messages",
      { type: "channel.chat.clear_user_messages", version: "1", event: { ...CHANNEL, ...target } },
      { type: "chat.user.cleared", payload: { user: { id: ann.id, login: "ann", displayName: "Ann" } } },
    ],
  ])("%s", (_name, r, expected) => {
    expect(eventsOf(r)).toEqual([expected]);
  });
});

describe("channel events", () => {
  const bob = person("Bob");
  const mod = person("Mod");
  const bobRef = { id: bob.id, login: "bob", displayName: "Bob" };
  const ban = (more: Record<string, unknown>): Raw => ({
    type: "channel.ban",
    version: "1",
    event: {
      ...CHANNEL,
      user_id: ann.id,
      user_login: "ann",
      user_name: "Ann",
      moderator_user_id: mod.id,
      moderator_user_login: "mod",
      moderator_user_name: "Mod",
      reason: "spam",
      banned_at: "2026-12-17T12:00:00Z",
      ...more,
    },
  });
  const train = { trainId: "train-1", trainType: "regular", shared: false };

  it.each<[string, Raw, MappedEvent]>([
    [
      "a cheer: the words without the cheermotes, and the raw text kept",
      raw.cheer(ann, 350, [["Cheer", 100], " well ", ["Cheer", 250], " played"]),
      { type: "twitch.cheer", payload: { user: annRef, bits: 350, message: "well played", rawMessage: "Cheer100 well Cheer250 played" } },
    ],
    [
      "a cheer whose words only look like a cheermote: Twitch's fragments decide, not the words",
      raw.cheer(ann, 100, [["Cheer", 100], " Cheer100 was a typo"]),
      { type: "twitch.cheer", payload: { user: annRef, bits: 100, message: "Cheer100 was a typo", rawMessage: "Cheer100 Cheer100 was a typo" } },
    ],
    [
      "words that would turn the line they are put in round",
      raw.cheer(ann, 100, [["Cheer", 100], " \u202Ewell played"]),
      { type: "twitch.cheer", payload: { user: annRef, bits: 100, message: "well played", rawMessage: "Cheer100 well played" } },
    ],
    ["an outgoing raid", raw.raid(person("Streamer", "100"), 12, bob), { type: "twitch.raid.outgoing", payload: { user: bobRef, viewers: 12 } }],
    [
      "a channel point redemption",
      raw.redemption(ann, reward, "more water"),
      { type: "twitch.reward.redeemed", payload: { user: annRef, redemptionId: "redemption-ann", reward, input: "more water" } },
    ],
    [
      "a redemption refunded",
      raw.redemption(ann, reward, "", "canceled", true),
      { type: "twitch.reward.updated", payload: { user: annRef, redemptionId: "redemption-ann", reward, input: "", status: "canceled" } },
    ],
    [
      "a Hype Train starting",
      raw.hypeTrain("begin", 1),
      {
        type: "twitch.hype_train.begin",
        payload: { ...train, level: 1, total: 1000, progress: 200, goal: 1000, endsAt: Date.parse("2026-12-17T12:05:00Z"), allTimeHigh: 1 },
      },
    ],
    [
      "Hype Train progress",
      raw.hypeTrain("progress", 2),
      {
        type: "twitch.hype_train.progress",
        payload: { ...train, level: 2, total: 2000, progress: 200, goal: 1000, endsAt: Date.parse("2026-12-17T12:05:00Z") },
      },
    ],
    [
      "a shared Golden Kappa train ending",
      // O-19: the top cheerer and gifter (an anonymous one is left out) and the other channels sharing it.
      raw.hypeTrain("end", 3, {
        type: "golden_kappa",
        is_shared_train: true,
        top_contributions: [
          { user_id: "9", user_login: "ananonymousgifter", user_name: "AnAnonymousGifter", type: "subscription", total: 5000 },
          { user_id: "7", user_login: "kim", user_name: "Kim", type: "bits", total: 900 },
          { user_id: "8", user_login: "lee", user_name: "Lee", type: "subscription", total: 1500 },
        ],
        shared_train_participants: [{ ...CHANNEL }, { broadcaster_user_id: "555", broadcaster_user_login: "pixelpaws", broadcaster_user_name: "PixelPaws" }],
      }),
      {
        type: "twitch.hype_train.end",
        payload: { ...train, level: 3, total: 3000, trainType: "golden_kappa", shared: true, topBits: "Kim", topSubs: "Lee", sharedWith: ["PixelPaws"] },
      },
    ],
    [
      "an ad break Twitch scheduled",
      {
        type: "channel.ad_break.begin",
        version: "1",
        event: { ...CHANNEL, duration_seconds: 90, started_at: "2026-12-17T12:00:00Z", is_automatic: true, requester_user_id: "100" },
      },
      { type: "twitch.ad_break.started", payload: { durationSeconds: 90, automatic: true } },
    ],
    [
      "a timeout, with its length",
      ban({ ends_at: "2026-12-17T12:10:00Z", is_permanent: false }),
      {
        type: "twitch.ban",
        payload: { user: annRef, moderator: { id: mod.id, login: "mod", displayName: "Mod" }, reason: "spam", permanent: false, durationSeconds: 600 },
      },
    ],
    [
      "a ban",
      ban({ ends_at: null, is_permanent: true, reason: "" }),
      {
        type: "twitch.ban",
        payload: { user: annRef, moderator: { id: mod.id, login: "mod", displayName: "Mod" }, reason: "", permanent: true, durationSeconds: null },
      },
    ],
  ])("%s", (_name, r, expected) => {
    expect(eventsOf(r)).toEqual([expected]);
  });

  it.each<[string, Raw]>([
    ["bits spent on a Power-up with no detail", { ...raw.cheer(ann, 50), event: { ...raw.cheer(ann, 50).event, type: "power_up" } }],
    ["a Power-up Twitch adds later", raw.powerUp(ann, 50, "confetti_cannon")],
    ["a custom Power-up (later)", { ...raw.cheer(ann, 50), event: { ...raw.cheer(ann, 50).event, type: "custom_power_up" } }],
    ["one of Twitch's own rewards that ShowSteward does not know yet", raw.builtinReward(ann, "pin_my_message", 500, "hello")],
    ["a redemption update that neither completes nor refunds it", raw.redemption(ann, reward, "", "unfulfilled", true)],
    ["a raid between two other channels", raw.raid(bob, 5, mod)],
  ])("ignores %s", (_name, r) => {
    expect(mapTwitchEvent(r.type, r.version, r.event, { channelUserId: "100" }).status).toBe("ignored");
  });
});

describe("Twitch's own rewards and Power-ups (gap fixes 2026-12-22)", () => {
  it("maps a highlighted message with Twitch's name for the reward, its cost and the message as {input}", () => {
    expect(eventsOf(raw.builtinReward(ann, "send_highlighted_message", 150, "the castle is load-bearing"))).toEqual([
      {
        type: "twitch.reward.builtin",
        payload: {
          user: annRef,
          redemptionId: "auto-ann",
          reward: { type: "send_highlighted_message", title: "Highlight my message", cost: 150 },
          input: "the castle is load-bearing",
          emote: null,
        },
      },
    ]);
  });

  it("maps an emote unlock, which has no message, with the emote", () => {
    const [event] = eventsOf(raw.builtinReward(ann, "chosen_modified_sub_emote_unlock", 900, null, { id: "e1", name: "streamerHype" }));
    expect(event?.payload).toMatchObject({
      reward: { type: "chosen_modified_sub_emote_unlock", title: "Modify a single emote", cost: 900 },
      input: "",
      emote: { id: "e1", name: "streamerHype" },
    });
  });

  it("maps a Power-up to twitch.power_up, not a cheer, with its kind, bits and emote", () => {
    expect(eventsOf(raw.powerUp(ann, 100, "gigantify_an_emote", { id: "25", name: "Kappa" }))).toEqual([
      { type: "twitch.power_up", payload: { user: annRef, bits: 100, kind: "gigantify_an_emote", message: "", emote: { id: "25", name: "Kappa" } } },
    ]);
    expect(eventsOf(raw.powerUp(ann, 30, "message_effect", null, "big words"))[0]?.payload).toMatchObject({ kind: "message_effect", message: "big words" });
  });
  it("lets a rule pick one reward or Power-up, or any, and keeps the choice only on its own trigger", () => {
    const at = (type: string, payload: Record<string, unknown>): StreamEvent => ({
      id: "e1",
      type,
      timestamp: Date.UTC(2026, 11, 22, 12),
      source: "twitch",
      payload,
    });
    const highlight = at("twitch.reward.builtin", { reward: { type: "send_highlighted_message" } });
    const gigantify = at("twitch.power_up", { kind: "gigantify_an_emote" });
    const trigger = (t: unknown): Trigger => triggerSchema.parse(t);
    expect(oneTriggerMatches(trigger({ event: "twitch.reward.builtin" }), "r", highlight)).toBe(true);
    expect(oneTriggerMatches(trigger({ event: "twitch.reward.builtin", builtin: "send_highlighted_message" }), "r", highlight)).toBe(true);
    expect(oneTriggerMatches(trigger({ event: "twitch.reward.builtin", builtin: "random_sub_emote_unlock" }), "r", highlight)).toBe(false);
    expect(oneTriggerMatches(trigger({ event: "twitch.power_up", powerUp: "gigantify_an_emote" }), "r", gigantify)).toBe(true);
    expect(oneTriggerMatches(trigger({ event: "twitch.power_up", powerUp: "celebration" }), "r", gigantify)).toBe(false);
    expect(trigger({ event: "twitch.cheer", powerUp: "celebration", builtin: "send_highlighted_message" })).toEqual({ event: "twitch.cheer" });
  });
});

describe("unreadable input", () => {
  it.each<[string, string, string, unknown, MapResult["status"]]>([
    ["an unknown type", "channel.vip.add", "1", {}, "unsupported"],
    ["a Hype Train at the deprecated version", "channel.hype_train.begin", "1", {}, "unsupported"],
    ["a Hype Train without its id", "channel.hype_train.begin", "2", { ...raw.hypeTrain("begin", 1).event, id: null }, "malformed"],
    [
      "a redemption without the reward",
      "channel.channel_points_custom_reward_redemption.add",
      "1",
      { ...raw.redemption(ann, reward).event, reward: null },
      "malformed",
    ],
    ["a known type at another version", "channel.chat.message", "2", raw.chat(ann, "hi").event, "unsupported"],
    ["an event that is not an object", "channel.follow", "2", "follow", "malformed"],
    ["a follow without a user id", "channel.follow", "2", { ...raw.follow(ann).event, user_id: null }, "malformed"],
    ["a raid without the raider", "channel.raid", "1", { to_broadcaster_user_id: "100", viewers: 3 }, "malformed"],
  ])("%s", (_name, type, version, event, expected) => {
    expect(mapTwitchEvent(type, version, event).status).toBe(expected);
  });
});

describe("chat badges for the chat panel's pictures (gap fixes 2026-12-22)", () => {
  it("keeps Twitch's badges in order with the channel they belong to; a line from shared chat uses the other channel's", () => {
    const home = chatPayload(raw.chat(ann, "hi", { badges: [badge("subscriber", "12"), badge("bits", "100"), badge("odd set", "1")] }));
    expect(home.display).toMatchObject({
      badges: [
        { setId: "subscriber", id: "12" },
        { setId: "bits", id: "100" },
      ],
      channelId: "100",
    });
    expect(chatPayload(raw.chat(ann, "hi", { badges: [] })).display?.badges).toBeUndefined();

    const shared = {
      ...raw.chat(ann, "hi").event,
      source_broadcaster_user_id: "2101",
      source_broadcaster_user_login: "kat",
      source_broadcaster_user_name: "Kat",
    };
    expect(readOtherChannelLine({ ...shared, badges: [badge("vip")], source_badges: [badge("moderator")] })?.payload.display).toMatchObject({
      badges: [{ setId: "moderator", id: "1" }],
      channelId: "2101",
    });
    expect(readOtherChannelLine({ ...shared, badges: [badge("vip")] })?.payload.display).toMatchObject({
      badges: [{ setId: "vip", id: "1" }],
      channelId: "100",
    });
  });
});
