/**
 * AutoMod's held messages (D-29) with the real Helix client, sign-in and chat log, against the fake
 * Twitch. The event connection is a stub that hands over notifications. Nothing reaches the network.
 */
import type { TwitchFeature } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createChatLog } from "../chat/index.js";
import type { TwitchNotification } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpResponse } from "../ports/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createAutomod, heldReasonOf } from "./index.js";

const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey" };
const answer = (status: number, body?: unknown): HttpResponse => ({
  status,
  headers: { "ratelimit-remaining": "799" },
  body: body === undefined ? "" : JSON.stringify(body),
});

const hold = (over: Record<string, unknown> = {}): TwitchNotification => ({
  messageId: "n-1",
  subscriptionId: "s-1",
  type: "automod.message.hold",
  version: "2",
  timestamp: Date.UTC(2026, 11, 18, 20, 47),
  event: {
    broadcaster_user_id: "1001",
    user_id: "3003",
    user_login: "grumpy_gecko",
    user_name: "grumpy_gecko",
    message_id: "held-1",
    message: { text: "you're honestly the worst builder on twitch lol", fragments: [] },
    held_at: "2026-12-18T20:47:00Z",
    reason: "automod",
    automod: { category: "bullying", level: 3, boundaries: [] },
    blocked_term: null,
    ...over,
  },
});

async function setup(features: TwitchFeature[] = ["automod"]) {
  const h = await createTwitchHarness();
  await h.signIn(streamer, features);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const log = createChatLog({ limit: 3 });
  let notify: (n: TwitchNotification) => void = () => undefined;
  const declared: { type: string; version: string; feature: string | null }[] = [];
  const eventSub = {
    declare: (d: { type: string; version: string; feature: TwitchFeature | null }) => (declared.push(d), () => undefined),
    onNotification: (listener: (n: TwitchNotification) => void) => ((notify = listener), () => undefined),
  };
  const automod = createAutomod({ helix, auth: h.auth, eventSub, chat: { held: log }, clock: h.time.clock, logger: silentLogger });
  automod.start();
  const sent: { body: unknown }[] = [];
  return { ...h, automod, log, declared, sent, notify: (n: TwitchNotification) => notify(n) };
}

