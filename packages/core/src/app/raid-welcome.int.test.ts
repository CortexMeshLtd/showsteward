/** Raid welcome over the real Core (decision record 58): its settings, kept over a restart, and "Welcome the last raid" as the hotkey and deck run it. OBS and Twitch are off. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, RAID_WELCOME_DEFAULTS } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { systemClock } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

let dir: string;
const cleanup: (() => unknown)[] = [];
/** The whole Core goes by this, and the stand-ins too: the system's own clock and timers are pretend ones here. */
let time: PretendTime;
beforeEach(async () => {
  time = pretendTime();
  dir = await mkdtemp(join(tmpdir(), "showsteward-raid-"));
});
afterEach(async () => {
  time.restore();
  for (const undo of cleanup.splice(0).reverse()) await undo();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function open() {
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(systemClock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
  });
  expect(await time.during(core.start())).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  const close = async (): Promise<void> => {
    client.close();
    await time.during(core.stop());
  };
  cleanup.push(close);
  return { client, close };
}

describe("raid welcome in the Core", () => {
  it("starts as S-43 has it, keeps what is changed over a restart, and says when there is no raid to welcome", async () => {
    const first = await open();
    const state = await first.client.request("raidWelcome.get", {});
    expect(state).toMatchObject({ settings: RAID_WELCOME_DEFAULTS, clips: { offered: false }, offers: [], run: null });

    const changed = { ...RAID_WELCOME_DEFAULTS, shoutout: false, chatMinutes: 15, helloText: "Hello {raider}!" };
    expect((await first.client.request("raidWelcome.saveSettings", { settings: changed })).settings).toEqual(changed);
    await expect(first.client.request("raidWelcome.saveSettings", { settings: { ...changed, chatMinutes: 0 } })).rejects.toThrow();

    expect(await first.client.request("remote.run", { action: "twitch.welcome-raid" })).toEqual({ ok: false, reason: "No raid is waiting to be welcomed." });
    expect(await first.client.request("raidWelcome.prepare", { eventId: "nothing-like-it" })).toEqual({
      ok: false,
      reason: "This raid's button has gone: it stays for 10 minutes.",
    });
    expect(await first.client.request("raidWelcome.addSource", {})).toEqual({ ok: false, reason: "Clips aren't in ShowSteward yet." });

    await first.close();
    cleanup.splice(0);
    const second = await open();
    expect((await second.client.request("raidWelcome.get", {})).settings).toEqual(changed);
  });

  it("a rehearsal's raid has Welcome them, and the hotkey welcomes it with nothing sent; it goes when the rehearsal ends (REH4-5)", async () => {
    const { client } = await open();
    expect(await client.request("rehearsal.start", { show: null, busy: "quiet" })).toMatchObject({ ok: true });
    expect(await client.request("rehearsal.make", { what: "raid" })).toMatchObject({ ok: true });
    await time.settle();
    const offered = (await client.request("raidWelcome.get", {})).offers;
    expect(offered).toHaveLength(1);
    expect(offered[0]!.raider.id).toMatch(/^rehearsal-\d+$/);
    expect(await client.request("remote.run", { action: "twitch.welcome-raid" })).toEqual({ ok: true, done: `Welcoming ${offered[0]!.raider.name}` });
    await time.settle();
    const run = (await client.request("raidWelcome.get", {})).run;
    // Chat modes aren't known without Twitch, so Let everyone chat isn't ticked.
    expect(run?.steps.map((s) => [s.kind, s.detail])).toEqual([
      ["shoutout", "Rehearsal: nothing went to Twitch."],
      ["hello", "Rehearsal: nothing went to Twitch."],
    ]);
    expect(await client.request("rehearsal.end", {})).toMatchObject({ ok: true });
    await time.settle();
    expect(await client.request("raidWelcome.get", {})).toMatchObject({ offers: [], run: null });
  });
});
