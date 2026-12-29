import { afterEach, describe, expect, it } from "vitest";
import type { DonationOutcome } from "@showsteward/protocol";
import { createCharityHarness, newNetworkTime, type CharityHarness } from "./charity-harness.js";
import { createFakeStreamElements, type FakeSeChannel, type FakeStreamElements } from "./fake-streamelements.js";
import { createStreamElements, type StreamElements } from "./streamelements.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

async function setup(): Promise<{ h: CharityHarness<StreamElements>; fake: FakeStreamElements; channel: FakeSeChannel }> {
  const time = newNetworkTime();
  const fake = await createFakeStreamElements({ now: () => time.clock.now().getTime(), schedule: time.schedule });
  cleanup.push(() => fake.stop());
  const h = await createCharityHarness((deps) => createStreamElements({ ...deps, mode: { fake: fake.url }, random: () => 0.5 }), time);
  cleanup.push(() => h.close());
  return { h, fake, channel: fake.addChannel() };
}

/** The connection is real, and the fake clock moves only for the adapter's and StreamElements' own timers. */
async function connect(h: CharityHarness<StreamElements>, token: string): Promise<DonationOutcome> {
  let outcome: DonationOutcome | null = null;
  void Promise.resolve(h.adapter.handlers["donations.streamElementsConnect"]({ token })).then((o) => (outcome = o));
  await h.until("an answer", () => outcome !== null, 10);
  return outcome!;
}

