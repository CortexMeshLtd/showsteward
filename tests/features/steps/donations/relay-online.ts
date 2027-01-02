/** The relay as Cloudflare runs it (apps/relay/src/local): what a service that sends to my link is answered. Nothing here goes online. */
import { createECDH } from "node:crypto";
import { expect } from "vitest";
import { startLocalRelay, startTwitchVoucher, type LocalRelay } from "../../../../apps/relay/src/local/index.js";
import { envelope, payment } from "../../run/bmac-site.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

interface Online {
  relay: LocalRelay;
  install: string;
  link: string;
  /** What it answered to each, and how many messages it held then. */
  said: Record<string, string>[];
}
const online = new WeakMap<World, Online>();
Given("the relay runs as it does online, and I have a Buy Me a Coffee link", async (world: World) => {
  const twitch = await startTwitchVoucher();
  world.after(() => twitch.close());
  const relay = await startLocalRelay({ twitch: { url: twitch.url, clientId: twitch.clientId } });
  world.after(() => relay.stop());
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  const made = await fetch(`${relay.url}/v1/installs`, {
    method: "POST",
    headers: { authorization: "Twitch streamer-1" },
    body: JSON.stringify({ publicKey: keys.getPublicKey("base64url"), service: "bmac" }),
  });
  expect(made.status).toBe(201);
  online.set(world, { relay, said: [], ...((await made.json()) as { install: string; link: string }) });
});

const { data } = payment({ buys: { kind: "donation" }, name: "Mossy Owl", money: { value: 5, currency: "GBP" } });
const sent = (change: Record<string, unknown> = {}, live = true): string =>
  JSON.stringify(envelope("donation.created", { ...data, ...change }, Date.now(), { live }));
const ANSWERS: Record<number, string> = { 200: "thank you", 404: "nothing here" };
const SENDS: Record<string, () => string> = {
  "a donation": () => sent(),
  "the same donation again": () => sent(),
  "its own test": () => sent({}, false),
  "its own test again": () => sent({}, false),
  "a donation with no amount": () => sent({ amount: undefined }),
  "a message that isn't Buy Me a Coffee's": () => "hello=there",
  "a message that is too long to read": () => "x".repeat(100_000),
};
When("these come to the relay, in this order:", async (world: World, { rows }: Under) => {
  const { relay, install, link, said } = online.get(world)!;
  for (const { what, to } of rows) {
    const makes = SENDS[what!];
    if (!makes) throw new Error(`Say what "${what}" is, in steps/donations/relay-online.ts. There are: ${Object.keys(SENDS).join(" · ")}`);
    const at = to === "my link" ? link : link.replace(/\/k\/([^.]+)\.[^/]+/, `/k/$1.${"A".repeat(43)}`);
    const { status } = await fetch(at, { method: "POST", body: makes() });
    const { held } = await relay.look(install);
    said.push({ what: what!, answer: ANSWERS[status] ?? String(status), messages: String(held.length) });
  }
});
Then("the relay answered, and held after each:", (world: World, { rows }: Under) => expect(online.get(world)!.said).toEqual(rows));
