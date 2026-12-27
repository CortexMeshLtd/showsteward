import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type DonationsState } from "@showsteward/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { createFakeDonorDrive, createFakeTiltify } from "../donations/testing.js";
import { createIpcClient } from "../ipc/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

it("a window connects Tiltify and DonorDrive, a donation reaches Activity, and no token or code is written to disk", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-charity-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const tiltify = await createFakeTiltify();
  cleanup.push(() => tiltify.stop());
  const donordrive = await createFakeDonorDrive();
  cleanup.push(() => donordrive.stop());
  const cats = tiltify.addCampaign({ name: "Cats in hats", goal: "100.00" });
  donordrive.addPage({ displayName: "Playing for kids", id: 5, raisedBefore: 40 });
  const { clock } = createFakeTime();
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
    tiltify: { fake: tiltify.url },
    donordrive: { fake: donordrive.url },
  });
  cleanup.push(() => core.stop());
  expect(await core.start()).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  cleanup.push(() => client.close());
  let state: DonationsState | null = null;
  client.subscribe("donations.state", (next) => void (state = next));
  const shows = (provider: string, part: object) =>
    vi.waitFor(() => expect(state?.services.find((s) => s.provider === provider)).toMatchObject(part), { timeout: 20_000, interval: 50 });

  await shows("tiltify", { status: "off" });
  const started = await client.request("donations.tiltifySignIn", {});
  if (!started.ok) throw new Error(started.message);
  expect(await (await fetch(started.url)).text()).toContain("signed in to Tiltify");
  await shows("tiltify", { status: "connecting", account: "comedymonkey", campaigns: [{ name: "Cats in hats" }] });
  expect(await client.request("donations.tiltifyCampaign", { id: cats.id })).toEqual({ ok: true });
  await shows("tiltify", { status: "on", campaign: { raised: { value: 0 }, goal: { value: 100 } } });
  expect(await client.request("donations.donorDriveConnect", { address: "https://give.site.org/participant/5" })).toEqual({ ok: true });
  await shows("donordrive", { status: "on", account: "Playing for kids", campaign: { raised: { value: 40, currency: "GBP" } } });

  tiltify.donate(cats, { name: "Mossy Owl", amount: "12.50", message: "For the cats" });
  await client.request("donations.retry", { provider: "tiltify" });
  await shows("tiltify", { campaign: { raised: { value: 12.5 } } });
  await vi.waitFor(async () => expect(JSON.stringify(await client.request("activity.get", {}))).toContain("Mossy Owl"), { timeout: 10_000 });
  const said = JSON.stringify(state);
  expect(await client.request("donations.disconnect", { provider: "tiltify" })).toEqual({ ok: true });
  await shows("tiltify", { status: "off", account: "", campaign: null });

  client.close();
  await core.stop();
  let written = said;
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) written += await readFile(join(entry.parentPath, entry.name), "utf8");
  }
  expect(written).toContain("Playing for kids"); // the settings were read too
  for (const hidden of tiltify.secrets) expect(written.includes(hidden)).toBe(false);
}, 60_000);

it("a service that is Coming soon is listed as such, and its sign-in is refused without opening anything (decision 65)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-soon-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const { clock } = createFakeTime();
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
  });
  cleanup.push(() => core.stop());
  expect(await core.start()).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  cleanup.push(() => client.close());
  const state = await client.request("donations.get", {});
  expect(state.comingSoon).toEqual(["streamlabs", "patreon", "fourthwall"]);
  expect(await client.request("donations.streamlabsSignIn", {})).toEqual({ ok: false, message: "Streamlabs is coming soon. It can't be connected yet." });
  // Decision record 65: Patreon and Fourthwall the same, until SERVICE_READY says they are finished.
  expect(await client.request("donations.signIn", { provider: "patreon" })).toEqual({
    ok: false,
    message: "Patreon is coming soon. It can't be connected yet.",
  });
  expect(await client.request("donations.signIn", { provider: "fourthwall" })).toEqual({
    ok: false,
    message: "Fourthwall is coming soon. It can't be connected yet.",
  });
  expect((await client.request("donations.get", {})).services.find((s) => s.provider === "streamlabs")?.status).toBe("off");
}, 60_000);
