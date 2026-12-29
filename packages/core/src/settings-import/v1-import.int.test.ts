/**
 * Bringing Intermission V1's whole set-up across (decision record 59) through a real Core over IPC,
 * with the fake OBS behind a real WebSocket on a free port (never OBS's 4455) and a made-up V1: its
 * settings file, and its program folder with an app archive holding tiny made-up command videos.
 * Nothing of V1's own is read or copied.
 *
 * An import made before the videos could come (its commands off with no animation, !hype kept as
 * !hype2 beside the streamer's own) is updated in place; then the theme with its alerts' animations, the layouts
 * where V1's pages were, the overlay in those scenes, V1's sources hidden, and Take it all out again.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type AppContract, type OverlayLayoutsState } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { createCore, type Core } from "../app/index.js";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createFakeObs, type FakeObs, type FakeScene } from "../obs/testing.js";
import { DEFAULT_OVERLAY_SETTINGS, FORMER_OVERLAY_SETTINGS } from "../overlay/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTwitch } from "../twitch-fake/index.js";
import { madeUpV1Videos, makeAsar } from "./fixtures.js";

const V1_CONFIG = {
  channel: "comedymonkey",
  token: "oauth:planted-token-123",
  commands: { enabled: true, who: "everyone", cooldown: 20, userCooldown: 60, off: ["rip"], reminder: true, reminderText: "type !commands" },
  kofiAnnounce: { enabled: true, minutes: 30, text: "Support me on Ko-fi", liveOnly: true, minChats: 5 },
  playSound: true,
};
const V1_SOURCES = ["V1 Events", "V1 Commands", "V1 Chat"];
const OVERLAY = "ShowSteward Overlay";

let dir: string;
let core: Core;
let client: IpcClient<AppContract>;
let fake: FakeObs;
let server: WebSocketServer;
let time: PretendTime;
let started: boolean;
/** What OBS says while a test keeps it waiting for its answers. */
let kept: (() => void)[] | null;

/** V1's pages in OBS: Gameplay and Gameplay 2 with the same three in the same places, Be right back with V1's events only. */
function v1Scenes(): void {
  const input = (name: string, page: string, width: number, height: number): string => {
    const uuid = `v1-${page}`;
    fake.inputs.push({ name, uuid, kind: "browser_source", muted: false, active: true, settings: { url: `http://127.0.0.1:4777/${page}`, width, height } });
    return uuid;
  };
  const uuids: Record<string, string> = {
    "V1 Events": input("V1 Events", "events", 1920, 1080),
    "V1 Commands": input("V1 Commands", "commands", 1920, 1080),
    "V1 Chat": input("V1 Chat", "chat", 400, 700),
  };
  const scene = (name: string, items: [string, number, number, number, number][]): FakeScene => {
    const made: FakeScene = { name, uuid: `scene-${name.toLowerCase().replace(/\W+/g, "-")}`, items: [] };
    for (const [source, x, y, width, height] of items)
      made.items.push({
        sceneItemId: made.items.length + 1,
        sourceName: source,
        sourceUuid: uuids[source]!,
        enabled: true,
        transform: {
          positionX: x,
          positionY: y,
          scaleX: 1,
          scaleY: 1,
          sourceWidth: width,
          sourceHeight: height,
          alignment: 5,
          rotation: 0,
          boundsType: "OBS_BOUNDS_NONE",
        },
      });
    fake.scenes.push(made);
    return made;
  };
  const gameplay: [string, number, number, number, number][] = [
    ["V1 Events", 0, 0, 1920, 1080],
    ["V1 Commands", 0, 0, 1920, 1080],
    ["V1 Chat", 1500, 300, 400, 700],
  ];
  scene("Gameplay", gameplay);
  scene("Gameplay 2", gameplay);
  scene("Be right back", [["V1 Events", 0, 0, 1920, 1080]]);
}

const v1Shown = (): boolean[] => fake.scenes.flatMap((s) => s.items.filter((i) => V1_SOURCES.includes(i.sourceName)).map((i) => i.enabled));
const V1_SCENES = ["Gameplay", "Gameplay 2", "Be right back"];
/** V1's scenes holding the overlay: the one source from before, or a layout's own (decision 61). */
const withOverlay = (): string[] =>
  fake.scenes
    .filter((s) => V1_SCENES.includes(s.name) && s.items.some((i) => i.sourceName === OVERLAY || i.sourceName.startsWith(`${OVERLAY}: `)))
    .map((s) => s.name);

