import { describe, expect, it } from "vitest";
import { silentLogger, type HttpResponse } from "../ports/index.js";
import { TwitchAuthError } from "../twitch-auth/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createHelixClient, DEFAULT_MAX_RATE_WAIT_MS } from "./client.js";

const streamer: FakeUser = { id: "1001", login: "bonesy", displayName: "Bonesy" };
const json = (status: number, body: unknown): HttpResponse => ({ status, headers: {}, body: JSON.stringify(body) });

async function setup() {
  const h = await createTwitchHarness();
  await h.signIn(streamer);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  return { ...h, helix };
}

describe("helix: requests", () => {
  it("sends the client ID and token, renews once on a 401, and fails with plain typed errors", async () => {
    const { helix, twitch, auth, time } = await setup();
    twitch.route("GET /helix/proof", (req, url, owner) =>
      json(200, { data: [{ user: owner.user.id, client: req.headers?.["client-id"], ids: url.searchParams.getAll("id") }] }),
    );

    const { body } = await helix.request<{ data: unknown[] }>("broadcaster", { path: "proof", query: { id: ["1", "2"], skip: undefined } });
    expect(body.data).toEqual([{ user: "1001", client: twitch.clientId, ids: ["1", "2"] }]);

    // A token Twitch no longer accepts: renewed once, and the request repeated once.
    twitch.killAccess(await auth.getAccessToken("broadcaster"));
    await expect(helix.request("broadcaster", { path: "proof" })).resolves.toMatchObject({ status: 200 });
    expect(twitch.count("/oauth2/token", "refresh_token")).toBe(1);
    expect(twitch.count("/helix/proof")).toBe(3);

    // A 401 for a missing scope is a permission, not a lapsed session: no renewal.
    twitch.route("GET /helix/ads-only", () => json(401, { error: "Unauthorized", status: 401, message: "Missing scope: channel:read:ads" }));
    await expect(helix.request("broadcaster", { path: "ads-only" })).rejects.toMatchObject({ name: "TwitchApiError", code: "missing-permission" });
    // A feature the sign-in does not cover fails before anything is sent, naming the feature.
    const calls = twitch.calls.length;
    await expect(helix.request("broadcaster", { path: "proof", feature: "ads" })).rejects.toMatchObject({
      code: "missing-permission",
      feature: "ads",
      message: expect.stringContaining("ads") as unknown,
    });
    expect(twitch.calls.length).toBe(calls);
    expect(twitch.count("/oauth2/token", "refresh_token")).toBe(1);

    await expect(helix.request("bot", { path: "proof" })).rejects.toMatchObject({ code: "not-signed-in" });
    // A password store or a Twitch that fails just now is not a sign-in that ended: worth trying again.
    for (const code of ["storage", "twitch-error", "network"] as const) {
      const tokens = { ...auth, clientId: "c", getAccessToken: () => Promise.reject(new TwitchAuthError(code, "Not just now.", "broadcaster")) };
      const other = createHelixClient({ tokens, http: twitch, clock: time.clock, logger: silentLogger, schedule: time.schedule });
      await expect(other.request("broadcaster", { method: "POST", path: "proof" }), code).rejects.toMatchObject({ code: "twitch-unavailable", unsure: false });
    }
    twitch.route("GET /helix/broken", () => json(503, { message: "Service Unavailable" }));
    const broken = helix.request("broadcaster", { path: "broken" });
    broken.catch(() => undefined);
    await time.advance(1_000); // a server error is retried once
    await expect(broken).rejects.toMatchObject({ code: "twitch-unavailable", status: 503 });
    expect(twitch.count("/helix/broken")).toBe(2);
    twitch.route("GET /helix/refused", () => json(400, { message: "bad request" }));
    await expect(helix.request("broadcaster", { path: "refused" })).rejects.toMatchObject({ code: "request-failed", status: 400, detail: "bad request" });
    twitch.offline = true;
    await expect(helix.request("broadcaster", { path: "proof" })).rejects.toMatchObject({ code: "twitch-unavailable" });
    // There was no way to Twitch, so a change never left: nothing to check there.
    await expect(helix.request("broadcaster", { method: "POST", path: "proof" })).rejects.toMatchObject({ code: "twitch-unavailable", unsure: false });
    // One that broke off may have arrived; one that never connected, whatever its address, can't have.
    for (const [cause, unsure] of [
      [{ code: "ECONNRESET", syscall: "read" }, true],
      [{ code: "ENETDOWN", syscall: "write" }, true],
      [{ code: "ENETUNREACH", syscall: "connect" }, false],
      [
        {
          code: "ETIMEDOUT",
          errors: [
            { code: "ETIMEDOUT", syscall: "connect" },
            { code: "ENETUNREACH", syscall: "connect" },
          ],
        },
        false,
      ],
      [undefined, true],
    ] as const) {
      const lost = createHelixClient({
        tokens: auth,
        http: { request: () => Promise.reject(new TypeError("fetch failed", { cause })) },
        clock: time.clock,
        logger: silentLogger,
        schedule: time.schedule,
      });
      await expect(lost.request("broadcaster", { method: "POST", path: "proof" })).rejects.toMatchObject({ code: "twitch-unavailable", unsure });
    }
  });

  it("does not repeat a request that is not safe to repeat after a server error, such as sending a chat message", async () => {
    const { helix, twitch, time } = await setup();
    twitch.route("POST /helix/chat/messages", () => json(502, { message: "Bad Gateway" }));
    const send = helix.request("broadcaster", { method: "POST", path: "chat/messages", body: { message: "hi" } });
    send.catch(() => undefined);
    await time.advance(5_000);
    await expect(send).rejects.toMatchObject({
      code: "twitch-unavailable",
      status: 502,
      unsure: true,
      message: expect.stringContaining("cannot tell") as unknown,
    });
    expect(twitch.count("/helix/chat/messages")).toBe(1);

    // A request that is safe to repeat can say so.
    twitch.route("POST /helix/eventsub/subscriptions", () => json(503, { message: "Service Unavailable" }));
    const subscribe = helix.request("broadcaster", { method: "POST", path: "eventsub/subscriptions", body: {}, retryServerError: true });
    subscribe.catch(() => undefined);
    await time.advance(1_000);
    await expect(subscribe).rejects.toMatchObject({ code: "twitch-unavailable" });
    expect(twitch.count("/helix/eventsub/subscriptions")).toBe(2);
  });

  it("waits out Twitch's rate limit within a bound, never hammers, and pages through lists", async () => {
    const { helix, twitch, time } = await setup();
    twitch.route("GET /helix/proof", () => json(200, { data: [] }));

    // An empty bucket that refills in 3 s: wait, then succeed.
    twitch.throttle(1, 3_000);
    let done = false;
    const waited = helix.request("broadcaster", { path: "proof" }).then(() => (done = true));
    await time.advance(2_000);
    expect(done).toBe(false);
    await time.advance(1_500);
    await waited;
    expect(twitch.count("/helix/proof")).toBe(2);

    // A refill too far away: a plain error at once, and the next request does not even try.
    twitch.throttle(1, 60_000);
    await expect(helix.request("broadcaster", { path: "proof" })).rejects.toMatchObject({ code: "rate-limited", retryAfterMs: expect.any(Number) as unknown });
    await expect(helix.request("broadcaster", { path: "proof" })).rejects.toMatchObject({ code: "rate-limited" });
    expect(twitch.count("/helix/proof")).toBe(3);
    expect(DEFAULT_MAX_RATE_WAIT_MS).toBeLessThan(60_000);
    await time.advance(61_000); // Ratelimit-Reset is in whole seconds, rounded up
    await expect(helix.request("broadcaster", { path: "proof" })).resolves.toMatchObject({ status: 200 });

    // Work ShowSteward makes for itself leaves a share for what a person presses, and waits for the refill.
    const left = { points: 201 };
    twitch.route("GET /helix/share", () => ({
      ...json(200, {}),
      headers: {
        "ratelimit-limit": "800",
        "ratelimit-remaining": String(--left.points),
        "ratelimit-reset": String(Math.ceil(time.clock.now().getTime() / 1000) + 10),
      },
    }));
    await helix.request("broadcaster", { path: "share", background: true });
    const own = helix.request("broadcaster", { path: "share", background: true });
    await time.settle();
    expect(left.points).toBe(200);
    await expect(helix.request("broadcaster", { path: "share" })).resolves.toMatchObject({ status: 200 });
    expect(left.points).toBe(199);
    left.points = 800;
    await time.advance(12_000);
    await expect(own).resolves.toMatchObject({ status: 200 });

    // A PC clock an hour behind Twitch's does not make the wait an hour.
    twitch.route("GET /helix/ahead", () => ({
      ...json(200, {}),
      headers: { "ratelimit-remaining": "0", "ratelimit-reset": String(Math.ceil(time.clock.now().getTime() / 1000) + 3_600) },
    }));
    await helix.request("broadcaster", { path: "ahead" });
    await time.advance(61_000);
    await expect(helix.request("broadcaster", { path: "proof" })).resolves.toMatchObject({ status: 200 });

    // A 429 with points left in the bucket is a different limit: reported, not waited for.
    twitch.route("POST /helix/limited", () => json(429, { message: "total cost exceeded" }));
    await expect(helix.request("broadcaster", { method: "POST", path: "limited", body: {} })).rejects.toMatchObject({ code: "request-failed", status: 429 });
    expect(twitch.count("/helix/limited")).toBe(1);

    // Pagination follows the cursor until it runs out.
    twitch.route("GET /helix/list", (_req, url) => {
      const start = Number(url.searchParams.get("after") ?? 0);
      const page = [1, 2, 3, 4, 5].slice(start, start + 2);
      return json(200, { data: page, pagination: start + 2 < 5 ? { cursor: String(start + 2) } : {} });
    });
    await expect(helix.paginate<number>("broadcaster", { path: "list", query: { first: 2 } })).resolves.toEqual([1, 2, 3, 4, 5]);
    expect(twitch.count("/helix/list")).toBe(3);
  });
});
