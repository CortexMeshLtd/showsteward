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

async function setup(allowed: TwitchFeature[] = ["automod"]) {
  const h = await createTwitchHarness();
  await h.signIn(streamer, allowed);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const log = createChatLog({ limit: 3 });
  let notify: (n: TwitchNotification) => void = () => undefined;
  const eventSub = {
    declare: () => () => undefined,
    onNotification: (listener: (n: TwitchNotification) => void) => ((notify = listener), () => undefined),
  };
  const automod = createAutomod({ helix, auth: h.auth, eventSub, chat: { held: log }, clock: h.time.clock, logger: silentLogger });
  automod.start();
  const sent: { body: unknown }[] = [];
  return { ...h, automod, log, sent, notify: (n: TwitchNotification) => notify(n) };
}

describe("AutoMod's held messages", () => {
  it("leaves another channel's held message alone, and makes a line of an answer to one it missed", async () => {
    const { automod, log, notify } = await setup();
    notify(hold({ broadcaster_user_id: "9999", message_id: "elsewhere" }));
    expect(log.heldEntry("elsewhere")).toBeNull();
    notify({
      ...hold({ message_id: "held-2" }),
      type: "automod.message.update",
      event: { ...hold({ message_id: "held-2" }).event, status: "Denied", moderator_user_id: "1001", moderator_user_name: "comedymonkey" },
    });
    expect(log.heldEntry("held-2")?.held).toMatchObject({ state: "denied", byYou: true });
    automod.stop();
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

  it("names the permission that is missing, so that the chat panel can ask for it", async () => {
    const { automod, notify } = await setup(["chat-read"]);
    notify(hold());
    expect(await automod.answer({ messageId: "held-1", action: "allow" })).toMatchObject({ ok: false, feature: "automod" });
  });

  it("says that Twitch had already let a message go, whichever way Twitch refuses the answer", async () => {
    const { automod, log, twitch, notify } = await setup();
    twitch.route("POST /helix/moderation/automod/message", () => answer(400, { message: "no" }));
    notify(hold());
    expect(await automod.answer({ messageId: "held-1", action: "allow" })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("had already let") as unknown,
    });
    expect(log.heldEntry("held-1")?.held).toMatchObject({ state: "expired", tried: "allow" });
  });

  it("says whose blocked term held a message, when chat is shared", () => {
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
  });
});
