import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type DonationsState } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createFakeRelay, kofiSample } from "../donations/testing.js";
import { createIpcClient } from "../ipc/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

const containing = (text: string): string => expect.stringContaining(text) as string;
const cleanup: (() => unknown)[] = [];
/** The whole Core goes by this, and the stand-ins too: the system's own clock and timers are pretend ones here. */
let time: PretendTime;
beforeEach(() => {
  time = pretendTime();
});
afterEach(async () => {
  time.restore();
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

it("a window makes the Ko-fi link, a donation reaches the rules, the Activity list and its own list, and no key or token is written to disk", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-donations-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const relay = await createFakeRelay();
  cleanup.push(() => relay.close());
  const secrets = createMemorySecretStore();
  const start = async () => {
    const core = createCore({
      dataRoot: dir,
      app: { version: "1.5.0-test" },
      secrets,
      twitchClientId: null,
      http: createFakeTwitch(createFakeTime().clock),
      connectWebSocket: () => {
        throw new Error("no live event connection in this test");
      },
      overlayPort: 0,
      relay: { fake: relay.url },
      relayTwitchToken: "streamer-1",
    });
    cleanup.push(() => core.stop());
    expect(await time.during(core.start())).toBe("started");
    const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
    cleanup.push(() => client.close());
    return { core, client };
  };
  const { core, client } = await start();
  let state: DonationsState | null = null;
  const areas: string[] = [];
  client.subscribe("donations.state", (next) => void (state = next));
  client.subscribe("settings.changed", ({ area }) => void areas.push(area));
  const kofi = (part: object) => time.sees(() => expect(state?.services[0]).toMatchObject(part));

  await kofi({ provider: "kofi", status: "off" });
  const made = await client.request("donations.kofiLink", {});
  if (!made.ok) throw new Error(made.message);
  await kofi({ status: "connecting", relay: "online" });
  await relay.fromKofi(made.link, kofiSample({ from_name: "Sam Sample", type: "Donation", amount: "4.50" }));
  await kofi({ status: "on", heardFrom: true, thisMonth: 1, last: { donorName: "Sam Sample" } });
  await time.sees(() => expect(relay.held()).toBe(0));
  // No overlay page is open in this test: after waiting 10 seconds for one, the list says nobody saw its alert.
  await kofi({ last: { outcome: "listed", reason: containing("no overlay page was open") } });
  const { events } = await client.request("donations.recent", { provider: "kofi", limit: 10 });
  expect(events).toMatchObject([
    { kind: "donation", donorName: "Sam Sample", amount: { value: 4.5, currency: "GBP" }, message: "Good luck with the stream!", test: false },
  ]);
  const id = events[0]?.id;
  await time.sees(async () => expect((await client.request("activity.get", {})).entries.map((e) => e.id)).toContain(id));

  // Play it again: the alert, and nothing in Activity or the counts.
  const lines = async () => (await client.request("activity.get", {})).entries.map((e) => e.id);
  const before = await lines();
  expect(await client.request("donations.replay", { id: id ?? "" })).toEqual({ ok: true });
  expect(await client.request("donations.test", { provider: "kofi" })).toEqual({ ok: true });
  await time.advance(5_000);
  expect((await lines()).filter((line) => !before.includes(line)).length).toBeLessThanOrEqual(1); // the test's own line
  expect((await client.request("donations.recent", { provider: "kofi", limit: 10 })).events).toEqual(events);
  // With the alert switched off, the list says why the next one only got a line.
  const alert = (await client.request("alerts.list", {})).alerts.find((a) => a.type === "donation");
  if (!alert) throw new Error("there is always a Donation alert");
  await client.request("alerts.setEnabled", { id: alert.id, enabled: false });
  const off = { ok: false, message: containing("alert is switched off.") };
  expect(await client.request("donations.test", { provider: "kofi" })).toMatchObject(off);
  expect(await client.request("donations.replay", { id: id ?? "" })).toMatchObject(off);
  await relay.fromKofi(made.link, kofiSample({ from_name: "Second" }));
  await kofi({ last: { donorName: "Second", outcome: "listed", reason: off.message } });

  await client.request("donations.set", { provider: "kofi", smallest: 2 });
  await kofi({ smallest: 2 });
  // Windows get the list when they ask for it, never every name with every donation.
  await client.request("settings.set", { area: "app", value: { clock: "12h" } });
  await time.sees(() => expect(areas).toContain("app"));
  expect(areas).not.toContain("donations");
  expect(areas).not.toContain("donation-log");
  const health = await client.request("diagnostics.getHealth", {});
  expect(JSON.stringify(health)).toContain("Connected to the relay.");
  expect(JSON.stringify(health)).not.toContain("Sam Sample");

  client.close();
  await time.during(core.stop());
  const again = await start();
  expect((await again.client.request("donations.recent", { provider: "kofi", limit: 10 })).events.at(-1)).toEqual(events[0]);
  expect(await again.client.request("donations.kofiLink", {})).toEqual(made);
  again.client.close();
  await again.core.stop();

  const kept = JSON.parse((await secrets.get("donations.kofi")) ?? "") as { install: { install: string; readKey: string; token: string } };
  let written = "";
  const withName: string[] = [];
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const text = await readFile(join(entry.parentPath, entry.name), "utf8");
    written += text;
    if (text.includes("Sam Sample") && entry.parentPath.includes("logs")) withName.push(entry.name);
  }
  expect(written).toContain("connected to the relay"); // the log was read too
  expect(withName).toEqual([]);
  for (const hidden of [made.link, kept.install.install, kept.install.readKey, kept.install.token, "jo.example@example.com"])
    expect(written.includes(hidden)).toBe(false);
});
