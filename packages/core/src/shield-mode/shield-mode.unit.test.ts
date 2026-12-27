/**
 * Shield mode (D-34) with the real Helix client and sign-in against the fake Twitch. The event
 * connection is a stub that hands over notifications. Nothing reaches the network.
 */
import type { ShieldModeState, TwitchConnectionState, TwitchFeature } from "@showsteward/protocol";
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

async function setup(features: TwitchFeature[] = ["shield-mode"], startActive = false) {
  const h = await createTwitchHarness();
  await h.signIn(streamer, features);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const puts: { query: Record<string, string>; body: unknown }[] = [];
  let putStatus = 200;
  h.twitch.route("GET /helix/moderation/shield_mode", () => answer(200, { data: [row(startActive)] }));
  h.twitch.route("PUT /helix/moderation/shield_mode", (req: HttpRequest, url: URL) => {
    const body = JSON.parse(req.body ?? "{}") as { is_active: boolean };
    puts.push({ query: Object.fromEntries(url.searchParams), body });
    return putStatus === 200 ? answer(200, { data: [row(body.is_active)] }) : answer(putStatus, { message: "nope" });
  });
  let notify: (n: TwitchNotification) => void = () => undefined;
  const declared: [string, string, string | null][] = [];
  const eventSub = {
    declare: (d: { type: string; version: string; feature: TwitchFeature | null }) => (declared.push([d.type, d.version, d.feature]), () => undefined),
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
  const states: ShieldModeState[] = [];
  shield.subscribe((s) => states.push(s));
  shield.start();
  await h.time.settle();
  return { ...h, shield, puts, declared, notices, states, notify: (n: TwitchNotification) => notify(n), setPut: (s: number) => (putStatus = s) };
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
  it("asks Twitch once signed in, turns it on in one call as the streamer, and follows a mod turning it off on Twitch", async () => {
    const { shield, puts, declared, notices, notify } = await setup();
    expect(declared).toEqual([
      ["channel.shield_mode.begin", "1", "shield-mode"],
      ["channel.shield_mode.end", "1", "shield-mode"],
    ]);
    expect(shield.state()).toMatchObject({ active: false, changing: null, failure: null });

    // One call, no check first.
    await expect(shield.set(true)).resolves.toEqual({ ok: true, done: "Shield mode is on" });
    expect(puts).toEqual([{ query: { broadcaster_id: "1001", moderator_id: "1001" }, body: { is_active: true } }]);
    expect(shield.state()).toMatchObject({ active: true, by: "comedymonkey", byYou: true, at: Date.parse("2026-12-18T21:04:00Z") });
    expect(notices).toEqual(["You turned on shield mode."]);

    // Twitch's own event for that change is no news; another channel's events are not ours.
    notify(shieldEvent("begin", { moderator_user_id: "1001", moderator_user_name: "comedymonkey" }));
    notify(shieldEvent("end", { broadcaster_user_id: "9999" }));
    expect(notices).toHaveLength(1);

    // A mod turns it off on Twitch: the button and the bar follow, with a grey line.
    notify(shieldEvent("end"));
    expect(shield.state()).toMatchObject({ active: false, by: "PixelWarden", byYou: false, at: Date.parse("2026-12-18T21:10:00Z") });
    notify(shieldEvent("begin"));
    expect(shield.state()).toMatchObject({ active: true, by: "PixelWarden", byYou: false });
    expect(notices.slice(1)).toEqual(["PixelWarden turned off shield mode.", "PixelWarden turned on shield mode."]);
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

  it("says plainly when Twitch refuses or the permission is missing, and nothing changes", async () => {
    const without = await setup([]);
    await expect(without.shield.set(true)).resolves.toMatchObject({
      ok: false,
      feature: "shield-mode",
      reason: expect.stringContaining("permission") as unknown,
    });
    expect(without.puts).toHaveLength(0);
    expect(without.shield.state()).toMatchObject({ active: null, failure: { to: "on", feature: "shield-mode" } });

    const refused = await setup();
    refused.setPut(503);
    // No clear answer: it may have changed, so nothing says it did not, and Twitch is asked again.
    const unsure = await refused.shield.set(true);
    expect(unsure).toMatchObject({ ok: false, feature: null, reason: expect.stringContaining("can't tell whether it changed") as unknown });
    const reads = (): number => refused.twitch.calls.filter((c) => c.method === "GET" && c.path.endsWith("/shield_mode")).length;
    expect(reads()).toBe(2);
    refused.setPut(400);
    const result = await refused.shield.set(true);
    expect(result).toMatchObject({ ok: false, feature: null, reason: expect.stringContaining("Chat is as it was") as unknown });
    expect(reads()).toBe(2);
    expect(refused.shield.state()).toMatchObject({ active: false, changing: null, failure: { to: "on" } });
    expect(refused.notices).toEqual([]);
    // Turning on is shown while it is on its way.
    expect(refused.states.some((s) => s.changing === "on")).toBe(true);
  });

  it("the rule action turns it on and off; its test run only says so", async () => {
    const { shield, puts } = await setup();
    await shield.set(true);
    await shield.set(false);
    expect(puts.map((p) => p.body)).toEqual([{ is_active: true }, { is_active: false }]);

    const action = shield.action;
    expect(action.parse({})).toEqual({ to: "on" });
    expect(() => action.parse({ to: "sideways" })).toThrow(/on", "off" or "toggle/);
    const tested = context(true);
    await action.run(action.parse({ to: "toggle" }), tested);
    expect(tested.notes).toEqual(["Test run: would turn shield mode on"]);
    expect(puts).toHaveLength(2);
    const real = context(false);
    await action.run(action.parse({ to: "toggle" }), real);
    expect(real.notes).toEqual(["Shield mode is on"]);

    // Two presses at once: off, then on again, not off twice.
    puts.length = 0;
    await Promise.all([action.run(action.parse({ to: "toggle" }), context(false)), action.run(action.parse({ to: "toggle" }), context(false))]);
    expect(puts.map((p) => p.body)).toEqual([{ is_active: false }, { is_active: true }]);
  });
});