describe("AutoMod's held messages", () => {
  it("follows both events with the automod permission, puts a held message in the chat log, and follows a mod's answer", async () => {
    const { automod, log, declared, notify } = await setup();
    expect(declared.map((d) => [d.type, d.version, d.feature])).toEqual([
      ["automod.message.hold", "2", "automod"],
      ["automod.message.update", "2", "automod"],
    ]);

    notify(hold());
    // Another channel's event is not ours.
    notify(hold({ broadcaster_user_id: "9999", message_id: "elsewhere" }));
    const line = log.heldEntry("held-1")!;
    expect(line).toMatchObject({
      key: "m:held-1",
      user: { id: "3003", login: "grumpy_gecko" },
      text: "you're honestly the worst builder on twitch lol",
      held: { state: "held", reason: { kind: "automod", category: "Bullying" }, by: null },
    });
    expect(log.heldEntry("elsewhere")).toBeNull();

    // A moderator allows it on Twitch: the line follows, saying who.
    notify({
      ...hold(),
      type: "automod.message.update",
      event: { ...hold().event, status: "Approved", moderator_user_id: "4004", moderator_user_name: "PixelWarden" },
    });
    expect(log.heldEntry("held-1")?.held).toMatchObject({ state: "allowed", by: "PixelWarden", byYou: false });
    // Twitch posts it to chat with the same id: still one line, not a second.
    log.receive(
      {
        id: "e-1",
        timestamp: 1,
        type: "chat.message",
        source: "twitch",
        payload: {
          messageId: "held-1",
          user: { id: "3003", login: "grumpy_gecko", displayName: "grumpy_gecko", roles: [] },
          text: "you're honestly the worst builder on twitch lol",
          fromShowSteward: false,
        },
      },
      false,
    );
    expect(log.state().entries).toHaveLength(1);

    // An update for a hold ShowSteward missed still makes its line.
    notify({
      ...hold({ message_id: "held-2" }),
      type: "automod.message.update",
      event: { ...hold({ message_id: "held-2" }).event, status: "Denied", moderator_user_id: "1001", moderator_user_name: "comedymonkey" },
    });
    expect(log.heldEntry("held-2")?.held).toMatchObject({ state: "denied", byYou: true });
    automod.stop();
  });

  it("allows and denies through Helix as the streamer, says when Twitch had already let it go, and keeps a failure on the line", async () => {
    const { automod, log, twitch, notify, sent } = await setup();
    let status = 204;
    twitch.route(
      "POST /helix/moderation/automod/message",
      (req) => (sent.push({ body: JSON.parse(req.body!) }), answer(status, status === 204 ? undefined : { message: "no" })),
    );
    notify(hold());
    notify(hold({ message_id: "held-2", user_name: "quiet_harbour", user_login: "quiet_harbour" }));
    notify(hold({ message_id: "held-3" }));

    expect(await automod.answer({ messageId: "held-1", action: "allow" })).toEqual({ ok: true, done: "Allowed. It is in chat now." });
    expect(log.heldEntry("held-1")?.held).toMatchObject({ state: "allowed", byYou: true, by: "comedymonkey", answering: null });
    expect(sent.at(-1)).toEqual({ body: { user_id: "1001", msg_id: "held-1", action: "ALLOW" } });
    // Answering it again is refused without asking Twitch.
    expect(await automod.answer({ messageId: "held-1", action: "deny" })).toMatchObject({ ok: false, reason: "That message was already allowed." });

    status = 400;
    expect(await automod.answer({ messageId: "held-2", action: "allow" })).toEqual({
      ok: false,
      reason: "Twitch had already let quiet_harbour's message go, so it couldn't be allowed.",
      feature: null,
    });
    expect(log.heldEntry("held-2")?.held).toMatchObject({ state: "expired", tried: "allow" });

    status = 500;
    const failed = await automod.answer({ messageId: "held-3", action: "deny" });
    expect(failed).toMatchObject({ ok: false, feature: null });
    expect(log.heldEntry("held-3")?.held).toMatchObject({ state: "held", answering: null, failure: expect.stringMatching(/^Couldn't deny it: /) as unknown });
    expect(sent.at(-1)).toEqual({ body: { user_id: "1001", msg_id: "held-3", action: "DENY" } });
  });

  it("sends no answer for a message that is not in the chat panel, such as one held in the channel signed in before", async () => {
    const { automod, log, twitch, notify, sent } = await setup();
    twitch.route("POST /helix/moderation/automod/message", (req) => (sent.push({ body: JSON.parse(req.body!) }), answer(204)));
    notify(hold());
    log.clear(); // what the chat module does when another channel signs in
    expect(await automod.answer({ messageId: "held-1", action: "allow" })).toEqual({
      ok: false,
      reason: "That message is no longer in the chat panel.",
      feature: null,
    });
    expect(sent).toEqual([]);
  });

  it("asks for the permission when it is missing, and says why a blocked term held a message", async () => {
    const { automod, notify, log } = await setup(["chat-read"]);
    notify(hold());
    expect(await automod.answer({ messageId: "held-1", action: "allow" })).toMatchObject({ ok: false, feature: "automod" });
    expect(log.heldEntry("held-1")?.held?.state).toBe("held");

    const term = (owner: string) =>
      heldReasonOf(
        {
          reason: "blocked_term",
          message: { text: "the ending is where the wither wins btw" },
          blocked_term: {
            terms_found: [
              { term_id: "t", boundary: { start_pos: 0, end_pos: 9 }, owner_broadcaster_user_id: owner, owner_broadcaster_user_name: "OtherChannel" },
            ],
          },
        },
        "1001",
      );
    expect(term("1001")).toEqual({ kind: "blocked-term", term: "the ending", own: true, owner: null });
    expect(term("5005")).toEqual({ kind: "blocked-term", term: "the ending", own: false, owner: "OtherChannel" });
    expect(heldReasonOf({ reason: "automod", automod: { category: "swearing" } }, "1001")).toEqual({ kind: "automod", category: "Swearing" });
  });
});
