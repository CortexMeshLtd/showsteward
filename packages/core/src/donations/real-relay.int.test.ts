/**
 * Donations against the real relay (apps/relay), run on this computer by Cloudflare's own runtime. Every other test, and every
 * scenario, has a stand-in for it: these show that the app and the relay still say the same. Nothing goes online, and the
 * messages and the services are pretend.
 */
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { silentLogger, systemClock as clock, systemSchedule as schedule } from "../ports/index.js";
import { until } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createSettings } from "../settings/index.js";
import { donationLogArea, donationsArea } from "./area.js";
import { createCharityHarness } from "./charity-harness.js";
import { createFakePatreon, type FakePatreon } from "./fake-patreon.js";
import { kofiSample } from "./fake-relay.js";
import { createFakeStreamlabs, type FakeStreamlabs } from "./fake-streamlabs.js";
import { newDisk, startWorld } from "./harness.js";
import { createKofi, type Kofi } from "./kofi.js";
import { createPatreon } from "./patreon.js";
import { createStreamlabs } from "./streamlabs.js";
import { createSupporters, supportersArea } from "./supporters.js";

interface At {
  url: string;
  clientId: string;
}
interface LocalRelay {
  url: string;
  port: number;
  look(install: string): Promise<{ held: unknown[] }>;
  stop(): Promise<void>;
}
interface RelayLocal {
  startLocalRelay(options: Record<string, unknown>): Promise<LocalRelay>;
  startTwitchVoucher(): Promise<At & { close(): Promise<void> }>;
}
/** Loaded by path, so the Core's own build doesn't take in the relay's (it has its own tsconfig and Cloudflare's types). */
const RELAY_LOCAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../apps/relay/src/local/index.ts");
/** What it holds is kept here, so that it still has it when it comes back. */
const dataDir = path.join(os.tmpdir(), `showsteward-relay-${randomUUID()}`);

let relay: LocalRelay;
let again: () => Promise<LocalRelay>;
let streamlabs: FakeStreamlabs;
let patreon: FakePatreon;
const last: (() => Promise<unknown>)[] = [];
beforeAll(async () => {
  const local = (await import(/* @vite-ignore */ RELAY_LOCAL)) as RelayLocal;
  const twitch = await local.startTwitchVoucher();
  streamlabs = await createFakeStreamlabs();
  patreon = await createFakePatreon();
  const at = ({ url, clientId, clientSecret }: At & { clientSecret: string }) => ({ url, clientId, clientSecret });
  const options = { twitch: { url: twitch.url, clientId: twitch.clientId }, streamlabs: at(streamlabs), patreon: at(patreon), dataDir };
  relay = await local.startLocalRelay(options);
  again = () => local.startLocalRelay({ ...options, port: relay.port });
  last.push(
    () => rm(dataDir, { recursive: true, force: true, maxRetries: 5 }),
    () => twitch.close(),
    () => streamlabs.stop(),
    () => patreon.stop(),
  );
}, 60_000);
afterAll(async () => {
  await relay.stop();
  for (const done of last.reverse()) await done();
});
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

const twitchToken = (): Promise<string> => Promise.resolve("streamer-1001");
const post = async (link: string, change: Record<string, unknown> = {}): Promise<number> =>
  (await fetch(link, { method: "POST", body: new URLSearchParams({ data: JSON.stringify(kofiSample(change)) }) })).status;

