/** The running order over the real Core (decision record 55): made, started, moved on with a hotkey, kept over a restart, ended. OBS and Twitch are off. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type AppContract, type Show, type ShowsState } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { systemClock } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { ACTION_AGAIN } from "../shows/index.js";
import { createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

let dir: string;
const cleanup: (() => unknown)[] = [];
/** The whole Core goes by this, and the stand-ins too: the system's own clock and timers are pretend ones here. */
let time: PretendTime;
beforeEach(async () => {
  time = pretendTime();
  dir = await mkdtemp(join(tmpdir(), "showsteward-shows-"));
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
  cleanup.push(() => core.stop());
  expect(await time.during(core.start())).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(() => client.close());
  let state: ShowsState | null = null;
  client.subscribe("shows.state", (next) => void (state = next));
  /** Waits for the topic to say this. */
  const sees = (what: object) => time.sees(() => expect(state).toMatchObject(what));
  return { core, client, sees, now: () => state! };
}

const wins = async (client: IpcClient<AppContract>): Promise<number | undefined> =>
  (await client.request("counters.list", {})).counters.find((c) => c.name === "Wins")?.value;
/** The check may have something to say in a Core with no OBS and no Twitch: the streamer starts anyway. */
async function startShow({ client, sees, now }: Awaited<ReturnType<typeof open>>): Promise<void> {
  expect(await client.request("shows.start", { from: "dashboard" })).toMatchObject({ ok: true });
  await time.sees(() => expect(now().asking ?? now().running).not.toBeNull());
  const { asking } = now();
  if (asking) await client.request("shows.answer", { id: asking.id, answer: "yes" });
  await sees({ starting: false, asking: null, running: { busy: false } });
}

describe("the running order in the Core", () => {
  it("starts, moves on with a hotkey, is in the same part after a restart with nothing done twice, and ends", async () => {
    const first = await open();
    const { client } = first;
    const counter = await client.request("counters.create", { name: "Wins" });
    const made = await client.request("shows.create", { template: "chatting" });
    if (!made.ok) throw new Error(made.reason);
    const { show, rev } = made.state.shows[0]!;
    expect(show.parts.map((p) => p.name)).toEqual(["Starting soon", "Chat", "Ending"]);
    const add = (n: number) => ({ id: `th-00000${n}`, action: { type: "action" as const, action: "counter.add", params: { counter: counter.id } } });
    const switchScene = { id: "th-000009", action: { type: "action" as const, action: "obs.switch-scene", params: { scene: "Chat" } } };
    const things: Show = { ...show, parts: show.parts.map((p, i) => ({ ...p, things: i === 1 ? [switchScene, add(1)] : [add(i + 2)] })) };
    expect(await client.request("shows.save", { rev, show: things })).toMatchObject({ ok: true });

    await startShow(first);
    const [soon, chat, ending] = show.parts.map((p) => p.id);
    expect(first.now().running).toMatchObject({ show: show.id, part: soon });
    expect(await wins(client)).toBe(1);
    const row = (await client.request("hotkeys.get", {})).rows.find((r) => r.action === "shows.next");
    expect(row).toMatchObject({ label: "Next part", keys: null });
    await client.request("hotkeys.set", { id: row!.id, keys: "Ctrl+Alt+N" });
    await client.request("hotkeys.press", { keys: "Ctrl+Alt+N" });
    expect((await client.request("shows.get", {})).running).toMatchObject({ part: soon }); // In the same second as the start: one press.
    await time.advance(2_000);
    await client.request("hotkeys.press", { keys: "Ctrl+Alt+N" });
    // OBS is off here, so the scene can't change; the rest is done all the same.
    await first.sees({ running: { part: chat, been: [soon], busy: false, problems: [{ thing: "th-000009", title: "The scene didn't change." }] } });
    expect(await wins(client)).toBe(2);
    const lines = (await client.request("activity.get", {})).entries.map((e) => e.words.map((w) => w.text).join(""));
    expect(lines).toContain(`The show "${show.name}" started.`);
    expect(lines).toContain("The show moved on to Chat with a hotkey.");
    client.close();
    await first.core.stop();

    const second = await open();
    await second.sees({ picked: show.id, running: { part: chat, busy: false, problems: [{ thing: "th-000009" }] } });
    expect(await wins(second.client)).toBe(2);
    await second.client.request("shows.back", { from: "dashboard", in: chat! });
    await second.sees({ running: { part: soon, busy: false } });
    expect(await wins(second.client)).toBe(2);
    await second.client.request("shows.goTo", { from: "dashboard", in: soon!, to: ending! });
    await second.sees({ running: { part: ending, busy: false } });
    expect(await wins(second.client)).toBe(3);
    expect(await second.client.request("shows.next", { from: "dashboard", in: ending! })).toMatchObject({ ok: true, state: { running: null, asking: null } });
  });

  it("knows for every action a rule can hold whether a part does it again", async () => {
    const { client } = await open();
    const { actions } = await client.request("rules.catalogue", {});
    expect(actions.length).toBeGreaterThan(40);
    expect(actions.map((a) => a.name).filter((name) => !Object.hasOwn(ACTION_AGAIN, name))).toEqual([]);
  });
});
