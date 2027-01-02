/**
 * Streamlabs (decision record 65) against the fake Streamlabs: the sign-in, the socket, what is handed
 * on, and what happens when the line drops, a token is refused or the sign-in ends.
 *
 * The relay here is a small stand-in that does what apps/relay/src/sign-in.ts does (the relay's own
 * tests cover that file). real-relay.int.test.ts runs the real one in front of the same fake.
 */
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { donationLogArea } from "./area.js";
import { createCharityHarness, newNetworkTime, type CharityHarness } from "./charity-harness.js";
import { createFakeStreamlabs, type FakeStreamlabs } from "./fake-streamlabs.js";
import { createStreamlabs, type Streamlabs } from "./streamlabs.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

type Harness = CharityHarness<Streamlabs>;

/** Set by a test: Streamlabs' answer to a refresh is held until it is let go. */
let holdRefresh: Promise<void> | null = null;

/** The relay's three Streamlabs routes, as apps/relay does them, in front of the fake. */
async function relayFor(fake: FakeStreamlabs): Promise<string> {
  const body = async (req: IncomingMessage): Promise<string> => {
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    return Buffer.concat(parts).toString("utf8");
  };
  let origin = "";
  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", origin);
      if (url.pathname === "/oauth/streamlabs/start") {
        const to = new URL("/api/v2.0/authorize", fake.url);
        const state = `${url.searchParams.get("port")}.${url.searchParams.get("state")}`;
        to.search = new URLSearchParams({
          client_id: fake.clientId,
          redirect_uri: `${origin}/oauth/streamlabs/return`,
          response_type: "code",
          scope: "socket.token",
          state,
        }).toString();
        res.writeHead(302, { Location: to.href }).end();
      } else if (url.pathname === "/oauth/streamlabs/return") {
        const [, port, state] = /^(\d+)\.(.*)$/.exec(url.searchParams.get("state") ?? "") ?? [];
        const error = url.searchParams.get("error");
        const answer: Record<string, string> = error === null ? { code: url.searchParams.get("code") ?? "" } : { error };
        res
          .writeHead(302, { Location: `http://127.0.0.1:${port}/donations/streamlabs?${new URLSearchParams({ ...answer, state: state ?? "" }).toString()}` })
          .end();
      } else if (url.pathname === "/oauth/streamlabs/token") {
        const asked = JSON.parse(await body(req)) as { code?: string; refreshToken?: string };
        const who = { client_id: fake.clientId, client_secret: fake.clientSecret };
        const grant = asked.code
          ? { grant_type: "authorization_code", ...who, redirect_uri: `${origin}/oauth/streamlabs/return`, code: asked.code }
          : { grant_type: "refresh_token", ...who, refresh_token: asked.refreshToken };
        const from = await fetch(`${fake.url}/api/v2.0/token`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(grant),
        });
        const answer = await from.text();
        if (asked.refreshToken) await holdRefresh;
        res.writeHead(from.status, { "content-type": "application/json" }).end(answer);
      } else res.writeHead(404).end();
    })().catch(() => res.writeHead(500).end());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return origin;
}

async function setup(): Promise<{ h: Harness; fake: FakeStreamlabs }> {
  const time = newNetworkTime();
  const fake = await createFakeStreamlabs(time.schedule);
  cleanup.push(() => fake.stop());
  const relay = await relayFor(fake);
  const h = await createCharityHarness(
    (deps) =>
      createStreamlabs({
        ...deps,
        mode: { fake: fake.url },
        relay,
        relayReady: true,
      }),
    time,
  );
  cleanup.push(() => h.close());
  return { h, fake };
}

const call = <R>(asked: unknown): Promise<R> => Promise.resolve(asked as R);
/** The streamer presses Sign in, and their browser follows the address to the end. */
async function signIn(h: Harness): Promise<string> {
  const started = await call<{ ok: boolean; url: string }>(h.adapter.handlers["donations.streamlabsSignIn"]({}));
  expect(started.ok).toBe(true);
  const page = await (await fetch(started.url)).text();
  await h.time.settle();
  return page;
}
async function listening(h: Harness, fake: FakeStreamlabs): Promise<void> {
  await h.until("the socket", () => fake.sockets() === 1 && h.adapter.state().status === "on");
}
const asked = (fake: FakeStreamlabs, path: string): number => fake.requests.filter((r) => r.endsWith(path)).length;

