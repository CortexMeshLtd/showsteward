/**
 * Shield mode (D-34) with the real Helix client and sign-in against the fake Twitch. The event
 * connection is a stub that hands over notifications. Nothing reaches the network.
 */
import type { TwitchConnectionState, TwitchFeature } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ActionContext } from "../engine/index.js";
import type { TwitchNotification } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpRequest, type HttpResponse } from "../ports/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createShieldMode } from "./index.js";

const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey" };
const answer = (status: number, body?: unknown): HttpResponse => ({
  status,
  headers: { "ratelimit-remaining": "799" },
  body: body === undefined ? "" : JSON.stringify(body),
});
const row = (active: boolean, by = streamer) => ({
  is_active: active,
  moderator_id: by.id,
  moderator_login: by.login,
  moderator_name: by.displayName,
  last_activated_at: "2026-12-18T21:04:00Z",
});
const warden = { id: "4004", login: "pixelwarden", displayName: "PixelWarden" };

const shieldEvent = (type: "begin" | "end", over: Record<string, unknown> = {}): TwitchNotification => ({
  messageId: `n-${type}`,
  subscriptionId: "s-1",
  type: `channel.shield_mode.${type}`,
  version: "1",
  timestamp: Date.UTC(2026, 11, 18, 21, 10),
  event: {
    broadcaster_user_id: "1001",
    moderator_user_id: warden.id,
    moderator_user_login: warden.login,
    moderator_user_name: warden.displayName,
    ...(type === "begin" ? { started_at: "2026-12-18T21:10:00Z" } : { ended_at: "2026-12-18T21:10:00Z" }),
    ...over,
  },
});

async function setup(features: TwitchFeature[] = ["shield-mode"]) {
  const h = await createTwitchHarness();
  await h.signIn(streamer, features);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const puts: { query: Record<string, string>; body: unknown }[] = [];
  h.twitch.route("GET /helix/moderation/shield_mode", () => answer(200, { data: [row(false)] }));
  h.twitch.route("PUT /helix/moderation/shield_mode", (req: HttpRequest, url: URL) => {
    const body = JSON.parse(req.body ?? "{}") as { is_active: boolean };
    puts.push({ query: Object.fromEntries(url.searchParams), body });
    return answer(200, { data: [row(body.is_active)] });
  });
  let notify: (n: TwitchNotification) => void = () => undefined;
  const eventSub = {
    declare: () => () => undefined,
    onNotification: (listener: (n: TwitchNotification) => void) => ((notify = listener), () => undefined),
    state: (): TwitchConnectionState => ({ state: "connected" }) as TwitchConnectionState,
    subscribe: () => () => undefined,
  };
  const notices: string[] = [];
  const shield = createShieldMode({
    helix,
    auth: h.auth,
    eventSub,
    notice: (_key, text) => void notices.push(text),
    clock: h.time.clock,
    logger: silentLogger,
  });
  shield.start();
  await h.time.settle();
  return { ...h, shield, puts, notices, notify: (n: TwitchNotification) => notify(n) };
}

function context(test: boolean): ActionContext & { notes: string[] } {
  const notes: string[] = [];
  return {
    runId: "r1",
    event: { id: "e1", type: "manual.fired", source: "deck", timestamp: 1, payload: {} },
    rule: { id: "rule-1", name: "Raid panic" },
    test,
    signal: new AbortController().signal,
    runSignal: new AbortController().signal,
    variables: {},
    render: (t: string) => t,
    sleep: () => Promise.resolve(true),
    sleepWith: () => Promise.resolve(true),
    now: () => 1_000,
    logger: silentLogger,
    chain: [],
    note: (t: string) => void notes.push(t),
    notes,
  } as unknown as ActionContext & { notes: string[] };
}

describe("shield mode", () => {
  it("takes no notice of Twitch's own word of its change, or of another channel's", async () => {
    const { shield, notices, notify } = await setup();
    await shield.set(true);
    notify(shieldEvent("begin", { moderator_user_id: "1001", moderator_user_name: "comedymonkey" }));
    notify(shieldEvent("end", { broadcaster_user_id: "9999" }));
    expect(shield.state()).toMatchObject({ active: true });
    expect(notices).toEqual(["You turned on shield mode."]);
  });

  it("starts afresh when another channel signs in", async () => {
    const { shield, puts, signIn, time, notify } = await setup();
    await shield.set(true);
    await signIn({ id: "1002", login: "other", displayName: "Other" }, ["shield-mode"], undefined, true);
    await time.settle();
    notify(shieldEvent("begin")); // the old channel's, on its way
    expect(shield.state()).toMatchObject({ active: false });
    await shield.set(true);
    expect(puts.at(-1)?.query).toEqual({ broadcaster_id: "1002", moderator_id: "1002" });
  });

  it("offers to allow it on Twitch when it may not be changed yet", async () => {
    const { shield, puts } = await setup([]);
    expect(await shield.set(true)).toMatchObject({ ok: false, feature: "shield-mode" });
    expect(puts).toEqual([]);
  });

  it("a rule's two presses at once turn it off, then on again, not off twice", async () => {
    const { shield, puts } = await setup();
    await shield.set(true);
    puts.length = 0;
    const { action } = shield;
    await Promise.all([action.run(action.parse({ to: "toggle" }), context(false)), action.run(action.parse({ to: "toggle" }), context(false))]);
    expect(puts.map((p) => p.body)).toEqual([{ is_active: false }, { is_active: true }]);
  });
});
