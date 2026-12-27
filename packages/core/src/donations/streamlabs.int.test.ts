/**
 * Streamlabs (decision record 65) against the fake Streamlabs: the sign-in, the socket, what is handed
 * on, and what happens when the line drops, a token is refused or the sign-in ends.
 *
 * The relay here is a small stand-in that does what apps/relay/src/sign-in.ts does (the relay's own
 * tests cover that file). The plan suite's group 81 runs the real relay in front of the same fake.
 */
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createFakeTime } from "../twitch-fake/index.js";
import { donationLogArea } from "./area.js";
import { createCharityHarness, type CharityHarness } from "./charity-harness.js";
import { createFakeStreamlabs, type FakeStreamlabs } from "./fake-streamlabs.js";
import { createStreamlabs, type Streamlabs } from "./streamlabs.js";
import type { FourthwallSeen } from "./streamlabs-events.js";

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

async function setup(options: { relayOnline?: boolean; fourthwall?: FourthwallSeen[] } = {}): Promise<{ h: Harness; fake: FakeStreamlabs }> {
  const fake = await createFakeStreamlabs();
  cleanup.push(() => fake.stop());
  const relay = await relayFor(fake);
  const fourthwall = options.fourthwall;
  const h = await createCharityHarness(
    (deps) =>
      createStreamlabs({
        ...deps,
        mode: { fake: fake.url },
        relay,
        relayReady: options.relayOnline ?? true,
        ...(fourthwall ? { fourthwall: () => fourthwall } : {}),
      }),
    createFakeTime(),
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
  it("offers no sign-in while the relay is not online, and asks nothing of anyone", async () => {
    const { h, fake } = await setup({ relayOnline: false });
    expect(await call(h.adapter.handlers["donations.streamlabsSignIn"]({}))).toEqual({
      ok: false,
      message: "Streamlabs can't be connected yet: its sign-in goes through ShowSteward's relay. Works once ShowSteward's relay is online.",
    });
    await h.pass(60_000);
    expect(fake.requests).toEqual([]);
    expect(h.adapter.state()).toMatchObject({ status: "off", signedIn: false, signingIn: false });
  });

  it("signs in through the relay, listens on the socket, and hands on only donations made to the streamer", async () => {
    const { h, fake } = await setup();
    await h.pass(60_000);
    expect(fake.requests).toEqual([]); // nothing before the streamer connects
    const started = await call<{ ok: boolean; url: string }>(h.adapter.handlers["donations.streamlabsSignIn"]({}));
    expect(h.adapter.state()).toMatchObject({ status: "connecting", signingIn: true, signedIn: false });
    expect(await (await fetch(started.url)).text()).toContain("You&#39;re signed in to Streamlabs");
    await listening(h, fake);
    expect(h.adapter.state()).toMatchObject({ status: "on", problem: null, account: "ComedyMonkey", signedIn: true, signingIn: false });
    expect(h.adapter.connectedTo?.()).toBe("3929217");

    const at = h.time.clock.now().getTime();
    const id = fake.tip({ name: "Marlow Finch", amount: "12.50", currency: "GBP", message: "for the nether fund" });
    fake.send({ type: "follow", for: "twitch_account", message: [{ name: "mossy_owl", id: "1", _id: "x" }] });
    fake.send({ type: "subscription", for: "twitch_account", message: [{ name: "mossy_owl", months: 3, _id: "y" }] });
    fake.send({ type: "superchat", for: "youtube_account", message: [{ name: "Viewer", amount: "5000000", currency: "USD", id: "3" }] });
    fake.tip({ name: "Rookwood", amount: 3, currency: "USD" });
    await h.until("both donations", () => h.received.length === 2, 100);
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
    expect(h.received[1]).toMatchObject({ donorName: "Rookwood", amount: 3, currency: "USD" });
    // The same donation again keeps its key: the framework drops it.
    fake.tip({ id, name: "Marlow Finch", amount: "12.50" });
    await h.until("the repeat", () => h.received.length === 3, 100);
    expect(h.received[2]?.key).toBe(`donation:${id}`);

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

  it("says the sign-in may be refused while Streamlabs hasn't approved ShowSteward, and the page carries on without the account's name", async () => {
    const { h, fake } = await setup();
    fake.answersSignIn = "no";
    expect(await signIn(h)).toContain("You&#39;re not signed in to Streamlabs");
    await h.until("the answer", () => h.adapter.state().status === "off");
    expect(h.adapter.state().problem).toMatch(/Until Streamlabs approves ShowSteward, it lets only a few accounts sign in/);
    expect(asked(fake, "/api/v2.0/token")).toBe(0);

    fake.answersSignIn = "yes";
    fake.userRefused = true;
    await signIn(h);
    await listening(h, fake);
    expect(h.adapter.state()).toMatchObject({ account: "", signedIn: true, problem: null });
    expect(h.adapter.connectedTo?.()).toBe("");
  });

  it("says to check the account when Streamlabs takes the sign-in and then refuses its key, and logs which step", async () => {
    const { h, fake } = await setup();
    fake.answersSignIn = "not-let-in";
    expect(await signIn(h)).toContain("Check which account your browser is signed in to on Streamlabs");
    expect(h.adapter.state()).toMatchObject({ status: "off", signedIn: false, signingIn: false });
    expect(h.adapter.state().problem).toContain("Streamlabs didn't let that account in.");
    expect(h.logged()).toContain('{"step":"/api/v2.0/socket/token","status":401}');
    for (const secret of fake.secrets) expect(h.logged()).not.toContain(secret);
    fake.answersSignIn = "yes";
    expect(await signIn(h)).toContain("You&#39;re signed in to Streamlabs");
    await listening(h, fake);
  });

  it("is listening again after a restart, with the socket token it kept, and asks Streamlabs for nothing else", async () => {
    const { h, fake } = await setup();
    await signIn(h);
    await listening(h, fake);
    await h.close();
    await h.until("the socket to close", () => fake.sockets() === 0, 0);
    const before = fake.requests.length;
    await h.open();
    await listening(h, fake);
    expect(fake.requests.slice(before)).toEqual(["SOCKET /socket.io/"]);
    fake.tip();
    await h.until("the donation", () => h.received.length === 1, 100);
  });

  it("comes back by itself when the line drops, and says Streamlabs can't be reached only when it stays down", async () => {
    const { h, fake } = await setup();
    await signIn(h);
    await listening(h, fake);
    fake.dropSockets();
    await h.until("the line to drop", () => fake.sockets() === 0, 0);
    await h.until("the line again", () => fake.sockets() === 1, 500);
    expect(h.adapter.state()).toMatchObject({ status: "on", problem: null });

    fake.down = true;
    fake.refuseSockets = true;
    fake.dropSockets();
    await h.until("the line to drop", () => fake.sockets() === 0, 0);
    await h.until("trouble", () => h.adapter.state().status === "trouble", 1_000);
    expect(h.adapter.state().problem).toMatch(/Donations made meanwhile still reach Streamlabs/);
    fake.down = false;
    fake.refuseSockets = false;
    await h.until("the line once more", () => fake.sockets() === 1 && h.adapter.state().status === "on", 5_000);
    fake.tip();
    await h.until("the donation", () => h.received.length === 1, 100);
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

  it("asks to sign in again within seconds when Streamlabs ends the sign-in, and the sign-in puts it right", async () => {
    const { h, fake } = await setup();
    await signIn(h);
    await listening(h, fake);
    fake.endSignIns();
    fake.dropSockets();
    await h.until("the line to drop", () => fake.sockets() === 0, 0);
    // The line dropped, then the socket token was refused: a new one is asked for at once, not after the longer wait.
    const dropped = h.time.clock.now().getTime();
    await h.until("needs you", () => h.adapter.state().status === "needs-you", 500);
    expect(h.time.clock.now().getTime() - dropped).toBeLessThan(10_000);
    expect(h.adapter.state()).toMatchObject({ needs: "sign-in", signedIn: true, account: "ComedyMonkey" });
    expect(h.adapter.state().problem).toMatch(/Streamlabs ended ShowSteward's sign-in/);
    expect(await h.secrets.get("streamlabs.session")).toBeNull();
    await signIn(h);
    await listening(h, fake);
  });

  it("leaves out a tip that is a Fourthwall event seen in the last 2 minutes", async () => {
    const seen: FourthwallSeen[] = [];
    const { h, fake } = await setup({ fourthwall: seen });
    await signIn(h);
    await listening(h, fake);
    seen.push({ donorName: "Marlow Finch", amount: 25, currency: "GBP", at: h.time.clock.now().getTime() });
    fake.tip({ name: "Marlow Finch", amount: "25.00", currency: "GBP" });
    fake.tip({ name: "Rookwood", amount: "25.00", currency: "GBP" });
    await h.until("one donation", () => h.received.length === 1, 100);
    await h.pass(2_000);
    expect(h.received.map((d) => d.donorName)).toEqual(["Rookwood"]);
    expect(h.logged()).toContain("matches a Fourthwall event");
    expect(h.logged()).not.toContain("Marlow");
  });

  it("disconnects: the socket closes, the account is forgotten and the sign-in removed from the secure store", async () => {
    const { h, fake } = await setup();
    await signIn(h);
    await listening(h, fake);
    expect(await h.adapter.disconnect()).toEqual({ ok: true });
    await h.until("the socket to close", () => fake.sockets() === 0, 0);
    expect(h.adapter.state()).toMatchObject({ status: "off", signedIn: false, account: "" });
    expect(h.settings().get(donationLogArea).streamlabsAccount).toBeNull();
    expect(await h.secrets.get("streamlabs.session")).toBeNull();
    await h.close();
    await h.open();
    await h.pass(30_000);
    expect(fake.sockets()).toBe(0);
  });
});
