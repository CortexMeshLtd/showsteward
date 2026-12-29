/** Decision 85 over the whole Core: what app/parts/features.ts takes as a page being in use, on a new copy and after things are set up. */
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, FEATURES, FEATURES_TO_START } from "@showsteward/protocol";
import { afterEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { patient, until } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createCore } from "./core.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

it("a new copy has a short menu and nothing in use; setting things up puts their pages in it, over a restart too; a copy not to set up has everything", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-features-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const open = async (dataRoot: string, setup = true) => {
    const core = createCore({ dataRoot, app: { version: "1.0.0-test" }, secrets: createMemorySecretStore(), overlayPort: 0, setup });
    expect(await core.start()).toBe("started");
    const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
    let closed = false;
    const close = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      client.close();
      await core.stop();
    };
    cleanup.push(close);
    return { client, close };
  };

  const first = await open(join(dir, "new"));
  const start = FEATURES.filter((id) => FEATURES_TO_START.includes(id));
  // Nothing a new copy comes with (its starter rules, its hotkeys, its queues) counts as in use.
  expect(await first.client.request("features.get", {})).toEqual({ shown: start, inUse: [] });
  expect(await first.client.request("setup.get", {})).toMatchObject({ status: "new", leftOut: ["donations"], next: "twitch" });
  // Nor is it anything a restore would replace (RESTORE-FIRST-RUN), until something is set up.
  await mkdir(join(dir, "backups"));
  await first.client.request("backups.setFolder", { path: join(dir, "backups") });
  await first.client.request("backups.runNow", {});
  await until(async () => expect((await first.client.request("backups.list", {})).files.length).toBe(1));
  const [backup] = (await first.client.request("backups.list", {})).files;
  const replaces = async (): Promise<boolean> => {
    const { token } = await first.client.request("backups.inspect", { name: backup!.name });
    return (await first.client.request("backups.preview", { token })).replacesHere;
  };
  expect(await replaces()).toBe(false);
  await first.client.request("counters.create", { name: "Deaths" });
  await first.client.request("wheels.create", { name: "What next" });
  const both = { shown: FEATURES.filter((id) => start.includes(id) || id === "counters" || id === "wheels"), inUse: ["counters", "wheels"] };
  await until(async () => expect(await first.client.request("features.get", {})).toEqual(both));
  expect(await replaces()).toBe(true);
  await first.close();

  const second = await open(join(dir, "new"));
  expect(await second.client.request("features.get", {})).toEqual(both);
  await second.close();

  const old = await open(join(dir, "old"), false);
  expect((await old.client.request("features.get", {})).shown).toEqual(FEATURES);
}, 60_000);