/**
 * The overlay the streamer has when they bring V1 across, chosen by each test, never left to timing. A Core
 * started on a data folder with other settings and no overlay file takes it for an install from before and
 * keeps the one shared source until the swap; with no such source in OBS it moves on to a source for each
 * layout half a second after OBS connects. An import made in that half second took the old path, and one made
 * after it (a busy computer) the new one, so the take-out's words depended on how quick the computer was.
 *
 * - "new install": a source for each layout from the start, as on a computer that never had V2 before.
 * - "from before": the one "ShowSteward Overlay" source, already in OBS in a scene of its own, so it stays.
 */
type OverlayKind = "new install" | "from before";

async function startCore(overlay: OverlayKind = "new install"): Promise<void> {
  const settings = overlay === "new install" ? DEFAULT_OVERLAY_SETTINGS : FORMER_OVERLAY_SETTINGS;
  await writeFile(join(dir, "data", "settings", "overlay-layout.json"), `${JSON.stringify({ schemaVersion: 4, data: settings })}\n`);
  if (overlay === "from before") {
    // Its address is checked by its path, whatever the port (layout-sources.ts), and put right once the overlay server has one.
    fake.inputs.push({
      name: OVERLAY,
      uuid: "old-overlay",
      kind: "browser_source",
      muted: false,
      active: true,
      settings: { url: "http://127.0.0.1:4777/overlay/", width: 1920, height: 1080 },
    });
    const transform = { ...fake.scenes.find((s) => s.name === "Gameplay")!.items[0]!.transform };
    const item = { sceneItemId: 1, sourceName: OVERLAY, sourceUuid: "old-overlay", enabled: true, transform };
    fake.scenes.push({ name: "Starting soon", uuid: "scene-starting-soon", items: [item] });
  }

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
    overlayPageDir: join(dir, "page"),
    obs: true,
    settingsImport: { firebotUrl: null, v1ConfigFile: join(dir, "config.json"), v1ProgramDir: join(dir, "Intermission") },
  });
  expect(await time.during(core.start())).toBe("started");
  started = true;
  client = time.driven(createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient }));
  // Once OBS has been read: an install from before has found its old source, and offers the swap (S-O22) in place of moving on.
  const ready = (s: OverlayLayoutsState): boolean => s.obsOpen && (overlay === "new install" || s.swap !== null);
  await time.sees(async () => expect(ready(await client.request("overlayLayouts.get", {}))).toBe(true));
  expect((await client.request("overlayLayouts.get", {})).perLayout).toBe(overlay === "new install");
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-v1-import-"));
  await writeFile(join(dir, "config.json"), JSON.stringify(V1_CONFIG));
  await mkdir(join(dir, "Intermission", "resources"), { recursive: true });
  await writeFile(join(dir, "Intermission", "resources", "app.asar"), makeAsar(madeUpV1Videos(["party", "rip", "hype", "dance"])));
  await mkdir(join(dir, "empty"), { recursive: true });
  // A stand-in overlay page, so OBS has an address to show.
  await mkdir(join(dir, "page"), { recursive: true });
  await writeFile(join(dir, "page", "index.html"), "<!doctype html><title>Overlay</title>");

  fake = createFakeObs();
  fake.password = null;
  server = new WebSocketServer({ host: "127.0.0.1", port: 0, perMessageDeflate: false });
  await new Promise<void>((resolve) => server.on("listening", () => resolve()));
  const port = (server.address() as AddressInfo).port;
  fake.port = port;
  server.on("connection", (ws) => {
    const link = fake.socket(`ws://127.0.0.1:${port}`, {
      open: () => undefined,
      message: (text) => {
        const say = (): void => {
          if (ws.readyState === 1) ws.send(text);
        };
        if (kept) kept.push(say);
        else say();
      },
      close: ({ code, reason }) => {
        if (ws.readyState !== 1) return;
        if (code === 1000 || (code >= 3000 && code < 5000)) ws.close(code, reason);
        else ws.terminate();
      },
    });
    ws.on("message", (data, isBinary) => {
      if (!isBinary) link.send(Buffer.from(data as Buffer).toString("utf8"));
    });
    ws.on("close", () => link.close());
  });
  v1Scenes();
  // Only the fake OBS's port: never 4455, and never OBS's own settings files.
  await mkdir(join(dir, "data", "settings"), { recursive: true });
  await writeFile(join(dir, "data", "settings", "obs.json"), `${JSON.stringify({ schemaVersion: 1, data: { enabled: true, port } })}\n`);
  started = false;
  kept = null;
  time = pretendTime();
});