it("Ko-fi: a donation comes in and the relay deletes it, one made while it was away comes once it is back, and disconnecting ends the link", async () => {
  let kofi!: Kofi;
  const world = await startWorld({
    adapters: (settings) => [
      (kofi = createKofi({
        secrets: createMemorySecretStore(),
        settings,
        registerSecret: () => undefined,
        relay: { fake: relay.url },
        twitchToken,
        clock,
        schedule,
        logger: silentLogger,
      })),
    ],
    clock,
    schedule,
    logger: silentLogger,
    fs: newDisk(),
  });
  cleanup.push(() => world.stop());
  const card = () => {
    const [service] = world.donations.state().services;
    if (service?.provider !== "kofi") throw new Error("Ko-fi comes first");
    return service;
  };
  const names = () => world.published.map(({ event }) => (event.payload as { donorName: string }).donorName);

  const made = await kofi.handlers["donations.kofiLink"]({});
  if (!made.ok) throw new Error(made.message);
  expect(made.link.startsWith(`${relay.url}/k/`)).toBe(true);
  await until(() => expect(card()).toMatchObject({ status: "connecting", relay: "online" }));
  expect(await post(made.link, { from_name: "Marlow Finch" })).toBe(200);
  await until(() => expect(names()).toEqual(["Marlow Finch"]));
  // What the app has kept, the relay has deleted.
  const install = made.link.split("/k/")[1]!.split(".")[0]!;
  await until(async () => expect((await relay.look(install)).held).toEqual([]));

  await relay.stop();
  await until(() => expect(card().relay).toBe("offline"));
  relay = await again();
  expect(await post(made.link, { from_name: "Patient Pat" })).toBe(200);
  await world.donations.handlers["donations.retry"]({ provider: "kofi" });
  await until(() => expect(names()).toEqual(["Marlow Finch", "Patient Pat"]));
  await until(() => expect(card()).toMatchObject({ status: "on", relay: "online", problem: null }));

  expect(await world.donations.handlers["donations.disconnect"]({ provider: "kofi" })).toEqual({ ok: true });
  await until(async () => expect(await post(made.link)).toBe(404));
});

it("Streamlabs: the sign-in goes there and back through the relay, and its tips come in", async () => {
  const h = await createCharityHarness((deps) =>
    createStreamlabs({ ...deps, clock, schedule, mode: { fake: streamlabs.url }, relay: relay.url, relayReady: true }),
  );
  cleanup.push(() => h.close());
  const started = await h.adapter.handlers["donations.streamlabsSignIn"]({});
  if (!started.ok) throw new Error(started.message);
  expect(started.url.startsWith(`${relay.url}/oauth/streamlabs/start?`)).toBe(true);
  expect(await (await fetch(started.url)).text()).toContain("You&#39;re signed in to Streamlabs");
  await until(() => expect(h.adapter.state()).toMatchObject({ status: "on", account: "ComedyMonkey" }));
  await until(() => expect(streamlabs.sockets()).toBe(1));
  streamlabs.tip({ name: "Marlow Finch" });
  await until(() => expect(h.received.map(({ donorName }) => donorName)).toEqual(["Marlow Finch"]));
});

it("Patreon: the sign-in goes through the relay, and so does what Patreon sends to the link it was given", async () => {
  const settings = createSettings({ root: "/data", clock, logger: silentLogger, areas: [donationsArea, donationLogArea, supportersArea], fs: newDisk() });
  await settings.open();
  const roles = {
    list: () => [],
    create: () => Promise.resolve({ ok: false }),
    give: () => Promise.resolve({ ok: true }),
    take: () => Promise.resolve({ ok: true }),
  };
  const service = createPatreon({
    settings,
    secrets: createMemorySecretStore(),
    registerSecret: () => undefined,
    supporters: createSupporters({ settings, roles: roles as never, logger: silentLogger, newId: randomUUID }),
    publish: () => undefined,
    relayReady: true,
    mode: { fake: patreon.url },
    relay: { fake: relay.url },
    relayUrl: relay.url,
    twitchToken,
    currency: () => "GBP",
    clock,
    schedule,
    logger: silentLogger,
    newId: randomUUID,
  });
  const names: (string | null)[] = [];
  await service.start({ receive: ({ donorName }) => Promise.resolve(void names.push(donorName)), changed: () => undefined });
  cleanup.push(() => Promise.resolve(service.stop()));
  const started = await service.signIn();
  if (!started.ok) throw new Error(started.message);
  expect(await (await fetch(started.url)).text()).toContain("You&#39;re signed in to Patreon");
  await until(() => expect(service.state()).toMatchObject({ status: "on", relay: "online" }));
  const tierId = patreon.tiers[0]!.id;
  expect(await patreon.send("members:pledge:create", { id: "member-1", name: "Marlow Finch", tierId })).toBe(200);
  await until(() => expect(names).toEqual(["Marlow Finch"]));
});
