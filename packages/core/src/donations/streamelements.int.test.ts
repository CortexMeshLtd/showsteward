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
});