describe("StreamElements", () => {
  it("connects with the JWT: subscribes to tips and their moderation as jwt, and keeps the JWT in the secret store only", async () => {
    const { h, fake, channel } = await setup();
    expect(h.adapter.state()).toMatchObject({ status: "off", account: "" });
    expect(await connect(h, `  ${channel.jwt}\n`)).toEqual({ ok: true });
    await h.until("both topics", () => fake.subscribes().length === 2, 10);
    expect(fake.subscribes()).toEqual([
      { topic: "channel.tips", tokenType: "jwt", known: true, answered: "ok" },
      { topic: "channel.tips.moderation", tokenType: "jwt", known: true, answered: "ok" },
    ]);
    expect(h.adapter.state()).toMatchObject({ status: "on", account: channel.id, problem: null, held: 0 });
    expect(h.adapter.connectedTo?.()).toBe(channel.id);
    expect(JSON.parse((await h.secrets.get("donations.streamelements"))!)).toEqual({ jwt: channel.jwt, channel: channel.id });
    expect(h.registered.has(channel.jwt)).toBe(true);
    // Only ever inside a subscribe message.
    expect(fake.received().every((text) => !text.includes(channel.jwt) || (JSON.parse(text) as { type?: unknown }).type === "subscribe")).toBe(true);
    expect(h.logged()).not.toContain(channel.jwt);
    expect(JSON.stringify(h.adapter.state())).not.toContain(channel.jwt);
  });

  it("hands on each allowed tip once, waits for a held one to be approved, drops a rejected one, and ignores what StreamElements forwards from Twitch", async () => {
    const { h, fake, channel } = await setup();
    await connect(h, channel.jwt);
    await h.until("both topics", () => fake.subscribes().length === 2, 10);
    const id = fake.tip(channel, { name: "Styler", amount: 4.2, currency: "USD", message: "for the nether fund", email: "styler@example.com" });
    await h.until("the tip", () => h.received.length === 1, 10);
    expect(h.received[0]).toEqual({
      key: `tip:${id}`,
      kind: "donation",
      at: h.received[0]!.at,
      donorName: "Styler",
      amount: 4.2,
      currency: "USD",
      message: "for the nether fund",
      test: false,
    });
    expect(Math.abs(h.received[0]!.at - h.time.clock.now().getTime())).toBeLessThan(5_000);
    // The same tip again, on the other topic, and a follow forwarded from Twitch.
    fake.moderate(channel, id, "allowed");
    fake.forwardFollow(channel, "SomeFollower");
    fake.tip(channel, { status: "failed", name: "Not paid" });

    const waiting = fake.tip(channel, { name: "Patient", amount: 10, approved: "pending" });
    const turnedDown = fake.tip(channel, { name: "Rude", amount: 1, approved: "pending" });
    await h.until("two held", () => h.adapter.state().held === 2, 10);
    fake.moderate(channel, turnedDown, "rejected", { name: "Rude", amount: 1 });
    fake.moderate(channel, waiting, "allowed", { name: "Patient", amount: 10 });
    await h.until("the approved one", () => h.received.length === 2, 10);
    await h.pass(2_000);
    expect(h.received.map((d) => d.donorName)).toEqual(["Styler", "Patient"]);
    expect(h.adapter.state().held).toBe(0);
    expect(h.logged()).not.toContain("styler@example.com");
    expect(h.logged()).not.toContain("SomeFollower");
  });

  it("refuses what isn't a JWT without contacting StreamElements, and a JWT StreamElements refuses without keeping it", async () => {
    const { h, fake, channel } = await setup();
    const notJwt = await connect(h, "8b2f3c1d9e7a4f60b5c2d8e1f3a7b9c0");
    expect(notJwt).toMatchObject({ ok: false, message: expect.stringMatching(/^That isn't a JWT\. .*Overlay Token won't work\.$/) as unknown });
    expect(fake.connections).toBe(0);
    fake.revoke(channel.jwt);
    expect(await connect(h, channel.jwt)).toMatchObject({ ok: false, message: expect.stringMatching(/^StreamElements didn't accept that token\./) as unknown });
    expect(h.adapter.state()).toMatchObject({ status: "off" });
    expect(await h.secrets.get("donations.streamelements")).toBeNull();
    await h.until("the line closed", () => fake.open() === 0, 10);
  });

  it("says Needs you, with what to do, when StreamElements stops taking the JWT, and a new JWT puts it right", async () => {
    const { h, fake, channel } = await setup();
    await connect(h, channel.jwt);
    await h.close();
    fake.revoke(channel.jwt);
    await h.open();
    await h.until("refused", () => h.adapter.state().status === "needs-you", 10);
    expect(h.adapter.state()).toMatchObject({ needs: "token", problem: expect.stringMatching(/^StreamElements no longer accepts your JWT/) as unknown });
    const other = fake.addChannel();
    expect(await connect(h, other.jwt)).toEqual({ ok: true });
    expect(h.adapter.state()).toMatchObject({ status: "on", account: other.id });
    expect(h.adapter.state().needs).toBeUndefined();
  });

  it("follows a reconnect message with its token, without subscribing again, and subscribes afresh when the token is refused", async () => {
    const { h, fake, channel } = await setup();
    await connect(h, channel.jwt);
    await h.until("both topics", () => fake.subscribes().length === 2, 10);
    fake.reconnectAll();
    await h.until("resumed", () => fake.resumed === 1, 10);
    await h.pass(1_000);
    expect(fake.subscribes()).toHaveLength(2);
    fake.tip(channel, { name: "After the move" });
    await h.until("the tip", () => h.received.length === 1, 10);
    expect(h.adapter.state().status).toBe("on");

    fake.reconnectAll();
    fake.forgetTokens();
    await h.until("subscribed afresh", () => fake.subscribes().length === 4, 10);
    expect(fake.subscribes().slice(2)).toMatchObject([
      { topic: "channel.tips", answered: "ok" },
      { topic: "channel.tips.moderation", answered: "ok" },
    ]);
    expect(fake.resumed).toBe(1);
    fake.tip(channel, { name: "After the refusal" });
    await h.until("the second tip", () => h.received.length === 2, 10);
    expect(h.received[1]).toMatchObject({ donorName: "After the refusal" });
    expect(h.adapter.state().status).toBe("on");
  });

  it("waits as Retry-After says when turned away with 429, keeps trying when the gateway is down, and says so", async () => {
    const { h, fake, channel } = await setup();
    await connect(h, channel.jwt);
    await h.until("both topics", () => fake.subscribes().length === 2, 10);
    const opened = fake.connections;
    fake.busy = true;
    // Longer than any of ShowSteward's own waits before the first few tries.
    fake.busySeconds = 60;
    fake.dropAll();
    await h.until("turned away", () => fake.connections > opened, 100);
    const turnedAwayAt = h.time.clock.now().getTime();
    await h.until("busy", () => h.adapter.state().status === "trouble", 500);
    expect(h.adapter.state().problem).toBe("StreamElements asked ShowSteward to wait before connecting again. It carries on by itself.");
    fake.busy = false;
    fake.draining = true;
    await h.until("the next try", () => fake.connections > opened + 1, 500);
    expect(h.time.clock.now().getTime() - turnedAwayAt).toBeGreaterThanOrEqual(60_000);
    await h.until("down", () => /^ShowSteward can't reach StreamElements just now\./.test(h.adapter.state().problem ?? ""), 500);
    fake.draining = false;
    await h.until("back", () => h.adapter.state().status === "on", 1_000);
    fake.tip(channel, { name: "Back again" });
    await h.until("the tip", () => h.received.length === 1, 10);
  });

  it("opens the line again when nothing has been heard on it for longer than the gateway's 70 seconds", async () => {
    const { h, fake, channel } = await setup();
    await connect(h, channel.jwt);
    await h.until("both topics", () => fake.subscribes().length === 2, 10);
    const opened = fake.connections;
    await h.pass(60_000);
    expect(fake.connections).toBe(opened);
    fake.quiet = true;
    await h.until("a new line", () => fake.connections > opened, 1_000);
    fake.quiet = false;
    await h.until("subscribed again", () => fake.subscribes().length === 4 && h.adapter.state().status === "on", 10);
  });

  it("disconnects: the JWT leaves the secret store and the line closes", async () => {
    const { h, fake, channel } = await setup();
    await connect(h, channel.jwt);
    expect(await h.adapter.disconnect()).toEqual({ ok: true });
    expect(await h.secrets.get("donations.streamelements")).toBeNull();
    expect(h.adapter.state()).toMatchObject({ status: "off", account: "" });
    await h.until("the line closed", () => fake.open() === 0, 10);
    await h.close();
    await h.open();
    expect(h.adapter.state().status).toBe("off");
  });
});