afterEach(async () => {
  time.restore();
  if (started) {
    client.close();
    await core.stop();
  }
  for (const ws of server.clients) ws.terminate();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe("Bringing V1's whole set-up across", () => {
  it("updates an earlier import in place, makes the set, theme and layouts, hides V1's sources, and takes it all out again", async () => {
    await startCore();
    const commands = async () => (await client.request("commands.list", {})).commands;
    await client.request("commands.save", { command: { name: "hype", reply: "My own hype" } });

    // An import made before the videos could come: V1's program not found, so its commands come off with no animation.
    const old = await client.request("settingsImport.read", {
      source: "v1",
      file: null,
      folder: join(dir, "empty"),
      parts: { commands: true, alerts: false, messages: true, places: false },
    });
    expect(old.clashes.find((c) => c.name === "!hype")).toMatchObject({ start: "keep-both", newName: "!hype2" });
    await client.request("settingsImport.apply", { session: old.session, choices: [], alerts: [], from: "wizard" });
    const hype2 = (await commands()).find((c) => c.name === "hype2")!;
    expect(hype2).toMatchObject({ enabled: false, animation: null });
    const before = await commands();
    const timedBefore = (await client.request("commands.list", {})).timedMessages.length;

    // The whole set-up now, with V1's program found.
    const found = await client.request("settingsImport.detect", {});
    expect(found.v1.program).toMatchObject({ found: true });
    const preview = await client.request("settingsImport.read", {
      source: "v1",
      file: null,
      parts: { commands: true, alerts: true, messages: true, places: true },
    });
    // The earlier import's !hype2 is updated under its name: not asked about again.
    expect(preview.clashes.map((c) => c.name)).not.toContain("!hype");
    expect(preview.rows.some((r) => r.name === "!hype2")).toBe(true);
    expect(preview.v1).toMatchObject({ theme: { name: "Intermission", from: "marquee" }, places: true });
    const places = await client.request("settingsImport.places", {});
    expect(places).toMatchObject({ connected: true, problem: null, sources: 7 });
    expect(places.groups.map((g) => [g.name, g.scenes.map((s) => s.name)])).toEqual([
      ["Gameplay", ["Gameplay", "Gameplay 2"]],
      ["Be right back", ["Be right back"]],
    ]);
    const done = await client.request("settingsImport.apply", {
      session: preview.session,
      choices: [],
      alerts: [],
      from: "studio",
      v1: { themeName: "Intermission", themeFrom: "marquee", places: { read: places.read, scenes: places.groups.flatMap((g) => g.scenes.map((s) => s.uuid)) } },
    });
    expect(done.backup).toBe(true);

    const after = await commands();
    const of = (name: string) => after.find((c) => c.name === name);
    // Updated in place: no second !hype2, no !hype3, and the earlier commands are the same rules.
    expect(of("hype3")).toBeUndefined();
    expect(of("hype2")).toMatchObject({ id: hype2.id, enabled: true });
    expect(of("hype2")?.animation).not.toBeNull();
    expect(of("hype")?.reply).toBe("My own hype");
    expect(after.length).toBe(before.length);
    expect(of("party")).toMatchObject({ enabled: true });
    expect(of("party")?.animation).not.toBeNull();
    expect(of("rip")).toMatchObject({ enabled: false });
    expect(of("rip")?.animation).not.toBeNull();
    expect(of("cry")).toMatchObject({ enabled: false, animation: null });
    expect((await client.request("commands.list", {})).timedMessages.length).toBe(timedBefore);

    const last = (await client.request("settingsImport.last", {})).last!;
    expect(last.v1).toMatchObject({ theme: { name: "Intermission", inUse: false }, places: "placed", videos: { count: 4 } });
    expect((await client.request("overlayThemes.list", {})).themes.map((t) => t.name)).toContain("Intermission");
    // The alerts play copies of Marquee's own, in the theme's folder. V1's command videos are in Base (decision 92).
    const { alerts } = await client.request("themeAlerts.list", { theme: last.v1!.theme!.id });
    expect(alerts.every((a) => a.pick !== null && a.name.startsWith("Intermission · "))).toBe(true);
    const folderOf = async (id: string | null | undefined) => (await client.request("animations.list", {})).animations.find((a) => a.id === id)?.folder;
    expect([await folderOf(alerts[0]!.pick), await folderOf(of("party")?.animation)]).toEqual([last.v1!.theme!.id, "base"]);
    const layouts = await client.request("overlayLayouts.get", {});
    expect(layouts.layouts.map((l) => l.name)).toEqual(expect.arrayContaining(["Gameplay", "Be right back"]));
    await time.sees(() => expect(withOverlay().sort()).toEqual(["Be right back", "Gameplay", "Gameplay 2"]));

    // Hidden, not deleted.
    expect((await client.request("settingsImport.hideV1", {})).hidden).toBe(7);
    expect(v1Shown()).toEqual([false, false, false, false, false, false, false]);

    // Switched to the theme, and one command changed since.
    const themeBefore = (await client.request("overlayTheme.get", {})).theme;
    const used = await client.request("overlayTheme.use", { theme: last.v1!.theme!.id });
    expect(used.alerts.changed).toBeGreaterThan(0);
    const dance = of("dance")!;
    await client.request("commands.save", { command: { ...dance, reply: "Dance changed since", cooldownSeconds: dance.cooldownSeconds + 30 } });
    // A command of the streamer's own that plays one of V1's videos.
    const partyAnimation = of("party")!.animation!;
    await client.request("commands.save", { command: { name: "mine", animation: partyAnimation } });
    const partyName = (await client.request("animations.list", {})).animations.find((a) => a.id === partyAnimation)!.name;

    // Only what changed since or is still used is kept, each with its own reason.
    const out = await client.request("settingsImport.undoPreview", {});
    expect(out.kept.map((k) => k.name)).toEqual(["!dance", partyName]);
    expect(out.kept[0]?.why).toMatch(
      /^you gave it a longer wait and changed what it does on \d{1,2} [A-Z][a-z]+\. Delete it in Commands if you don't want it\.$/,
    );
    expect(out.kept[1]).toEqual({ name: partyName, why: "still used by !mine, so it stays. Delete it in Animations if you don't want it." });
    // !dance's animation stays with !dance, and the one !mine plays stays: two of the four go.
    expect(out.lines.find((l) => l.title.includes("animation"))?.title).toBe("2 animations and videos");
    expect(out.obsLater).toBe(false);

    const undone = await client.request("settingsImport.undo", {});
    expect(undone.removed).toBeGreaterThan(0);
    const left = await commands();
    expect(left.find((c) => c.name === "hype")?.reply).toBe("My own hype");
    expect(left.some((c) => c.name === "hype2" || c.name === "party" || c.name === "rip")).toBe(false);
    expect(left.find((c) => c.name === "dance")?.reply).toBe("Dance changed since");
    expect(left.find((c) => c.name === "mine")?.animation).toBe(partyAnimation);
    expect((await client.request("animations.list", {})).animations.map((a) => a.id)).toEqual(expect.arrayContaining([partyAnimation, dance.animation]));
    expect((await client.request("overlayTheme.get", {})).theme).toBe(themeBefore);
    expect((await client.request("overlayThemes.list", {})).themes.map((t) => t.name)).not.toContain("Intermission");
    expect((await client.request("animations.list", {})).animations.filter((a) => a.name.startsWith("Intermission · "))).toEqual([]);
    expect((await client.request("overlayLayouts.get", {})).layouts.map((l) => l.name)).not.toContain("Be right back");
    expect(withOverlay()).toEqual([]);
    expect(v1Shown().every(Boolean)).toBe(true);
  });
});

describe("Bringing V1 across while another layout group is in use (decision 77)", () => {
  it("puts its layouts in Default and takes them out again, and leaves the group on stream as it is", async () => {
    await startCore();
    const { id: group } = await client.request("layoutGroups.create", { name: "Minecraft" });
    const { id: game } = await client.request("gameLayouts.add", { name: "Minecraft", group, theme: "neon" });
    await client.request("gameLayouts.use", { id: game });
    const before = await client.request("gameLayouts.get", {});
    const layoutsOf = async (id: string | null) => (await client.request("gameLayouts.get", {})).groups.find((g) => g.id === id)!.layouts;

    const parts = { commands: true, alerts: true, messages: true, places: true };
    const preview = await client.request("settingsImport.read", { source: "v1", file: null, parts });
    const places = await client.request("settingsImport.places", {});
    const scenes = places.groups.flatMap((g) => g.scenes.map((s) => s.uuid));
    await client.request("settingsImport.apply", {
      session: preview.session,
      choices: [],
      alerts: [],
      from: "studio",
      v1: { themeName: "Intermission", themeFrom: "marquee", places: { read: places.read, scenes } },
    });
    expect((await layoutsOf(null)).map((l) => [l.name, l.scenes])).toEqual(
      expect.arrayContaining([
        ["Gameplay", ["Gameplay", "Gameplay 2"]],
        ["Be right back", ["Be right back"]],
      ]),
    );
    expect(await layoutsOf(group)).toEqual(before.groups.find((g) => g.id === group)!.layouts);
    await time.sees(() => expect(withOverlay().sort()).toEqual(["Be right back", "Gameplay", "Gameplay 2"]));

    await client.request("settingsImport.undo", {});
    expect(await client.request("gameLayouts.get", {})).toEqual(before);
    expect(withOverlay()).toEqual([]);
  });
});

describe("Taking V1's import out, after the fifth review (IMP5)", () => {
  const alertsOnly = { commands: false, alerts: true, messages: false, places: false };

  it("keeps the theme when the streamer picked for its alerts since, and what they changed, and leaves the look in use alone", async () => {
    await startCore();
    const read = () => client.request("settingsImport.read", { source: "v1", file: null, parts: alertsOnly });
    const apply = { choices: [], alerts: [], from: "studio" as const, v1: { themeName: "Intermission", themeFrom: "marquee" as const, places: null } };
    await client.request("settingsImport.apply", { session: (await read()).session, ...apply });
    const theme = (await client.request("settingsImport.last", {})).last!.v1!.theme!.id;
    const alerts = async () => (await client.request("themeAlerts.list", { theme })).alerts;
    const playing = async (alert: string) => (await alerts()).find((a) => a.slot === alert && a.variation === null)!;

    // Another look first, then "Switch to Intermission": the take-out goes back to that look (IMP5-8).
    await client.request("overlayTheme.use", { theme: "neon" });
    await client.request("overlayTheme.use", { theme });
    // One of the import's renamed, and nothing picked: only that one stays (IMP5-1).
    const renamed = (await playing("follow")).pick!;
    await client.request("animations.rename", { id: renamed, name: "My follow" });
    const going = (await playing("cheer")).pick!;
    expect((await client.request("settingsImport.undoPreview", {})).kept.map((k) => k.name)).toEqual(["My follow"]);
    // One of the streamer's own picked for the raid: the theme is theirs now, and stays in use.
    const raid = await playing("raid");
    const own = await client.request("animations.duplicate", { id: raid.pick! });
    await client.request("themeAlerts.pick", { theme, key: raid.key, animation: own.id });
    expect((await client.request("settingsImport.undoPreview", {})).kept.map((k) => k.name)).toEqual(
      expect.arrayContaining(["the theme Intermission", "My follow"]),
    );

    const undone = await client.request("settingsImport.undo", {});
    expect(undone.message).toMatch(/What you have changed since is left as you have it/);
    expect((await client.request("overlayTheme.get", {})).theme).toBe(theme);
    expect((await playing("raid")).pick).toBe(own.id);
    const ids = (await client.request("animations.list", {})).animations.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining([own.id, renamed, going]));
  });

  it.each<OverlayKind>(["new install", "from before"])(
    "takes both themes out after two imports, keeps the streamer's changes to a command, holds the lock while placing, and puts OBS back later (overlay: %s)",
    async (overlay) => {
      await startCore(overlay);
      const commands = async () => (await client.request("commands.list", {})).commands;
      const places = await client.request("settingsImport.places", {});
      const scenes = places.groups.flatMap((g) => g.scenes.map((s) => s.uuid));
      const all = { commands: true, alerts: true, messages: true, places: true };
      const first = await client.request("settingsImport.read", { source: "v1", file: null, parts: all });
      await client.request("settingsImport.apply", {
        session: first.session,
        choices: [],
        alerts: [],
        from: "studio",
        v1: { themeName: "Intermission", themeFrom: "marquee", places: { read: places.read, scenes } },
      });
      // The streamer switches !party off and gives it a longer wait.
      const party = (await commands()).find((c) => c.name === "party")!;
      await client.request("commands.save", { command: { ...party, enabled: false, cooldownSeconds: party.cooldownSeconds + 40 } });

      // A second import: a second theme, and its places left for later.
      const second = await client.request("settingsImport.read", { source: "v1", file: null, parts: { ...all, places: true } });
      const name2 = second.v1!.theme!.name;
      expect(name2).toBe("Intermission 2");
      // The page counts what there is while the streamer still chooses: that look, though it comes last, leaves what was read alone.
      await client.request("settingsImport.read", { source: "v1", file: null, parts: { ...all, alerts: false }, glance: true });
      await client.request("settingsImport.apply", {
        session: second.session,
        choices: [],
        alerts: [],
        from: "studio",
        v1: { themeName: name2, themeFrom: "cosy", places: null },
      });
      // Each part the streamer changed stays as they have it; the rest comes from V1 (IMP5-4).
      const partyNow = (await commands()).find((c) => c.name === "party")!;
      expect(partyNow).toMatchObject({ id: party.id, enabled: false, cooldownSeconds: party.cooldownSeconds + 40, reply: party.reply });
      expect((await client.request("overlayThemes.list", {})).themes.map((t) => t.name)).toEqual(expect.arrayContaining(["Intermission", name2]));

      // "Place them" holds the lock: a take-out meanwhile waits its turn (IMP5-9).
      const again = await client.request("settingsImport.places", {});
      kept = [];
      const placing = client.request("settingsImport.place", { read: again.read, scenes: [] });
      await expect(client.request("settingsImport.undo", {})).rejects.toThrow(/Something is still coming across/);
      const answers = kept;
      kept = null;
      for (const say of answers) say();
      await placing;

      // OBS closed: the take-out says OBS is put back when it next connects.
      await time.sees(() => expect(withOverlay().length).toBeGreaterThan(0));
      fake.quit();
      await time.sees(async () => expect((await client.request("overlayLayouts.get", {})).obsOpen).toBe(false));
      // What it says before the yes agrees with what it says after.
      expect((await client.request("settingsImport.undoPreview", {})).obsLater).toBe(true);
      const undone = await client.request("settingsImport.undo", {});
      expect(undone.message).toMatch(/OBS is put back as it was when it next connects\.$/);
      // Both themes out with their animations (IMP5-2), and !party, changed since, stays.
      expect((await client.request("overlayThemes.list", {})).themes).toEqual([]);
      expect((await client.request("animations.list", {})).animations.filter((a) => a.name.startsWith("Intermission"))).toEqual([]);
      expect((await commands()).find((c) => c.name === "party")).toMatchObject({ id: party.id, enabled: false });

      // Another import before OBS is back doesn't lose what waits for it (IMP5-6).
      const third = await client.request("settingsImport.read", {
        source: "v1",
        file: null,
        parts: { commands: false, alerts: false, messages: true, places: false },
      });
      await client.request("settingsImport.apply", { session: third.session, choices: [], alerts: [], from: "studio" });
      expect(withOverlay().length).toBeGreaterThan(0);
      fake.launch();
      await time.sees(() => {
        expect(withOverlay()).toEqual([]);
        expect(v1Shown().every(Boolean)).toBe(true);
      });
    },
  );
});
