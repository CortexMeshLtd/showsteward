import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type PlexState } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { createFakePlex } from "../plex/testing.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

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

it("a window signs in to Plex, chooses a server and its libraries, and signs out, and no token or address is written to disk", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-plex-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const fake = await createFakePlex();
  cleanup.push(() => fake.stop());
  const attic = await fake.addServer({ name: "Attic" });
  attic.addTracks("1", 4);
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
    plex: { fake: fake.url },
  });
  cleanup.push(() => core.stop());
  expect(await time.during(core.start())).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(() => client.close());
  let state: PlexState | null = null;
  client.subscribe("plex.state", (next) => void (state = next));
  const shows = (part: object) => time.sees(() => expect(state).toMatchObject(part));

  await shows({ account: { status: "signed-out" } });
  await client.request("plex.signIn", {});
  await shows({ account: { status: "awaiting-approval" } });
  fake.approve();
  await shows({ account: { status: "signed-in", name: "comedymonkey" }, servers: [{ name: "Attic", online: true, musicLibraries: 1 }] });
  const { servers } = await client.request("plex.get", {});
  expect(await client.request("plex.useServer", { id: servers?.[0]?.id ?? "" })).toEqual({ ok: true, message: null });
  await client.request("plex.setLibraries", { libraries: [{ key: "1", label: "listen-only" }] });
  await shows({ server: { connection: "connected" }, libraries: [{ included: true, tracks: 4, label: "listen-only", sync: { state: "synced" } }] });
  const said = JSON.stringify(state);
  await client.request("plex.signOut", {});
  await shows({ account: { status: "signed-out" }, server: null, libraries: [] });

  client.close();
  await time.during(core.stop());
  let written = said;
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) written += await readFile(join(entry.parentPath, entry.name), "utf8");
  }
  expect(written).toContain("Connected to the Plex server"); // the log was read too
  for (const hidden of [...fake.tokens, attic.machineId, fake.url]) expect(written.includes(hidden)).toBe(false);
});
