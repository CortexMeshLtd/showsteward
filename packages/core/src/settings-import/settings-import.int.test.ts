/**
 * Bringing settings across (decision record 39) through a real Core over IPC: a fake Firebot (its
 * local API on 127.0.0.1, only ever asked with GET), a Firebot Setup file and V1 settings file
 * written here (with secrets planted in V1's, which must never come out), then read, apply from the
 * Studio (a backup first) and take it all out again.
 */
import { createServer, type Server } from "node:http";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type AppContract } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCore, type Core } from "../app/index.js";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTwitch } from "../twitch-fake/index.js";

const SECRETS = ["oauth:planted-token-123", "planted-client-secret-456", "planted-kofi-token-789", "planted-epidemic-key"];

const SETUP = {
  name: "comedymonkey",
  components: {
    commands: [
      {
        trigger: "!lurk",
        type: "custom",
        active: true,
        effects: { list: [{ type: "firebot:chat", message: "$user is lurking, enjoy!" }] },
        restrictionData: { restrictions: [] },
        cooldown: { global: 10, user: 30 },
      },
      {
        trigger: "!commands",
        type: "custom",
        active: true,
        effects: { list: [{ type: "firebot:chat", message: "See the panels below" }] },
      },
      {
        trigger: "!vip",
        type: "custom",
        active: true,
        effects: { list: [{ type: "firebot:chat", message: "Hi $user" }] },
        restrictionData: { restrictions: [{ type: "firebot:permissions", mode: "roles", roleIds: ["custom-regulars"] }] },
      },
      { trigger: "!tts", type: "custom", active: true, effects: { list: [{ type: "firebot:tts", text: "$arg[all]" }] } },
    ],
    timers: [{ name: "Socials", active: true, interval: 1800, requiredChatLines: 0, effects: { list: [{ type: "firebot:chat", message: "Follow me!" }] } }],
    counters: [{ name: "Deaths", value: 340, minimum: 0 }],
    currencies: [{ id: "coins-id", name: "Coins", payout: 5, interval: 5 }],
    events: [
      { sourceId: "twitch", eventId: "follow", active: true, effects: { list: [{ type: "firebot:chat", message: "$username just followed!" }] } },
      { sourceId: "twitch", eventId: "viewer-arrived", active: true, effects: { list: [] } },
    ],
    viewerRoles: [{ id: "custom-regulars", name: "Regulars" }],
  },
};

const V1_CONFIG = {
  channel: "comedymonkey",
  clientId: "planted-client-id",
  clientSecret: SECRETS[1],
  token: SECRETS[0],
  kofi: { token: SECRETS[2] },
  epidemic: { key: SECRETS[3] },
  commands: {
    enabled: true,
    who: "everyone",
    cooldown: 20,
    userCooldown: 60,
    off: ["rip"],
    reminder: true,
    reminderText: "type !commands",
    reminderMinutes: 15,
  },
  kofiAnnounce: { enabled: true, minutes: 30, text: "Support me on Ko-fi", liveOnly: true, minChats: 5 },
  playSound: false,
};

