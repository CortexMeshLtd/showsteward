/**
 * Raiding out (D-11 to D-13) over the whole Core, with the fake Twitch and its EventSub: the joins app/core.ts makes.
 * The drawer's suggestions, a raid started through the app contract and shown on `raids.state`, Twitch's channel.raid
 * (from this channel) ending it as sent through the real event mapper and bus, favourites, and both kept over a restart.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type RaidsState } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { systemClock, systemSchedule } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeEventSub, createFakeRaids, createFakeTime, createFakeTwitch, type FakeRaidChannel } from "../twitch-fake/index.js";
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

const channel = (id: string, login: string, name: string, viewers: number | null, game = "Minecraft"): FakeRaidChannel => ({
  id,
  login,
  name,
  gameId: game === "Minecraft" ? "27471" : "33",
  game,
  language: "en",
  tags: ["Cozy"],
  labels: [],
  stream: viewers === null ? null : { viewers, title: `${name} live`, startedAt: new Date(Date.now() - 3_600_000).toISOString() },
});

it("suggestions, a raid that Twitch says went, and favourites and raids sent kept over a restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-raids-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const twitch = createFakeTwitch(systemClock);
  const fake = createFakeRaids(twitch, systemClock, {
    channels: [
      channel("1001", "comedymonkey", "ComedyMonkey", 128),
      channel("2001", "blockbybea", "BlockByBlockBea", 84),
      channel("3001", "tinkertilly", "TinkerTilly", 112),
      channel("4001", "lighthouselars", "LighthouseLars", 1204, "Celeste"),
    ],
    follows: ["2001"],
  });
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  const secrets = createMemorySecretStore();
  const open = async () => {
    const core = createCore({
      dataRoot: dir,
      app: { version: "1.5.0-test" },
      secrets,
      twitchClientId: twitch.clientId,
      http: twitch,
      connectWebSocket: events.connect,
      overlayPort: 0,
    });
    expect(await time.during(core.start())).toBe("started");
    const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
    const close = async (): Promise<void> => {
      client.close();
      await time.during(core.stop());
    };
    return { client, close };
  };

  const first = await open();
  cleanup.push(first.close);
  const { client } = first;
  const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["chat-read", "raids"] });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await time.sees(() =>
    expect(
      events
        .subscriptions()
        .filter((s) => s.type === "channel.raid")
        .map((s) => s.condition),
    ).toEqual(expect.arrayContaining([{ from_broadcaster_user_id: "1001" }])),
  );

  const lists = await client.request("raids.suggestions", {});
  if (!lists.ok) throw new Error(lists.reason);
  expect(lists.me).toEqual({ live: true, viewers: 128, game: "Minecraft", language: "en" });
  expect(lists.following.ok && lists.following.channels.map((c) => c.login)).toEqual(["blockbybea"]);
  expect(lists.similar.ok && lists.similar.channels.map((c) => c.login)).toEqual(["tinkertilly"]);
  const found = await client.request("raids.search", { query: "lighthouselars" });
  expect(found.ok && found.channels.map((c) => [c.login, c.viewers, c.exact])).toEqual([["lighthouselars", 1204, true]]);

  const heard: RaidsState[] = [];
  client.subscribe("raids.state", (state) => void heard.push(state));
  const before = Date.now();
  expect((await client.request("raids.start", { channel: "blockbybea" })).to).toEqual({ id: "2001", login: "blockbybea", name: "BlockByBlockBea" });
  const raid = (await client.request("raids.get", {})).raid;
  expect(raid?.to.login).toBe("blockbybea");
  expect(raid!.endsAt - raid!.startedAt).toBe(90_000);
  expect(raid!.startedAt).toBeGreaterThanOrEqual(before);
  await time.sees(() => expect(heard.some((s) => s.raid?.to.login === "blockbybea")).toBe(true));

  // Raid Now on Twitch: Twitch sends everyone and says so on EventSub.
  events.notify("channel.raid", fake.go()!);
  await time.sees(async () =>
    expect((await client.request("raids.get", {})).history).toMatchObject([{ to: { login: "blockbybea" }, viewers: 128, outcome: "sent", game: "Minecraft" }]),
  );
  expect((await client.request("raids.get", {})).raid).toBeNull();
  await expect(client.request("raids.cancel", {})).rejects.toThrow("There is no raid waiting to be cancelled.");

  await client.request("raids.favourite", { channel: { id: "3001", login: "tinkertilly", name: "TinkerTilly" }, on: true });
  const again = await client.request("raids.suggestions", {});
  expect(again.ok && again.favourites.ok && again.favourites.channels.map((c) => c.login)).toEqual(["tinkertilly"]);
  expect(again.ok && again.history.ok && again.history.channels.map((c) => c.login)).toEqual(["blockbybea"]);

  await first.close();
  cleanup.splice(cleanup.indexOf(first.close), 1);
  const second = await open();
  cleanup.push(second.close);
  await time.sees(async () => expect((await second.client.request("twitch.getAuth", {})).broadcaster.status).toBe("signed-in"));
  const kept = await second.client.request("raids.get", {});
  expect(kept.favourites.map((f) => f.login)).toEqual(["tinkertilly"]);
  expect(kept.history.map((h) => [h.to.login, h.outcome])).toEqual([["blockbybea", "sent"]]);
});
