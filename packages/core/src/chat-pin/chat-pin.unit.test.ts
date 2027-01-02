/**
 * Pinning a chat message (D-30) with the real Helix client and sign-in against the fake Twitch.
 * Nothing reaches the network.
 */
import type { ChatPanelEntry } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpResponse } from "../ports/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createChatPins } from "./index.js";

const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey" };
const answer = (status: number, body?: unknown): HttpResponse => ({
  status,
  headers: { "ratelimit-remaining": "799" },
  body: body === undefined ? "" : JSON.stringify(body),
});
const line = (id: string): ChatPanelEntry => ({
  key: `m:${id}`,
  messageIds: [id],
  user: { id: "2002", login: "mossy_owl", displayName: "mossy_owl", roles: [] },
  text: `message ${id}`,
  at: 1_000,
  fromShowSteward: false,
  typedInApp: false,
  status: "delivered",
  failure: null,
  deleted: false,
  test: false,
  display: null,
});

async function setup() {
  const h = await createTwitchHarness();
  await h.signIn(streamer, ["moderation"]);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const calls: string[] = [];
  h.twitch.route("PUT /helix/chat/pins", (_req, url) => (calls.push(`PUT ${url.searchParams.toString()}`), answer(204)));
  h.twitch.route("DELETE /helix/chat/pins", (_req, url) => (calls.push(`DELETE ${url.searchParams.get("message_id")}`), answer(204)));
  const pins = createChatPins({
    helix,
    auth: h.auth,
    chatPanel: { find: line },
    chat: {} as never,
    bus: createEventBus({ clock: h.time.clock, logger: silentLogger }),
    clock: h.time.clock,
    logger: silentLogger,
  });
  pins.start();
  return { pins, calls };
}

describe("pinning a chat message", () => {
  it("pins once when pressed twice at once, and takes its own last pin down first", async () => {
    const { pins, calls } = await setup();
    await pins.pin("m1");
    expect((await Promise.all([pins.pin("m2"), pins.pin("m2")])).map((r) => r.ok)).toEqual([true, true]);
    expect(calls.slice(1)).toEqual(["DELETE m1", "PUT broadcaster_id=1001&moderator_id=1001&message_id=m2"]);
    expect(pins.state().pinned?.entry.key).toBe("m:m2");
  });
});