let dir: string;
let time: PretendTime;
let core: Core;
let client: IpcClient<AppContract>;
let firebot: Server;
const firebotCalls: string[] = [];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-import-"));
  firebotCalls.length = 0;
  firebot = createServer((req, res) => {
    firebotCalls.push(`${req.method} ${req.url}`);
    const json = (body: unknown): void => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method !== "GET") return void res.writeHead(405).end();
    // As Firebot v5.67 answers (its v1-router.ts and viewers-api-controller.ts), not as its documentation says.
    if (req.url === "/api/v1/currency") return json({ "coins-id": { id: "coins-id", name: "Coins", payout: 5, interval: 5 } });
    if (req.url === "/api/v1/quotes")
      return json([
        { _id: 1, text: "Never again", originator: "Mossy", creator: "mod1", game: "Elden Ring", createdAt: "2026-01-02T10:00:00Z" },
        { _id: 17, text: "That was a feature", originator: "comedymonkey", creator: "mod2", game: "Minecraft", createdAt: "2026-03-04T10:00:00Z" },
      ]);
    if (req.url === "/api/v1/viewers/export")
      return json([
        { _id: "1001", username: "mossy", displayName: "Mossy", currency: { "coins-id": { id: "coins-id", name: "Coins", amount: 250 } } },
        { _id: "1002", username: "owl", displayName: "Owl", currency: { "coins-id": { id: "coins-id", name: "Coins", amount: 0 } } },
      ]);
    // Who is in each of the streamer's roles, by Twitch id (VIEW5-1).
    if (req.url === "/api/v1/customRoles")
      return json([{ id: "custom-regulars", name: "Regulars", viewers: [{ id: "1001", username: "mossy", displayName: "Mossy" }] }]);
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => firebot.listen(0, "127.0.0.1", resolve));
  const port = (firebot.address() as { port: number }).port;
  await writeFile(join(dir, "comedymonkey.firebotsetup"), JSON.stringify(SETUP));
  await writeFile(join(dir, "config.json"), JSON.stringify(V1_CONFIG));
  time = pretendTime();
  core = createCore({
    dataRoot: join(dir, "data"),
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(time.clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
    settingsImport: { firebotUrl: `http://127.0.0.1:${port}/api/v1`, v1ConfigFile: join(dir, "config.json") },
  });
  expect(await time.during(core.start())).toBe("started");
  client = time.driven(createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient }));
});