describe("Streamlabs", () => {
  it("signs in, and gives a donation the key it has at Streamlabs, with every token kept out of the settings and the logs", async () => {
    const { h, fake } = await setup();
    await h.pass(60_000);
    expect(fake.requests).toEqual([]); // nothing before the streamer connects
    await signIn(h);
    await listening(h, fake);
    expect(h.adapter.connectedTo?.()).toBe("3929217");

    const at = h.time.clock.now().getTime();
    const id = fake.tip({ name: "Marlow Finch", amount: "12.50", currency: "GBP", message: "for the nether fund" });
    await h.until("the donation", () => h.received.length === 1, 100);
    expect(h.received[0]).toEqual({
      key: `donation:${id}`,
      kind: "donation",
      at: expect.any(Number) as number,
      donorName: "Marlow Finch",
      amount: 12.5,
      currency: "GBP",
      message: "for the nether fund",
      test: false,
    });
    expect(h.received[0]?.at).toBeGreaterThanOrEqual(at);
    // The same donation again keeps its key: the framework drops it.
    fake.tip({ id, name: "Marlow Finch", amount: "12.50" });
    await h.until("the repeat", () => h.received.length === 2, 100);
    expect(h.received[1]?.key).toBe(`donation:${id}`);

    // Tokens are in the secure store only, and never in the settings or the logs.
    const kept = JSON.stringify(h.settings().get(donationLogArea));
    expect(kept).toContain("ComedyMonkey");
    for (const secret of fake.secrets) {
      expect(kept).not.toContain(secret);
      expect(h.logged()).not.toContain(secret);
    }
    expect(await h.secrets.get("streamlabs.session")).toContain('"v":1');
    // Every token the app holds is registered, so the logs and the support bundle blank it out.
    const held = JSON.parse((await h.secrets.get("streamlabs.session")) ?? "{}") as Record<string, string>;
    for (const name of ["access", "refresh", "socket"]) expect(h.registered.has(held[name] ?? "")).toBe(true);
  });

  it("carries on without the account's name when Streamlabs doesn't give it", async () => {
    const { h, fake } = await setup();
    fake.userRefused = true;
    await signIn(h);
    await listening(h, fake);
    expect(h.adapter.state()).toMatchObject({ account: "", signedIn: true, problem: null });
    expect(h.adapter.connectedTo?.()).toBe("");
  });

  it("asks for a new socket token when one is refused, refreshing the sign-in when Streamlabs wants that", async () => {
    const { h, fake } = await setup();
    await signIn(h);
    await listening(h, fake);
    expect(asked(fake, "/api/v2.0/socket/token")).toBe(1);
    fake.endAccess();
    fake.dropSockets();
    await h.until("the line to drop", () => fake.sockets() === 0, 0);
    await h.until("a new line", () => fake.sockets() === 1 && h.adapter.state().status === "on", 500);
    expect(asked(fake, "/api/v2.0/socket/token")).toBe(3); // refused, then again after the refresh
    expect(asked(fake, "/api/v2.0/token")).toBe(2); // the code, then the refresh
    fake.tip();
    await h.until("the donation", () => h.received.length === 1, 100);
  });

  it("keeps the new sign-in when Try again is pressed, or ShowSteward closes, while it is being refreshed (REL-15)", async () => {
    const { h, fake } = await setup();
    await signIn(h);
    await listening(h, fake);
    for (const how of ["retry", "close"] as const) {
      const refreshes = asked(fake, "/api/v2.0/token");
      let letGo = (): void => undefined;
      holdRefresh = new Promise((resolve) => (letGo = resolve));
      fake.endAccess();
      fake.dropSockets();
      await h.until("the refresh to be asked for", () => asked(fake, "/api/v2.0/token") === refreshes + 1, 500);
      if (how === "retry") {
        h.adapter.retry();
        await h.time.settle();
        letGo();
      } else {
        const closing = h.close();
        letGo();
        await closing;
        await h.open();
      }
      holdRefresh = null;
      await listening(h, fake);
      // One refresh, and nobody was signed out.
      expect(asked(fake, "/api/v2.0/token"), how).toBe(refreshes + 1);
      expect(h.adapter.state(), how).toMatchObject({ status: "on", signedIn: true });
    }
  });
});