afterEach(async () => {
  time.restore();
  client.close();
  await core.stop();
  await new Promise<void>((resolve) => firebot.close(() => resolve()));
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe("Bringing settings across", () => {
  it("reads Firebot's Setup file and local API, brings it in from the Studio with a backup, and takes it all out again", async () => {
    const found = await client.request("settingsImport.detect", {});
    expect(found).toMatchObject({ firebotOpen: true, v1: { found: true } });

    const preview = await client.request("settingsImport.read", {
      source: "firebot",
      setupFile: join(dir, "comedymonkey.firebotsetup"),
      quotes: "firebot",
      quotesFile: null,
      points: true,
    });
    expect(preview.problems).toEqual([]);
    const row = (name: string) => preview.rows.find((r) => r.name === name);
    expect(row("!lurk")?.status).toBe("changed");
    expect(row("!lurk")?.why).toContain("$user becomes {user}");
    expect(row("!vip")?.status).toBe("changed");
    // Firebot's Regulars comes across as one of the streamer's roles (decision record 63): Mods, or anyone with it.
    expect(row("!vip")?.why).toContain("Who can use it becomes Mods, or anyone with Regulars");
    expect(row("Regulars")).toMatchObject({ kind: "roles", status: "changed", theirs: "Used by !vip" });
    expect(row("Regulars")?.why).toContain("with the 1 person in it in Firebot");
    expect(preview.widened).toEqual([]);
    expect(row("!tts")?.status).toBe("changed");
    expect(row("2 quotes")?.status).toBe("same");
    // The built-in !commands clashes: it starts on Keep both with a free name.
    expect(preview.clashes).toEqual([expect.objectContaining({ name: "!commands", builtIn: true, start: "keep-both", newName: "!commands2" })]);
    expect(preview.alerts.map((a) => [a.theirs, a.targets, a.words])).toEqual([
      ["Follow", ["follow"], "{user} just followed!"],
      ["Viewer arrived", [], null],
    ]);

    const before = (await client.request("commands.list", {})).commands.length;
    const done = await client.request("settingsImport.apply", { session: preview.session, choices: [], alerts: [], from: "studio" });
    expect(done.backup).toBe(true);
    expect(done.lines.map((l) => l.title)).toEqual(["4 commands", "1 timed message", "1 counter", "2 quotes", "Coins for 1 viewer", "1 role", "1 alert"]);
    expect(done.leftBehind.map((l) => l.name)).toEqual(expect.arrayContaining(["Viewer arrived alert"]));
    expect(done.leftBehind.map((l) => l.name)).not.toContain("!tts");
    // No Twitch channel signed in here: who is in it waits for one (VIEW5-1).
    expect(done.leftBehind.map((l) => l.name)).toContain("Who is in Regulars");
    // Firebot's !tts came in with a Read aloud step that reads what the viewer typed.
    const tts = (await client.request("commands.list", {})).commands.find((c) => c.name === "tts");
    expect(tts?.readAloud).toMatchObject({ read: "message" });
    const backups = await readdir(join(dir, "data", "settings", "backups"));
    expect(backups.some((name) => name.includes("pre-import"))).toBe(true);

    const commands = (await client.request("commands.list", {})).commands;
    expect(commands.length).toBe(before + 4);
    const lurk = commands.find((c) => c.name === "lurk");
    expect(lurk).toMatchObject({ reply: "{user} is lurking, enjoy!", cooldownSeconds: 10, userCooldownSeconds: 30 });
    expect(commands.find((c) => c.name === "vip")).toMatchObject({ permission: "moderators", roles: [expect.stringMatching(/^r-/)] });
    expect(commands.find((c) => c.name === "commands2")?.reply).toBe("See the panels below");
    expect((await client.request("counters.list", {})).counters.map((c) => [c.name, c.value])).toContainEqual(["Deaths", 340]);
    expect((await client.request("settingsImport.last", {})).last?.canUndo).toBe(true);

    const undone = await client.request("settingsImport.undo", {});
    expect(undone.removed).toBeGreaterThan(0);
    expect((await client.request("commands.list", {})).commands.length).toBe(before);
    expect((await client.request("counters.list", {})).counters.some((c) => c.name === "Deaths")).toBe(false);
    expect((await client.request("settingsImport.last", {})).last?.canUndo).toBe(false);
    await expect(client.request("settingsImport.undo", {})).rejects.toThrow(/nothing to take out/);

    // Firebot was only ever read.
    expect(firebotCalls.length).toBeGreaterThan(0);
    expect(firebotCalls.every((c) => c.startsWith("GET /api/v1/"))).toBe(true);
  });

  it("reads only the allowed parts of V1's file: no token, key or secret ever comes out", async () => {
    const preview = await client.request("settingsImport.read", {
      source: "v1",
      file: null,
      parts: { commands: true, alerts: false, messages: true, places: false },
    });
    expect(preview.problems).toEqual([]);
    expect(preview.rows.filter((r) => r.kind === "command")).toHaveLength(20);
    expect(preview.rows.find((r) => r.name === "Reminder")?.theirs).toContain("type !commands");
    const done = await client.request("settingsImport.apply", { session: preview.session, choices: [], alerts: [], from: "wizard" });
    expect(done.backup).toBe(false);
    const list = await client.request("settingsImport.listText", {});
    const commands = (await client.request("commands.list", {})).commands;
    // V1's program isn't on this computer, so its videos weren't found: the commands arrive switched off, with no animation.
    expect(commands.filter((c) => c.name === "party" || c.name === "rip").every((c) => !c.enabled && c.animation === null)).toBe(true);
    const everything = JSON.stringify([preview, done, list, commands]);
    for (const secret of SECRETS) expect(everything).not.toContain(secret);
  });

  it("refuses a stale session and says when V1's file isn't there", async () => {
    await expect(client.request("settingsImport.apply", { session: "nope", choices: [], alerts: [], from: "wizard" })).rejects.toThrow(
      /Read the settings again/,
    );
    const missing = await client.request("settingsImport.read", {
      source: "v1",
      file: join(dir, "moved.json"),
      parts: { commands: true, alerts: false, messages: false, places: false },
    });
    expect(missing.problems).toEqual([{ part: "v1", code: "unreadable", fileName: "moved.json" }]);
  });
});
